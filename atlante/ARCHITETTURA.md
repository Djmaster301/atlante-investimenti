# Architettura e verifiche

## Decisioni di progetto

Il piano è stato discusso preventivamente con Muse e quattro suoi agenti specializzati. Le scelte applicate separano acquisizione, calcoli deterministici, interpretazione linguistica e verifica prospettica. Un confronto di progetto non certifica la validità dei risultati finanziari.

| Area | Scelta | Vincolo da considerare |
|---|---|---|
| Interfaccia | React, TypeScript, Vite, Recharts, caratteri locali | L’interfaccia va ricompilata se si modifica il sorgente. |
| Server | Python standard, HTTP su 127.0.0.1, porta configurabile | Applicazione personale con un unico utente locale. |
| Sessione | Controllo Host e Origin, token casuale per processo, policy dei contenuti | Nessuna autenticazione multiutente. Non esporre in rete. |
| Prezzi e notizie | JSON locali, aggiornamenti con cache e sostituzione atomica dei file | I dati possono variare durante un ciclo. La registrazione automatica della prova è successiva al ciclo. |
| Contabilità | SQLite in modalità WAL, saldo e posizioni arrotondati in centesimi | Le serie pubbliche e le registrazioni personali si conservano separatamente. |
| Verificabilità | Registro in sola aggiunta, impronte SHA-256, verifiche e copie SQLite | Le impronte verificano la coerenza interna. Un amministratore locale può riscrivere l’intero archivio. |
| Ricerca | Graduatorie per classe, dati assenti espliciti, verifica delle citazioni | La fonte consente di controllare l’evidenza. L’interpretazione resta fallibile. |
| Laboratorio | Storico a regole, osservazioni prospettiche con data di acquisizione, controlli con semi fissi | Le prove storiche usano il catalogo odierno. Le giornate perse non vengono ricostruite con testi più recenti. |
| Modello | Ollama facoltativo, schema strutturato, sette letture consecutive, astensione | I pareri sono dipendenti. Un modello diverso può produrre risultati diversi. |

## Mappa del codice

- `markets.py`, `catalog.py` e `holdings.py` raccolgono prezzi, cambi, catalogo esteso e partecipazioni.
- `intel.py` e `earnings.py` normalizzano dati macro, societari, notizie, appuntamenti e rapporti locali.
- `engine.py` calcola fattori, performance e contabilità. La liquidità osservata inferiore a 10.000 € di mediana giornaliera esclude il punteggio. Il volume mancante non equivale a zero.
- `hypotheses.py` valuta le ipotesi relative su coppie di date comuni successive al giorno locale e UTC di registrazione.
- `lab.py` costruisce le serie delle simulazioni, esegue il confronto, conserva protocolli e rilegge gli esperimenti. Il rinvio delle decisioni con copertura insufficiente limita il rischio di rotazione indotta dalle festività.
- `server.py` convalida le richieste, acquisisce le istantanee, raccoglie i giudizi e serve solo le risorse pubbliche della cartella `dist`. `archivio.py` esporta e recupera copie dei dati.
- `src/` contiene la navigazione, le viste e i componenti condivisi. `dist/` è il risultato della compilazione.
- `alert_rules.py` gestisce gli ingressi nelle condizioni personalizzate. Le soglie in vigore e le ricerche salvate restano nel database locale.
- `robustness.py` esegue prove su finestre non sovrapposte alle due ipotesi di attrito e mantiene visibili anche le finestre incomplete.
- `ai_validation.py` confronta 56 letture del modello con quelle a regole sui soli dati pubblici del pacchetto. Il modello e la versione del codice possono modificare i risultati. La nuova esecuzione richiede Ollama e sostituisce il verbale di collaudo.
- `validation.py` genera il collaudo iniziale usando unicamente `data/markets.json`. Se lo si riesegue dopo un aggiornamento sovrascrive i risultati di collaudo della cartella di lavoro. Conservare il pacchetto iniziale per confronti riproducibili.

## Procedura di sviluppo

Usare Python 3.11 o successivo e una versione recente di Node compatibile con Vite 7. La compilazione di consegna è stata verificata sul Mac con Python 3.14 e Node 25. Dopo aver estratto l’archivio, nella cartella del progetto sono disponibili i seguenti comandi.

```sh
npm ci
npm run check
npm run build
python3 -m unittest discover
npm run test:ui
```

Per ripetere anche il test opzionale con il modello locale già installato, eseguire `ATLANTE_QA_AI=1 npm run test:ui`. Il browser di collaudo è Chrome in modalità headless. Impostando `ATLANTE_QA_OUTPUT` a una cartella si possono acquisire schermate. Il server di prova usa una porta libera e un database temporaneo senza attività pianificate. Per testare il modello e registrare nuove ipotesi servono prezzi recenti. I test possono essere eseguiti su una copia con le fonti aggiornate.

## Verifiche essenziali

1. Prezzi coerenti per fuso, segnali disponibili a quella data, zero e dato assente distinti, niente candela aperta. Difendersi da copertura incompleta e cambi di denominazione.
2. Flussi interni ed esterni separati, centesimi coerenti, divieto di saldi negativi, annullamenti compensativi, importazioni atomiche, lacune prolungate e incroci tra date di mercato.
3. Nessun uso retroattivo del modello. Ordini simulati successivi al segnale e controllo delle osservazioni mancanti. I costi maggiorati restano registrati anche se peggiorano i risultati.
4. Approvazione delle citazioni, degradazione a regole se il modello manca, tracciamento di hash e versione. Il salvataggio automatico delle prove segue l’eventuale generazione AI.
5. Convalida locale di Host, Origin e token, coerenza delle impronte, controllo SQLite, ripristino su percorso nuovo e archivio di distribuzione privo di database utente.
6. Verifica dei flussi utente in Chrome. Ricerca da tastiera, salvataggio di osservati e tesi, dossier, movimenti, CSV, analisi del rischio, esportazioni, riepilogo, collaudo e ricalcolo.

## Aggiornamenti e dati personali

L’app non esegue migrazioni distruttive della cronologia. Conservare una copia privata completa prima di sostituire i file. Il database iniziale viene creato al primo avvio. Il file di distribuzione include solo il codice, le risorse dell’interfaccia, il collaudo, la documentazione e una copia dei dati pubblici iniziali. Nessuna chiave API è necessaria. Non pubblicare né ridistribuire i dati di terzi senza prima verificare le relative condizioni.
