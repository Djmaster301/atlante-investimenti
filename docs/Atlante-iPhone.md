# Atlante su iPhone

[Apri Atlante su Cloudflare](https://atlante-investimenti.michele-gallo33.workers.dev/) o inquadra [il QR pubblico](Atlante-pubblico-QR.png). La pagina è accessibile senza login. Ogni visitatore inizia con dati di esempio sul proprio dispositivo. Solo chi possiede il codice del Mac configurato può accedere alla copia sincronizzata.

## Se avevi già installato l’app

Se l’icona apriva il vecchio sito, aggiungi la nuova dalla pagina Cloudflare e ripeti l’abbinamento, la configurazione della passkey e l’autorizzazione alle notifiche. Se usi già la pagina Cloudflare, basta effettuare l’aggiornamento e collegare il Mac. Conserva l’installazione precedente se conteneva dati autonomi. Il cambio di dominio lascia separati gli archivi locali. La copia del Mac è già disponibile sul nuovo servizio.

## Abbinamento iniziale

1. Apri **Collega iPhone.app** sul Mac e inquadra il QR con la fotocamera dell’iPhone. In Safari verifica che il dominio sia **atlante-investimenti.michele-gallo33.workers.dev**.
2. In Safari tocca **Condividi → Aggiungi alla schermata Home**. Attiva **Apri come app web** quando disponibile e tocca **Aggiungi**.
3. Apri **Atlante** dall’icona. Tocca **Collega il tuo Mac**. Sul Mac scegli **Copia codice** se usi gli appunti condivisi. Altrimenti scegli **Mostra codice** e trascrivi gli otto gruppi. Tocca **Collega al Mac** sul telefono.
4. Verifica che appaia **Sincronizzato con il Mac**. Le eventuali prove fatte prima dell’abbinamento restano separate. Non condividere il codice, che serve anche a decifrare le copie.

## Come funziona

Il servizio di sincronizzazione si avvia all’accesso dell’utente sul Mac. Tieni aperto anche Atlante sul Mac. Se hai riavviato il computer, puoi riaprirlo con **Avvia Atlante.command**. Il Mac deve essere sveglio e collegato a Internet per confermare le modifiche, aggiornare i mercati ed eseguire le analisi AI.

Ogni 50 secondi circa il Mac verifica se ci sono novità. Controlla ogni 10 secondi se hai inviato una richiesta. L’iPhone verifica all’apertura e ogni 15 secondi quando l’app è in primo piano. Una normale modifica dal Mac può quindi impiegare circa un minuto, oltre ai tempi della rete. Un’analisi AI o un aggiornamento generale può impiegare di più. Le date dei prezzi sono indipendenti dall’ora di sincronizzazione.

In **Impostazioni** puoi verificare l’ultimo contatto, scaricare una copia ZIP e controllare l’esito di una modifica. Se il Mac è in stop, puoi consultare l’ultima copia e lasciare in attesa una richiesta quando hai rete. Senza connessione puoi consultare l’ultima copia solo dopo aver verificato la dicitura **Disponibile offline**. Per l’accesso iniziale e il rinnovo della sessione può servire la rete.

## Blocco con passkey

In **Altro → Impostazioni → Passkey**, tocca **Configura**. Usa un iPhone aggiornato e un gestore di passkey compatibile con l’estensione PRF. Con il Mac collegato, reinserisci il codice di **Collega iPhone**. In modalità indipendente, conserva prima il codice di recupero generato sul telefono in un gestore password. Perdere sia la passkey sia il codice può rendere irrecuperabili i dati locali.

Tocca **Crea passkey**, completa la verifica di iOS, quindi **Conferma e proteggi**. La seconda verifica controlla che la passkey consenta davvero la cifratura. Se non è compatibile, la protezione resta disattivata. Verifica che compaia **Protezione attiva**. La passkey vale per la copia selezionata sul dispositivo. La verifica avviene sul dispositivo.

- All’apertura usa **Sblocca con passkey**. iOS può proporti Face ID, Touch ID o il codice del dispositivo. Per il recupero tocca **Usa il codice di recupero**.
- Il blocco scatta dopo 30 secondi in background o 5 minuti senza interazioni. Salva prima di allontanarti. Puoi usare **Blocca adesso** per chiudere subito la sessione.
- Per cambiare passkey, sblocca con il codice e scegli **Gestisci**. Disattiva la protezione e configurala di nuovo. Puoi poi eliminare la vecchia passkey dal gestore password.
- Con la protezione attiva il database e i file dei mercati sul telefono sono cifrati. L’altra modalità va protetta separatamente. L’archivio sul Mac e gli ZIP esportati restano in chiaro.

## Notifiche facoltative

Su iPhone occorrono iOS 16.4 o successivo, l’app aperta dall’icona sulla Home e il Mac collegato. In **Altro → Impostazioni → Notifiche**, seleziona le categorie, tocca **Attiva notifiche** e autorizza iOS. Le regole di prezzo si impostano nella sezione Avvisi. Per verificare la consegna, attendi **Attive su questo dispositivo** e tocca **Invia prova**. Il Mac controlla le richieste circa ogni 30 secondi. La conferma di invio indica che il servizio di consegna ha accettato il messaggio. Controlla la ricezione sull’iPhone e verifica anche Full immersion.

La notifica è generica. Toccala per consultare gli avvisi dopo lo sblocco. Puoi collegare alle notifiche un solo dispositivo per volta e cambiarlo con conferma esplicita. Per interromperle usa **Disattiva notifiche** con la rete disponibile prima di rimuovere l’app. Se hai negato l’autorizzazione, controlla **Impostazioni → Notifiche → Atlante** su iPhone.

Tieni il Mac sveglio, in rete e con Atlante aperto. Il servizio raggruppa i nuovi avvisi, evita di inviare l’arretrato dopo un’interruzione e può saltare eventi durante lo stop o un guasto di rete. Consulta direttamente **Avvisi** per lo storico. Le notifiche non garantiscono la consegna né rilevazioni in tempo reale.

## Aggiornamenti dell’app

Alla prima apertura dopo questa versione, chiudi tutte le finestre di Atlante e riapri dall’icona con una connessione attiva se mancano le nuove voci. Per gli aggiornamenti successivi, quando vedi **Aggiorna app** salva ciò che stai modificando e poi tocca il pulsante. Evita di rimuovere l’app o cancellare i dati del sito per aggiornarla.

## Se qualcosa non torna

- Se una richiesta rimane in attesa, controlla il Mac e l’app Atlante. Evita di inviarla una seconda volta. Se la copia è cambiata, controlla le operazioni registrate prima di reinserirla.
- Evita di modificare contemporaneamente la stessa voce sui due dispositivi. Il Mac confronta la versione prima di applicare un comando. Rimane un breve intervallo tra il controllo e il salvataggio.
- Se hai già aperto la versione precedente del sito, chiudi tutte le finestre di Atlante e riapri il link. Ricarica una volta anche la pagina già aperta sul Mac.
- Per sospendere o riprendere insieme la sincronizzazione e il mittente delle notifiche sul Mac usa **Gestisci sincronizzazione.command**. In Impostazioni su iPhone, **Scollega iPhone** rimuove chiave e copia locali. Non elimina la copia cifrata sul sito né quella sul Mac.

Il servizio usa richieste in uscita e cifra i contenuti prima di inviarli. Proteggi i tuoi dispositivi. Atlante è uno strumento di ricerca e simulazione. Non trasmette ordini.
