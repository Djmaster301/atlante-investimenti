# Atlante

Atlante è un’applicazione locale per confrontare investimenti in euro, simulare un portafoglio e verificare quanto cambia una decisione con il supporto di un modello linguistico. Le operazioni sono virtuali. Non richiede le credenziali di un intermediario e non può inviare ordini.

## Aprire sul Mac

1. Se hai ricevuto lo ZIP, estrai l’intera cartella **Atlante** in una posizione scrivibile.
2. Fai doppio clic su **Avvia Atlante.command**. Si apre [Atlante sul Mac](http://127.0.0.1:8765/). Se l’app è già in esecuzione il comando riapre la finestra.
3. Per fermare il processo avviato dal comando premi Control+C nella relativa finestra di Terminale.

In alternativa, dalla cartella del progetto esegui `python3 server.py --open`. Serve Python 3.11 o successivo. Il pacchetto contiene già interfaccia compilata, caratteri e dati iniziali. Gli aggiornamenti usano `curl` e la rete. La consultazione della copia iniziale funziona anche offline. Per scegliere una porta diversa usa per esempio `ATLANTE_PORT=8766 python3 server.py --open`.

Il servizio accetta connessioni soltanto dal computer su cui è avviato. L’interfaccia si adatta a finestre strette. Sul Mac configurato per iPhone opera anche un servizio separato di sincronizzazione. Le richieste restano in uscita, senza aprire la porta 8765 su Internet. Apri **Collega iPhone** nella cartella outputs per trovare il QR e il codice personale. Il servizio non è incluso nella distribuzione autonoma per Mac.

## Primo percorso di prova

- **Panoramica** mostra un portafoglio dimostrativo da 10.000 € ricostruito su circa 120 giorni. L’esempio scorre con la data e resta separato da quello personale.
- **Riepilogo** ordina le informazioni per giornata o settimana. Esporta il resoconto con le fonti in formato TXT oppure HTML. Il file HTML è autosufficiente, si legge anche offline sul telefono e si può stampare. Le fonti esterne si aprono con una connessione. I pesi delle posizioni possono essere inclusi, quindi verifica il contenuto prima di condividerlo.
- **Scanner** permette di filtrare per classe, area, volatilità, nome e settore. Cerca un simbolo e usa il catalogo esteso per importare nuove azioni. Apri Altri filtri per combinare copertura, andamento, qualità dei dati e trimestrali imminenti. Dai un nome alla ricerca per salvarla. La stella salva un’osservazione motivata. Il punteggio è relativo alla singola classe e mostra la copertura. Una posizione elevata in una classe non è confrontabile con lo stesso numero in un’altra.
- **Confronta** allinea le date comuni di 2–6 strumenti e mostra base 100, cali dal picco, correlazioni e rapporti di conversione. Le chiusure di mercati diversi possono riferirsi a orari differenti.
- **Notizie, trimestrali e avvisi** mostrano fonte, date e collegamenti. Valuta gli avvisi per misurarne l’utilità. In Avvisi puoi aggiungere condizioni personali. Un avviso scatta alla prima rilevazione valida che soddisfa la condizione e si riattiva dopo un rientro osservato. Non è un sistema in tempo reale. Le date stimate possono cambiare. I segnali delle notizie e le comunicazioni degli insider richiedono verifica.
- **Dossier** si apre selezionando uno strumento. Leggi i sette pareri, esamina fattori, scenari ed eventuali componenti dei fondi. Puoi controllare i riferimenti e registrare gli errori in Fonti. La scorciatoia ⌘ K o Ctrl K apre la ricerca.
- **Portafoglio** permette di registrare versamenti, prelievi, acquisti, vendite, proventi e spese. Passa a Personale, poi a Movimenti. Inizia da un versamento. La sezione Piano e obiettivi stima l’effetto di contributi, costi, imposte e inflazione ipotetici. Stress e profilo misura gli effetti di shock simultanei e il contributo di ogni posizione al rischio. Riferimento ripete gli stessi flussi su un altro strumento a scelta. Il valore predefinito usa VWCE.DE, 1 € e 5 punti base per eseguito. Puoi cambiare anche la frazionabilità delle quote. I proventi distribuiti e le tasse del riferimento sono esclusi. La negoziazione può slittare quando mancano quotazioni.
- **Laboratorio** distingue prova storica, registrazione prospettica, collaudo iniziale e robustezza. Quest’ultima confronta da 2 a 6 finestre disgiunte di 3, 6 o 12 mesi con due livelli di costo. Segnala i periodi parziali o mancanti ed esclude entrambi dalle medie. Il [rapporto completo](collaudo/Rapporto.md) include anche le simulazioni sfavorevoli. Le operazioni partono dalla chiusura disponibile dopo la decisione. La prima analisi da fare nella prova prospettica è il confronto fra C e B, dopo costi e a parità di protocollo.
- **Diario** blocca motivazione, riferimento, direzione, fiducia e orizzonte prima di conoscere il risultato. Dopo la scadenza consente di aggiungere una conclusione. I rendimenti sono lordi. L’ipotesi è sospesa se le serie sono state integrate a mano o manca una chiusura comune entro dieci giorni.
- **Impostazioni** raccoglie fonti, soglie, notifiche, controllo del registro e backup. Il valore della ricerca si può stimare inserendo il tempo settimanale usato prima e dopo, compresa la verifica dei dati.

## Dati, AI e cadenza

I dati iniziali coprono 252 strumenti, incluse 22 cripto e 20 divise fiat con EUR. Le principali classi aggiuntive sono ETF azionari e obbligazionari, ETC, immobiliare quotato e monetario. Sono veicoli quotati e presentano rischi diversi dai sottostanti. I prezzi sono differiti e possono essere rivisti. La disponibilità degli aggiornamenti dipende dai fornitori. Le date del dossier prevalgono sulla data dell’ultimo ciclo.

Per avviare senza aggiornamenti pianificati usa `python3 server.py --no-schedule --open`. Il server in modalità ordinaria prova l’aggiornamento quotidiano dalle 08 locali, se è in esecuzione. Riaprendolo dopo l’ora può recuperare il ciclo della giornata. Le informazioni già raccolte vengono riutilizzate per limitare le richieste. Non ricostruisce ex post decisioni AI per le giornate perse. Per le partecipazioni dei fondi usa il pulsante dedicato nelle impostazioni. Le notifiche del browser sono facoltative e richiedono permesso e una scheda aperta. La distribuzione autonoma non installa servizi di avvio automatico. Sul Mac abbinato, il servizio di sincronizzazione si avvia al login e richiede che Atlante sia attivo.

L’analisi predefinita usa regole deterministiche. **Esegui AI locale** usa Ollama con `qwen:4b` già presente sul Mac, sulla porta locale 19561. Il modello non è incluso nello ZIP. Su una macchina priva del modello rimangono disponibili i rapporti a regole. L’app non scarica modelli e non trasmette il portafoglio a un servizio AI esterno. Le sette letture usano lo stesso modello con ruoli differenti. Una fonte ammessa non rende automaticamente corretta l’interpretazione.

L’AI automatica è disattivata all’inizio. Se abilitata valuta al massimo i primi otto osservati in ordine alfabetico. Il punteggio azionario assegna il 20% a qualità, il 20% a valutazione, il 15% alla crescita, il 15% al momentum, il 10% alla solidità, il 10% alle revisioni e il 10% al segnale AI. Le revisioni del consenso rimangono assenti quando non verificabili. I pesi disponibili sono riproporzionati. Le altre classi hanno fattori dedicati.

## Contabilità e CSV

Il modello del registro è scaricabile dalla scheda Movimenti. Sono accettati punto e virgola o virgola come delimitatori, intestazioni in prima riga, date ISO e importi in euro. Con virgole decimali scegli il punto e virgola come separatore. I simboli devono appartenere al catalogo già importato.

```csv
date;type;id;qty;price;fee;amount
2026-03-16;deposit;;;;;1000
2026-03-16;buy;VWCE.DE;2;140;1;
2026-04-15;income;;;;;3.50
```

Gli importi sono illustrativi. Le operazioni ammesse sono `deposit`, `withdraw`, `buy`, `sell`, `income`, `fee`. L’importazione aggiunge le righe in blocco. Una riga non valida annulla il blocco. Gli storni preservano la traccia nel registro. Nelle impostazioni puoi anche integrare lo storico di un singolo strumento con colonne `date,close,adjusted,volume` in EUR. Le importazioni di prezzi si possono annullare.

Il portafoglio usa le chiusure e registra separatamente distribuzioni, imposte e commissioni. Le quantità frazionarie sono consentite. Vendite allo scoperto, leva e saldo di cassa negativo sono esclusi. La base di costo è media. Il TWR considera i flussi esterni a inizio giornata. XIRR è calcolato dopo 30 giorni per i registri senza prelievi. Lacune prolungate sospendono TWR e calo massimo. La diagnostica a pesi attuali usa rendimenti rettificati e ipotizza pesi costanti. Le sovrapposizioni ETF si basano su partecipazioni parziali e sono limiti inferiori.

## Backup e recupero

I dati personali sono nel database `data/atlante.sqlite`, distinto dai file di mercato. Il backup completo ZIP è privato, contiene anche le serie e le impronte di controllo e non è cifrato. Conservalo in una posizione protetta. Esporta un backup prima di sostituire la cartella dell’app. L’archivio JSON del registro serve per l’ispezione e non contiene tutte le serie.

Per recuperare un backup completo fidato, nella cartella di Atlante esegui il comando seguente adattando i percorsi.

```sh
python3 archivio.py ~/Downloads/atlante-privato-2026-12-13.zip ~/Desktop/Recupero-Atlante
```

Il comando verifica contenuto, impronte e database. Crea una nuova cartella con la sottocartella `data` e rifiuta di sovrascrivere una destinazione esistente. Per usare i dati recuperati, estrai una seconda copia dell’app, sposta altrove la sua cartella `data` iniziale e inserisci la cartella recuperata al suo posto prima di avviare quella copia. Mantieni intatta la cartella precedente fino alla verifica in Impostazioni.

## Approfondimenti

- [Prezzi e catalogo](mercati.md)
- [Notizie, fondamentali e modello](intel.md)
- [Calendario e sorprese](earnings.md)
- [Laboratorio e statistiche](lab.md)
- [Architettura e verifiche](ARCHITETTURA.md)
- [Prova del modello per le otto classi](collaudo/Pareri-AI.md) e [verbale JSON](collaudo/dossier.json)
- [Risultati iniziali](collaudo/Rapporto.md) e [dati di tutte le varianti](collaudo/simulazioni.csv)

L’applicazione è destinata alla ricerca personale. I costi e le tasse dei simulatori sono ipotesi e non riproducono il trattamento fiscale individuale. Una simulazione favorevole non garantisce rendimenti futuri.
