"""Condizioni locali. Una notifica per ingresso nella condizione, fino a rientro osservato."""

import uuid

from engine import valid_float

METRICS = {
    "price": ("Prezzo in EUR", 1e-10, 1e11),
    "r1": ("Rendimento di seduta (%)", -100, 1e5),
    "r5": ("Rendimento su 5 sedute (%)", -100, 1e5),
    "score": ("Punteggio", 0, 100),
    "vol": ("Volatilità annualizzata (%)", 0, 1e5),
    "distance": ("Distanza dal massimo (%)", -100, 0),
    "volRatio": ("Controvalore / mediana", 0, 1e6),
}


def compile_rule(body, assets, rules):
    k = body["metric"]
    side = body["side"]
    ticker = body["id"]
    if ticker not in assets or k not in METRICS or side not in ("above", "below"):
        raise ValueError("Strumento, metrica o condizione non riconosciuti")
    if len(rules) >= 100:
        raise ValueError("Sono già presenti 100 condizioni attive")
    label, lo, hi = METRICS[k]
    num = valid_float(body["level"], lo, hi)
    if any((r["id"], r["metric"], r["side"], r["level"]) == (ticker, k, side, num) for r in rules):
        raise ValueError("Condizione già attiva per questo strumento")
    return dict(
        ref=uuid.uuid4().hex, id=ticker, metric=k, side=side, level=num, label=label, active=False, hits=0
    )


def apply(rules, index, insert):
    changed = False
    for r in rules:
        a = index.get(r["id"])
        if not a or a.get("stale") or a.get("error") or not a.get("date"):
            continue
        value = a.get(r["metric"])
        if value is None:
            continue
        above = r["side"] == "above"
        hit = value >= r["level"] if above else value <= r["level"]
        if hit and not r["active"]:
            r["hits"] += 1
            sign = "≥" if above else "≤"

            def num(v):
                return f"{v:.10g}".replace(".", ",")

            insert(
                "custom-" + r["ref"] + "-" + str(r["hits"]),
                dict(
                    title=f"{r['label']} {sign} {num(r['level'])} · Valore osservato {num(value)}",
                    type="custom",
                    id=r["id"],
                    url=a["url"],
                    date=a["date"],
                    reading=value,
                    rule=r["ref"],
                ),
            )
        if hit != r["active"]:
            r["active"] = hit
            changed = True
    return changed
