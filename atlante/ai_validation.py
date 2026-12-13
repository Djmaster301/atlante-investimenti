"""Confronta a parità di dati la lettura a regole e il modello locale per ogni classe."""

import json
from pathlib import Path

import engine
import holdings
import intel

ROOT = Path(__file__).resolve().parent
SAMPLE = ("MSFT", "VWCE.DE", "BTC", "USD", "AGGH.MI", "PHAU.MI", "IWDP.MI", "XEON.DE")


def cleaned(s):
    return str(s).replace("|", "∣").replace("<", "&lt;").replace(">", "&gt;").replace("\n", " ")


def main():
    context = intel.load()
    raw = json.loads((ROOT / "data/markets.json").read_text())
    index = {x["id"]: x for x in engine.enrich(raw, context, {}, holdings.read())}
    outputs = []
    for symbol in SAMPLE:
        a = index[symbol]
        if a["stale"] or a.get("error"):
            raise ValueError("Prezzi da verificare per " + symbol)
        rules = intel.report(a, context, False)
        model = intel.report(a, context, True)
        if len(model["roles"]) != 7:
            raise ValueError("Numero di ruoli non valido")
        known = {x["url"] for x in model["evidence"].values()}
        for view in model["roles"]:
            if not set(view["refs"]).issubset(known):
                raise ValueError("Fonte non tracciata")
        different = [v["role"] for v, w in zip(rules["roles"], model["roles"]) if v["view"] != w["view"]]
        print(symbol, model["model"], model["mode"], len(different), "differenze", flush=True)
        outputs.append(
            dict(
                id=symbol,
                name=a["name"],
                date=a["date"],
                kind=a["kind"],
                rules=rules,
                model=model,
                different=different,
            )
        )
    out = ROOT / "collaudo"
    out.mkdir(exist_ok=True)
    (out / "dossier.json").write_text(json.dumps(outputs, ensure_ascii=False, indent=2, allow_nan=False))
    total = sum(x["mode"] == "ollama" for r in outputs for x in r["model"]["roles"])
    changes = sum(len(x["different"]) for x in outputs)
    neutral=sum(z["model"].get("signal")==0 for z in outputs)
    final_changed=sum(z["rules"]["roles"][-1]["view"]!=z["model"]["roles"][-1]["view"] for z in outputs)
    lines = [
        "# Collaudo dei sette ruoli su otto classi di investimento",
        "",
        "Letture ottenute senza accesso a portafoglio personale, motivazioni o watchlist. Gli strumenti sono esempi scelti per coprire le diverse classi. Le letture sono state prodotte il "
        + outputs[0]["model"]["generatedAt"][:10]
        + " UTC. I dettagli sono congelati alla rilevazione iniziale.",
        "",
        f"Il modello ha restituito **{total} risposte accettate su 56 ruoli**. Su {changes} giudizi la valutazione finale del singolo ruolo è diversa dalla lettura a regole. Il confronto misura le differenze di interpretazione. Non ci sono rendimenti successivi misurati in questa prova.",
        "",
        "Il modello sceglie fra interpretazioni predefinite, con numeri forniti dal programma. Il controllo automatico dei link verifica la provenienza delle citazioni. La rilevanza dei documenti e la correttezza dell’interpretazione richiedono un controllo umano. I sette ruoli dipendono dallo stesso modello.",
        "",
        f"La sintesi finale cambia per **{final_changed} su {len(outputs)}**. Il segnale numerico è neutro in **{neutral} su {len(outputs)}**. La validità formale delle risposte va tenuta separata dalla loro utilità per una decisione.",
        "",
        "| Strumento | Chiusura | Modalità | Sintesi a regole | Sintesi del comitato | Pareri diversi |",
        "|---|---|---|---|---|---:|",
    ]
    for z in outputs:
        lines.append(
            "| "
            + " | ".join(
                [
                    z["id"],
                    z["date"],
                    z["model"]["mode"],
                    z["rules"]["roles"][-1]["view"],
                    z["model"]["roles"][-1]["view"],
                    str(len(z["different"])) + " / 7",
                ]
            )
            + " |"
        )
    for z in outputs:
        m = z["model"]
        lines += [
            "",
            "## " + z["id"] + " · " + cleaned(z["name"]),
            "",
            m["model"] + " · " + m["generatedAt"] + " · confidenza " + m["confidence"] + ".",
            "",
        ]
        if m.get("error"):
            lines += [cleaned(m["error"]), ""]
        for before, t in zip(z["rules"]["roles"], m["roles"]):
            origin = "modello" if t["mode"] == "ollama" else "regole"
            lines += [
                "### " + t["role"] + " · " + origin,
                "",
                "Giudizio a regole **" + before["view"] + "**. Giudizio del comitato **" + t["view"] + "**.",
                "",
                cleaned(t["text"]),
                "",
            ]
            refs = ["[Fonte " + str(i + 1) + "](" + url + ")" for i, url in enumerate(t["refs"])]
            if refs:
                lines += [" · ".join(refs), ""]
        lines += ["Impronta dei dati e delle richieste al modello `" + m["inputHash"] + "`", ""]
    lines += ["[Verbale JSON completo](dossier.json) · [Metodo di analisi](../intel.md)"]
    (out / "Pareri-AI.md").write_text("\n".join(lines) + "\n")
    print(total, changes)


if __name__ == "__main__":
    main()
