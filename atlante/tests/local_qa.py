"""Server isolato per il test browser. Nessun aggiornamento programmato."""

import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server

with tempfile.TemporaryDirectory() as root:
    server.DB = Path(root) / "qa.sqlite"
    server.init()
    with server.conn() as db:
        a, c = server.input_data(db)
        server.register(db, a, c)
    with server.http.server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler) as httpd:
        host = "127.0.0.1:" + str(httpd.server_address[1])
        server.HOSTS = {host}
        print("http://" + host + "/", flush=True)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
