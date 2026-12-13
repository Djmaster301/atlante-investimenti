"""Fotografie parziali delle partecipazioni, per uso personale."""

import datetime as dt
import html
import json
import re
import subprocess
import time
from pathlib import Path

P = Path(__file__).parent / "data" / "holdings.json"
ISINS = {
    "VWCE.DE": "IE00BK5BQT80",
    "EUNL.DE": "IE00B4L5Y983",
    "IWDA.AS": "IE00B4L5Y983",
    "IUSQ.DE": "IE00B6R52259",
    "SXR8.DE": "IE00B5BMR087",
    "CSPX.MI": "IE00B5BMR087",
    "VUSA.MI": "IE00B3XXRP09",
    "VUAA.MI": "IE00BFMXXD54",
    "VWRL.AS": "IE00B3RBWM25",
    "IS3N.DE": "IE00BKM4GZ66",
    "EIMI.MI": "IE00BKM4GZ66",
    "XDWD.DE": "IE00BJ0KDQ92",
    "EXSA.DE": "DE0002635307",
    "XNAS.DE": "IE00BMFKG444",
}
STOCKS = dict(
    zip(
        "US0378331005 US67066G1040 US5949181045 US0231351067 TW0002330008 US02079K3059 US11135F1012 US30303M1027 US02079K1079 US88160R1014 US0846707026 US5324571083 US46625H1005 US92826C8394 NL0010273215 DE0007164600".split(),
        "AAPL NVDA MSFT AMZN TSM GOOGL AVGO META GOOG TSLA BRK-B LLY JPM V ASML.AS SAP.DE".split(),
    )
)


def read():
    return json.loads(P.read_text()) if P.exists() else {}


def refresh(progress=print):
    existing = read()
    for isin in dict.fromkeys(ISINS.values()):
        url = "https://www.justetf.com/en/etf-profile.html?isin=" + isin
        progress("Composizione " + isin)
        try:
            page = subprocess.check_output(
                ["curl", "-fsSL", "--max-time", "14", url], stderr=subprocess.DEVNULL
            ).decode()
            section = page.split('id="holdings"')[1][:18000]
            date = (
                dt.datetime.strptime(
                    re.search(r"As of\s+(\d\d/\d\d/\d{4})", re.sub("<[^>]*>", " ", section))[1], "%d/%m/%Y"
                )
                .date()
                .isoformat()
            )
            holdings = []
            for row in section.split('data-testid="etf-holdings_top-holdings_row"')[1:]:
                m = re.search(
                    r'stock-profiles/([A-Z0-9]+)" title="([^"]+)".*?value_percentage">([0-9.]+)%',
                    row.split("</tr>")[0],
                    re.S,
                )
                if m:
                    holdings.append(
                        dict(
                            id=STOCKS.get(m[1], m[1]), isin=m[1], name=html.unescape(m[2]), weight=float(m[3])
                        )
                    )
            if not holdings or sum(i["weight"] for i in holdings) > 100.1:
                continue
            for key, code in ISINS.items():
                if isin == code:
                    existing[key] = dict(
                        items=holdings,
                        date=date,
                        isin=isin,
                        url=url,
                        knownAt=dt.datetime.now(dt.timezone.utc).isoformat(),
                    )
            tmp = P.with_suffix(".tmp")
            tmp.write_text(json.dumps(existing))
            tmp.replace(P)
        except Exception as e:
            progress("Partecipazioni non disponibili " + isin + " " + str(e)[:100])
        time.sleep(1)
    return existing


if __name__ == "__main__":
    print("Estratti", len(refresh()))
