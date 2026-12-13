"""Install initial public market files only. Never overwrite a local file."""
from pathlib import Path
from shutil import copyfileobj
root=Path(__file__).resolve().parent
(root/'data').mkdir(exist_ok=True)
for path in (root/'sample-data').glob('*.json'):
    try:
        with path.open('rb') as src, (root/'data'/path.name).open('xb') as dest:
            copyfileobj(src,dest)
    except FileExistsError:
        pass
