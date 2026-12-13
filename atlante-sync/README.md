# Servizio Mac di Atlante

Il processo Node usa esclusivamente richieste in uscita. Legge il server Atlante sulla porta locale 8765 e contatta il sito di sincronizzazione predefinito via HTTPS. Non accetta connessioni in ingresso. Richiede il Mac acceso, collegato e con Atlante disponibile. Il telefono può conservare l’ultima copia ricevuta durante le interruzioni.

## Cloudflare

L’app web è pubblica. Il servizio di sincronizzazione è riservato al Mac del proprietario e ai dispositivi abbinati. Il codice di abbinamento, il token del Mac e le chiavi VAPID restano fuori dal repository. La configurazione attiva è in una cartella privata di Application Support. Per un aggiornamento non rilanciare la configurazione iniziale. Il cambio del codice di abbinamento richiede il rinnovo dei verificatori sul server e il nuovo abbinamento dei dispositivi.

## Avvio

Il gestore del servizio passa come unico argomento il percorso assoluto del file di configurazione. Il file privato deve stare fuori dal sito, in una cartella scrivibile solo dall’utente del servizio. Contiene i campi JSON `url`, `token` e `code`. Il codice è composto da 32 caratteri esadecimali minuscoli. Il programma accetta soltanto l’indirizzo canonico del sito. Non inserire token o codici negli argomenti, nei log o nel pacchetto web.

```sh
node bridge.mjs /percorso/privato/config.json
```

Dopo un cambio di configurazione occorre riavviare il processo. La cartella contiene anche tre file gestiti dal servizio.

- `status.json` registra ora UTC in millisecondi, esito dell’ultimo controllo, versione e messaggio sintetico. Il campo `at` riguarda il controllo locale. La sua età è importante se il servizio è fermo.
- `bridge-state.json` conserva la versione pubblicata, l’impronta, l’ultima conferma e le ricevute. Non cancellarlo durante una sincronizzazione o prima di aver controllato gli eventuali comandi in sospeso.
- `bridge.lock` evita due avvii simultanei nella stessa cartella. Dopo una chiusura anomala il successivo avvio verifica il PID e sostituisce un blocco orfano.

## Comportamento

Il servizio verifica lo stato remoto ogni 10 secondi e l’archivio ogni 50 secondi o all’arrivo di un comando. Ogni 60 secondi verifica il server locale prima di emettere un segnale di disponibilità. Un aggiornamento locale già in esecuzione rinvia la pubblicazione. Tempi di attesa della rete e sospensione del Mac possono allungare gli intervalli.

Il contenuto della copia è cifrato in memoria con AES-256-GCM. Il relay può osservare gli identificatori di canale, versione e comando, i tempi e le dimensioni. Il trasferimento completo contiene l’archivio locale, incluse le informazioni personali del registro. Il limite è 32 MiB per la busta cifrata e 64.000.000 byte per i file estratti. Il servizio non estrae file su disco. La validazione usa il manifest e le impronte SHA-256 dei sei file previsti. Gli orari dello ZIP e i contatori tecnici della copia SQLite sono esclusi dal confronto.

Una modifica che parte da una versione superata richiede il riesame sul telefono. Il controllo di conflitto e la scrittura sul Mac sono due richieste distinte. Una modifica locale simultanea nell’intervallo fra le due può sfuggire al controllo. Evitare modifiche concorrenti allo stesso registro.

Il servizio prenota ogni comando sul disco prima della richiesta applicativa. Se si interrompe durante l’invio o perde la risposta, privilegia la prevenzione dei duplicati e informa il telefono che l’esito è incerto. Verificare il registro aggiornato prima di ripetere a mano il movimento. L’invio automatico viene ritentato solo quando il Mac ha esplicitamente rifiutato l’avvio di un lavoro perché occupato.

## Test locali

```sh
node --test bridge.test.mjs
```

I test usano gli strumenti integrati in Node, credenziali generate al momento, ZIP sintetici, file temporanei e trasporto simulato. Non richiedono un’installazione Atlante attiva. Verificati con Node 25.

## Mittente Web Push facoltativo

Con sincronizzazione installata e attiva, `python3 install-notify.py` esegue un’installazione utente separata con Node 22.15 o successivo e npm. Il processo `it.atlante.iphone-notify` usa il codice già configurato. La cartella privata AtlanteSync contiene anche notifications con le dipendenze, push-keys.json con le chiavi VAPID, push-receipts.json con lo stato anti-duplicati, push-status.json con l’ultimo esito e .push-run per il blocco del processo. Non condividere questi file. L’installazione si ferma se trova un’altra copia.

Nessun invio finché il proprietario non abilita le notifiche su un dispositivo. Il Mac verifica ogni 30 secondi la registrazione cifrata e pubblica il proprio stato fino a ogni due minuti. Con una sottoscrizione attiva, consulta gli avvisi di Atlante in locale e invia tramite Apple o FCM soltanto il tipo di avviso generico o prova. Il servizio usa Web Push con AES128GCM e VAPID. Il servizio Cloudflare riceve la chiave pubblica, lo stato, gli orari, gli identificatori casuali e una busta cifrata con destinazione e categorie. La conferma del provider non garantisce la visualizzazione sul telefono.

Usa **Gestisci sincronizzazione.command** per sospendere e riprendere entrambi i servizi. Per interrompere soltanto gli invii usa **Disattiva notifiche** nell’app. Per il test locale del mittente e del servizio di sincronizzazione usa `npm ci --ignore-scripts` e `npm test`. Gli endpoint dei provider sono simulati.
