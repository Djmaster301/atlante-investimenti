# Atlante su Cloudflare

[Atlante](https://atlante-investimenti.michele-gallo33.workers.dev/) è una web app pubblica installabile sulla Home. Chiunque può aprirla e usare il portafoglio di esempio. Le operazioni di sincronizzazione richiedono l’abbinamento al Mac del proprietario. La configurazione è destinata a un solo proprietario.

## Componenti

```text
Safari e Chrome ── HTTPS ── Cloudflare Workers Static Assets
       │
       ├── Cache dell’app, Pyodide e SQLite in un Web Worker
       ├── IndexedDB con protezione locale facoltativa tramite passkey
       │
       └── /sync/* ── Worker con due ruoli ── Durable Object SQLite
                            │
                      servizi sul Mac ── Atlante su 127.0.0.1
```

La copia del Mac resta separata dai dati locali di esempio. L’archivio, le modifiche e le iscrizioni push vengono cifrati con AES-GCM prima del trasferimento. Sul server si vedono la dimensione, gli orari, gli identificatori di versione e lo stato delle notifiche. Le verifiche di accesso precedono l’accesso al database. Il codice di abbinamento è casuale a 128 bit e consente di leggere e modificare l’archivio. Custodiscilo come una password. Un gestore del sito con diritto di modificare il codice servito potrebbe leggere dati durante una successiva sessione. Proteggi l’account Cloudflare e verifica l’indirizzo prima dell’abbinamento.

Il Worker assegna i permessi a due ruoli, telefono e Mac. Il telefono può proporre una modifica alla volta e il Mac pubblica la copia aggiornata. Le richieste sono serializzate nel Durable Object con transazioni SQLite. I file grandi sono spezzati in blocchi da 512 KiB. La dimensione massima di una copia cifrata è 32 MiB. Il sito pubblico non fornisce un servizio di sincronizzazione per visitatori indipendenti.

## Build e verifica

Con Node.js recente, npm e Python 3 esegui nella cartella del progetto

```sh
npm ci --ignore-scripts
npm run check
npm run build
python3 scripts/preflight.py
node tests/relay.mjs
node tests/events.mjs
node tests/wasm.mjs
python3 tests/interchange.py
```

Per l’integrazione servono le cartelle `atlante` e `atlante-sync` alla radice con le dipendenze del mittente installate tramite `npm ci --ignore-scripts`. Il test usa un server temporaneo e dati fittizi. Il profilo Chrome usa un autenticatore virtuale e un provider push simulato.

```sh
SECURITY=1 node tests/pair.mjs
WEBKIT=1 node tests/pair.mjs
node tests/update.mjs
```

Per provare il Worker locale esegui `node tests/dev-fixture.mjs`, poi `npm run dev -- --port 18831`. In un altro terminale usa `TEST_WRANGLER=1 node tests/relay.mjs`. Le credenziali del test restano in .dev.vars e .wrangler, escluse da Git. Usa un ambiente di prova separato da quello di distribuzione.

## Pubblicazione e ripristino

Per gli aggiornamenti della stessa installazione usa `npm run deploy` dopo avere controllato l’account e il nome del Worker. Il comando usa i segreti già configurati e distribuisce solo il Worker e dist/client. Non eseguire gli script di migrazione per aggiornare il sito. `scripts/first-deploy.py` e `scripts/switch-mac.py` sono strumenti una tantum per il passaggio da un’installazione precedente. Richiedono l’accesso privato al Mac di origine e verificano l’indirizzo di destinazione.

Per ospitare solo la versione locale senza canale privato, seleziona un nome di Worker distinto in wrangler-public.jsonc e usa `npm run build:public`. Evita di sovrascrivere il Worker con database. Per una nuova istanza privata configura i tuoi domini, un Durable Object distinto e credenziali indipendenti. Nessuna chiave di produzione è distribuita qui.

Dopo il rilascio, dalla stessa build controlla l’URL pubblico in modalità anonima.

```sh
export MOBILE_URL=https://atlante-investimenti.michele-gallo33.workers.dev/
node tests/public.mjs
node tests/mobile.mjs
WEBKIT=1 node tests/mobile.mjs
```

Sul Mac del proprietario, `node scripts/check-migration.mjs active` scarica e decifra una copia in memoria, confronta l’impronta con l’archivio corrente e verifica l’isolamento dei ruoli. Se una verifica fallisce, sospendi le modifiche, conserva i dati locali e torna a una versione precedente compatibile con lo stesso Durable Object. Evita di riattivare in parallelo due canali di scrittura.
