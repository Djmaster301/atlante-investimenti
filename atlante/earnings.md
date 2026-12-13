# Calendario e sorprese trimestrali

`earnings.read()` restituisce le righe della cache ordinate dalla data più recente alla più remota. `earnings.refresh(progress=None)` legge le azioni del catalogo, aggiorna i dati delle schede scadute e salva `data/earnings.json` in modo atomico. Un callback facoltativo riceve l’avanzamento e un riepilogo delle fonti incomplete.

## Campi

| Campo | Significato |
| --- | --- |
| `id` | Simbolo di mercato uguale a quello in `markets.json`. |
| `date` | Giorno di pubblicazione o data prevista. Per le quotazioni statunitensi vale il calendario di New York. |
| `knownAt` | Prima rilevazione locale di questa versione del record, in UTC. Una revisione riceve una nuova data. |
| `estimate`, `actual` | Stima aggregata e risultato per azione nella valuta indicata. I dati mancanti restano nulli. |
| `status` | `reported` per un risultato, `estimated` per una data prevista, `confirmed` per una data riportata come confermata. |
| `period` | Trimestre fiscale indicato dal fornitore, se presente. |
| `surprise` | Percentuale calcolata come `100 × (risultato − stima) / valore assoluto della stima`. Assente con stima mancante o zero, o con risultato non disponibile. |
| `currency`, `source`, `url` | Valuta di quotazione, fonte e collegamento alla relativa scheda. |

Per gli Stati Uniti il programma legge dagli eventi pubblici di [Finviz](https://finviz.com/quote.ashx?t=AAPL) la coppia `epsEstimate` e `epsActual`. Mantiene la stessa base di calcolo e ignora la coppia separata `epsReportedEstimate` e `epsReportedActual`. Le date future della fonte sono trattate come stime prudenti. Il calendario non è esaustivo. Per l’Europa raccoglie la prossima data quando [Stock Analysis](https://stockanalysis.com/quote/bit/ENEL/statistics/) la qualifica come stimata o confermata. Queste schede europee non espongono la stessa coppia di dati sugli utili, quindi il calcolo della sorpresa rimane disattivato.

## Interpretazione

Una sorpresa positiva può anche corrispondere a una perdita inferiore alle attese. Stime vicine allo zero producono variazioni percentuali estreme. Verificare sempre i valori assoluti. I risultati storici possono essere stati rettificati e la stima associata può essere stata revisionata. La prima importazione di trimestri passati non dimostra quale consenso fosse disponibile prima dell’annuncio. Il calendario è informativo e resta escluso dal calcolo del punteggio e dalle simulazioni storiche.

L’archivio memorizza per simbolo l’ultima verifica in `sources`, l’impronta delle risposte valide e gli errori. Le righe valide rimangono disponibili se una richiesta successiva fallisce. In tal caso la data prevista potrebbe essere cambiata. Dopo un’acquisizione riuscita la scheda è riutilizzata fino al cambio del giorno locale. Così un aggiornamento automatico che parte qualche minuto prima del precedente non salta la giornata. Il modulo riprova dopo quattro ore in caso di errore e interrompe il gruppo se la fonte rifiuta l’accesso. I risultati con ora di pubblicazione successiva all’acquisizione vengono esclusi, anche nello stesso giorno. L’aggiornamento completo può richiedere diversi minuti.

`earnings.status()` raggruppa i risultati per fonte. Il conteggio indica le società con almeno una voce in archivio, incluse quelle con dati precedenti conservati dopo un errore. La data aggregata indica l’ultima acquisizione riuscita per quel fornitore e il collegamento apre una scheda di esempio. Per verificare data e provenienza di un risultato specifico consultare la singola riga. Una società senza date previste può comunque avere una serie storica di risultati.

Dalla cartella `atlante` i test si eseguono con `python3 -m unittest -v test_earnings`. Il test usa dati sintetici e una cartella temporanea. Un aggiornamento reale si esegue con `python3 -c "import earnings; print(len(earnings.refresh(print)))"`.
