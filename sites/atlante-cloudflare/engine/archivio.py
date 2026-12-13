"""Backup completo verificabile e recupero dei dati in una nuova cartella, senza sovrascritture."""

import argparse
import contextlib
import hashlib
import io
import json
import os
import sqlite3
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path

FILES = ("markets.json", "intel.json", "earnings.json", "holdings.json", "catalog.json", "atlante.sqlite")


def sha(body):
    return hashlib.sha256(body).hexdigest()


def sqlite_copy(db):
    with tempfile.TemporaryDirectory() as t:
        dest = Path(t) / "atlante.sqlite"
        with contextlib.closing(sqlite3.connect(dest)) as back:
            db.backup(back)
            if back.execute("pragma quick_check").fetchone()[0] != "ok":
                raise ValueError("Errore nella verifica del backup SQLite")
        return dest.read_bytes()


def full(db, data):
    manifest = dict(version=1, at=datetime.now(timezone.utc).isoformat(), files={})
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as z:
        for name in FILES:
            body = sqlite_copy(db) if name == "atlante.sqlite" else (data / name).read_bytes()
            manifest["files"][name] = sha(body)
            z.writestr(name, body)
        z.writestr("manifest.json", json.dumps(manifest, indent=2))
    return out.getvalue()


def recover(source, output):
    output = Path(output)
    if output.exists():
        raise ValueError("Scegli una nuova cartella. Il percorso selezionato esiste già.")
    with zipfile.ZipFile(source) as z:
        if sorted(z.namelist()) != sorted([*FILES, "manifest.json"]):
            raise ValueError("Contenuto del backup inatteso")
        manifest = json.loads(z.read("manifest.json"))
        if manifest.get("version") != 1:
            raise ValueError("Versione di backup non supportata")
        with tempfile.TemporaryDirectory(dir=output.parent) as temp:
            folder = Path(temp) / "data"
            folder.mkdir(mode=0o700)
            for name in FILES:
                body = z.read(name)
                if sha(body) != manifest["files"][name]:
                    raise ValueError("Impronta errata per " + name)
                if name.endswith(".json"):
                    json.loads(body)
                (folder / name).write_bytes(body)
                (folder / name).chmod(0o600)
            with contextlib.closing(
                sqlite3.connect((folder / "atlante.sqlite").as_uri() + "?mode=ro&immutable=1", uri=True)
            ) as db:
                if db.execute("pragma integrity_check").fetchone()[0] != "ok":
                    raise ValueError("Database danneggiato")
                db.execute("SELECT id FROM journal LIMIT 1")
            output.mkdir(mode=0o700)
            folder.rename(output / "data")
    return manifest


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("backup", type=Path)
    parser.add_argument("destinazione", type=lambda x: Path(x).resolve())
    args = parser.parse_args()
    m = recover(args.backup, args.destinazione)
    print("Verificato archivio del", m["at"], "· Dati ripristinati in", args.destinazione / "data")
