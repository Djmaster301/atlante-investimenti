#!/bin/zsh
set -eu
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
export ATLANTE_PORT="${ATLANTE_PORT:-8765}"
url="http://127.0.0.1:$ATLANTE_PORT/"
if curl --noproxy '*' -fsS --max-time 2 "$url" 2>/dev/null | grep -q '<meta name="atlante"'; then
  open "$url"
  exit 0
fi
if ! python3 -c 'import sys; sys.exit(sys.version_info < (3,11))' 2>/dev/null; then
  echo "Serve Python 3.11 o successivo. Installa Python dal sito python.org e riprova."
  read -k 1 "?Premi un tasto per chiudere."
  exit 1
fi
echo "Atlante resta attivo finché questa finestra è aperta. Per fermarlo premi Ctrl+C."
exec python3 -u server.py --open
