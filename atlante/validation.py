"""Rapporto riproducibile, eseguito sui soli prezzi pubblici. Non accede al database personale."""

import collections
import csv
import hashlib
import json
from pathlib import Path

import lab

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "collaudo"
NAMES = dict(
    stock="Azioni",
    etf="ETF azionari",
    fx="Valute fiat",
    bond="Obbligazioni",
    cash="Monetario",
    realestate="Immobiliare",
    commodity="Materie prime",
    crypto="Cripto",
    mix="Allocazione",
)


def num(v):
    return f"{v:.2f}".replace(".", ",")


def main():
    OUT.mkdir(exist_ok=True)
    raw = (ROOT / "data/markets.json").read_bytes()
    assets = json.loads(raw)
    sizes = collections.Counter(a["kind"] for a in assets)
    common = min(max(t[0] for t in a["history"]) for a in assets if a["id"] in lab.BENCH.values())
    trials = []
    for group in NAMES:
        for frequency in ("monthly",) if group == "mix" else ("monthly", "weekly"):
            for fixed, bps in ((1, 5), (2, 20)):
                args = dict(
                    strategy="allocation" if group == "mix" else "momentum",
                    kind=group if group != "mix" else "etf",
                    asOf=common,
                    days=365,
                    count=min(5, max(1, sizes[group] // 2)),
                    seed=42,
                    capital=10000,
                    frequency=frequency,
                    fixed=fixed,
                    bps=bps,
                    cryptoCap=5,
                    tax=0,
                )
                r = lab.backtest(args, assets)
                a, b, random = r["metrics"]
                assert a["key"] == "A" and b["key"] == "B" and random["key"] == "E"
                assert all(x["cash"] >= -1e-6 for x in r["metrics"])
                assert r["usedSignals"] == 0
                assert all(t["signal"] < t["execution"] for batch in r["orders"].values() for t in batch)
                assert len(r["chart"]) > 200
                row = dict(
                    gruppo=group,
                    cadenza=frequency,
                    inizio=r["chart"][0]["day"],
                    fine=r["chart"][-1]["day"],
                    date=len(r["chart"]),
                    posizioni=r["config"]["count"],
                    costo_EUR=fixed,
                    attrito_bp=bps,
                    riferimento=" + ".join(r["benchmark"]),
                    passivo_pct=a["ret"],
                    regola_pct=b["ret"],
                    scarto_pp=b["ret"] - a["ret"],
                    dd_passivo_pct=a["dd"],
                    dd_regola_pct=b["dd"],
                    vol_regola_pct=b["vol"],
                    sharpe_regola=b["sharpe"],
                    costi_regola_EUR=b["fees"],
                    operazioni=b["trades"],
                    ricambio_pct=b["turnover"],
                    rinvii=len(r["deferred"]),
                    attese_b=b["frozen"],
                    mediana_casuale_pct=(r["random"][1] / 10000 - 1) * 100,
                    percentile=b["percentile"],
                    versione=r["version"],
                    hash=r["hash"],
                )
                trials.append(row)
    (ROOT / "public/collaudo.json").write_text(json.dumps(trials, ensure_ascii=False, allow_nan=False))
    with (OUT / "simulazioni.csv").open("w", encoding="utf-8-sig", newline="") as file:
        w = csv.DictWriter(file, list(trials[0]), delimiter=";")
        w.writeheader()
        w.writerows(
            [
                {k: (str(round(v, 6)).replace(".", ",") if type(v) == float else v) for k, v in row.items()}
                for row in trials
            ]
        )
    base = [t for t in trials if t["costo_EUR"] == 1]
    stress = [t for t in trials if t["costo_EUR"] == 2]

    def wins(rows):
        return sum(r["scarto_pp"] > 0 for r in rows)

    def rand_wins(rows):
        return sum(r["regola_pct"] > r["mediana_casuale_pct"] for r in rows)

    def joint(rows):
        return sum(
            r["scarto_pp"] > 0
            and r["dd_regola_pct"] >= r["dd_passivo_pct"]
            and r["regola_pct"] > r["mediana_casuale_pct"]
            for r in rows
        )

    wins_rows = [r for r in base if r["scarto_pp"] > 0]
    contents = f"""# Atlante · Prova storica del motore

**Dati fino al {common}** · Vendite e acquisti virtuali in EUR · 34 configurazioni · 100 controlli casuali per configurazione

Con i costi di base, la regola quantitativa supera il riferimento in **{wins(base)} casi su {len(base)}** e la mediana delle repliche casuali in **{rand_wins(base)} su {len(base)}**. In **{joint(base)}** casi supera entrambi mantenendo una perdita massima dal picco minore o uguale a quella del riferimento. Con attriti più alti supera il riferimento in **{wins(stress)} casi su {len(stress)}**.

Le configurazioni condividono mercati, date e spesso gli stessi titoli. Si tratta di confronti descrittivi dipendenti. Il campione è troppo breve e selezionato per concludere che la strategia sia redditizia. **Questa prova non misura il contributo dell’AI.** Per stimarlo serve confrontare i conti prospettici C e B dopo i costi, controllando quante decisioni il modello ha realmente modificato.

In **{sum(r['regola_pct']<0 for r in wins_rows)} dei {wins(base)}** casi sopra il riferimento il capitale finale resta sotto i 10.000 € iniziali. Il vantaggio relativo e il guadagno assoluto rispondono a domande diverse.

## Tutte le configurazioni

Le colonne A e B mostrano rispettivamente rendimento del riferimento e rendimento quantitativo. Lo scarto è B meno A in punti percentuali. La colonna «Scarto con costi alti» ricalcola entrambi i conti. Le perdite dal picco sono espresse con segno negativo.

| Gruppo | Cadenza | A | B | Scarto | Scarto con costi alti | Mediana casuale | Calo massimo B | Operazioni B |
|---|---|---:|---:|---:|---:|---:|---:|---:|
"""
    for r, x in zip(base, stress):
        assert (r["gruppo"], r["cadenza"]) == (x["gruppo"], x["cadenza"])
        contents += (
            "| "
            + " | ".join(
                [
                    NAMES[r["gruppo"]],
                    "Mensile" if r["cadenza"] == "monthly" else "Settimanale",
                    num(r["passivo_pct"]) + "%",
                    num(r["regola_pct"]) + "%",
                    num(r["scarto_pp"]),
                    num(x["scarto_pp"]),
                    num(r["mediana_casuale_pct"]) + "%",
                    num(r["dd_regola_pct"]) + "%",
                    str(r["operazioni"]),
                ]
            )
            + " |\n"
        )
    contents += f"""
## Procedura

- Finestra di 365 giorni di calendario fino all’ultima data comune dei riferimenti. Il CSV riporta le sedute effettive e gli estremi per ogni mercato.
- 10.000 € iniziali. Commissione di 1 € e 5 punti base per eseguito. Nel caso più oneroso si applicano 2 € e 20 punti base. Tasse, remunerazione della liquidità e costi AI pari a zero. Il cambio fiat è misurato in euro senza interessi.
- Momentum fra 63 e 5 sedute prima, a pesi uguali. Numero di posizioni pari a metà della classe arrotondata per difetto, con minimo una e massimo cinque. Nell’allocazione mensile si applica il protocollo multiattivo con quota cripto del 5%.
- Controlli casuali con semi da 42 a 141, stesso calendario e stesse regole di costo. Il primo prezzo usato per un’esecuzione deve essere successivo al segnale. La scelta dei componenti di oggi comporta distorsioni di sopravvivenza e selezione. I riferimenti sono veicoli o singoli asset, con esposizioni e rischi diversi.
- Non è stato ottimizzato alcun parametro sulla base dei risultati della tabella. Non sono stati esclusi risultati sfavorevoli. Le 34 varianti e le impronte delle serie elaborate sono nel [CSV](simulazioni.csv).
- Il programma esegue controlli su saldi finali, assenza di segnali AI storici, ordine delle date di decisione ed esecuzione e ampiezza della serie. Metodo e limiti sono descritti in [Laboratorio](../lab.md).

Motore `{lab.VERSION}` · SHA-256 del file dei prezzi `{hashlib.sha256(raw).hexdigest()}`
"""
    (OUT / "Rapporto.md").write_text(contents)
    print(contents.splitlines()[4])


if __name__ == "__main__":
    main()
