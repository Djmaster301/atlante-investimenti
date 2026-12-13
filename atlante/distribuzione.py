"""Confeziona una copia per uso personale senza includere i dati dell'utente."""

import hashlib
import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def sources():
    for pattern in (
        "*.py",
        "*.md",
        "*.command",
        "package*.json",
        "*.js",
        "tsconfig.json",
        "index.html",
        ".gitignore",
        "tests/*.mjs",
        "tests/*.py",
        "src/*.tsx",
        "src/*.ts",
        "src/*.css",
        "dist/**/*",
        "public/*",
        "collaudo/*.csv",
        "collaudo/dossier.json",
        "collaudo/*.md",
    ):
        yield from (x for x in ROOT.glob(pattern) if x.is_file() and not x.name.startswith(".DS_"))
    for name in ("markets", "holdings", "catalog", "earnings", "intel"):
        yield ROOT / "data" / (name + ".json")


def build(path):
    paths = sorted(set(sources()))
    if not (ROOT / "dist/index.html").is_file():
        raise RuntimeError("Compilare prima l’interfaccia")
    prices = json.loads((ROOT / "data/markets.json").read_bytes())
    if any(row.get("added") or row.get("manual") for row in prices):
        raise ValueError("Preparare la distribuzione a partire da una copia dei soli dati pubblici iniziali")
    destination = Path(path).resolve()
    tmp = destination.with_suffix(".tmp")
    with zipfile.ZipFile(tmp, "w", compression=zipfile.ZIP_DEFLATED) as z:
        checks = []
        for file in paths:
            name = file.relative_to(ROOT).as_posix()
            raw = file.read_bytes()
            checks.append(hashlib.sha256(raw).hexdigest() + "  " + name)
            item = zipfile.ZipInfo("Atlante/" + name)
            item.external_attr = (0o100755 if file.suffix == ".command" else 0o100644) << 16
            z.writestr(item, raw, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr("Atlante/SHA256SUMS.txt", "\n".join(checks) + "\n")
    with zipfile.ZipFile(tmp) as z:
        if z.testzip() is not None or any("sqlite" in f for f in z.namelist()):
            raise ValueError("Controllo archivio fallito")
    tmp.replace(destination)
    print(
        destination,
        len(paths),
        destination.stat().st_size,
        hashlib.sha256(destination.read_bytes()).hexdigest(),
    )


if __name__ == "__main__":
    build(sys.argv[1] if len(sys.argv) > 1 else "Atlante.zip")
