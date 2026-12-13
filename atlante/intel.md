# Fonti e comitato locale

Il modulo `intel.py` usa Python e il comando di sistema `curl`. I dati pubblici sono raccolti in `data/intel.json`. La consultazione funziona anche senza rete. L’analisi linguistica richiede una copia già disponibile del modello locale `qwen:4b`. Il programma non scarica modelli.

## Che cosa misura

| Dato | Provenienza | Cautele |
| --- | --- | --- |
| Inflazione e disoccupazione nell’area euro | [Eurostat, IPCA](https://ec.europa.eu/eurostat/web/hicp/information-data) e [serie della disoccupazione](https://ec.europa.eu/eurostat/databrowser/view/une_rt_m/default/table) | Aggregato EA21. Le stime e le osservazioni provvisorie sono indicate quando la serie le segnala. |
| Tasso sui depositi | [BCE, serie giornaliera](https://data.ecb.europa.eu/data/datasets/FM/FM.D.U2.EUR.4F.KR.DFR.LEV) | Tasso ufficiale. Un conto o fondo monetario può offrire un rendimento differente. |
| Inflazione e disoccupazione negli Stati Uniti | BLS, [CPI-U](https://data.bls.gov/timeseries/CUUR0000SA0) e [LNS14000000](https://data.bls.gov/timeseries/LNS14000000) | Variazione a dodici mesi del CPI-U grezzo, disoccupazione destagionalizzata. |
| Comunicati e titoli | [Federal Reserve](https://www.federalreserve.gov/feeds/press_monetary.xml), [BCE](https://www.ecb.europa.eu/rss/press.html), [CoinDesk](https://www.coindesk.com/arc/outboundfeeds/rss/) e [Finviz](https://finviz.com/quote.ashx?t=AAPL) | Solo titoli, fonte e link. L’associazione per simbolo può essere indiretta. Un titolo di stampa da solo ha scarso valore probatorio. |
| Indicatori societari | [Finviz, esempio USA](https://finviz.com/quote.ashx?t=AAPL) e [Stock Analysis, esempio Italia](https://stockanalysis.com/quote/bit/ENEL/statistics/) | Indicatori aggregati alle condizioni della rilevazione. Copertura dei campi variabile. Le revisioni del consenso rimangono assenti quando mancano dati verificabili. |
| Operazioni di dirigenti e amministratori | Selezione di acquisti e vendite su Finviz con riferimento al [Form 4 presso la SEC](https://www.sec.gov/edgar/search/) | Il modulo estrae dalla fonte secondaria e conserva il collegamento al deposito. Il contenuto originale non viene verificato automaticamente. La data di deposito può differire dalla data dell’operazione. |
| Trimestrali e sorprese sugli utili | Modulo [earnings.py](earnings.md) | La prima osservazione locale rimane distinta dalla data dei risultati. |

I metadati `date` e `period` indicano il periodo osservato. Per le serie mensili il giorno 01 serve a ordinare il periodo. `knownAt` indica quando il programma ha rilevato l’informazione, in UTC. `publishedAt` indica la pubblicazione, se nota. I dati correnti possono includere revisioni e il codice evita di presentarli come informazioni già disponibili nei giorni precedenti.

Una richiesta fallita conserva i valori precedenti e aggiorna `status` con l’errore. La data della cache intera può differire dalla data delle singole osservazioni. Nello stato di una fonte, `knownAt` indica la più recente acquisizione riuscita del gruppo. Dopo un tentativo fallito o un riuso della cache resta visibile la data precedente. Il campo `checkedAt` registra il controllo. Per le schede societarie il collegamento aggregato mostra un esempio. Ogni strumento conserva il collegamento alla propria fonte. L’aggiornamento degli indicatori societari riusa le schede delle ultime dodici ore e distanzia le richieste a ogni fornitore. Risposte 403 e 429 o quattro errori consecutivi sospendono il gruppo interessato. I fornitori possono modificare struttura, accessibilità o condizioni d’uso. I dati sono destinati alla ricerca personale.

## Pertinenza delle fonti

Il controllo sui prezzi confronta strumento, provider e indirizzo della fonte con i formati del modulo mercati. Il comitato filtra le serie macro per area e sospende le letture direzionali sull’inflazione se manca l’indice dei prezzi pertinente. Per le società seleziona il titolo più recente che menziona il simbolo o il nome dell’emittente fra quelli collegati alla scheda. Se il collegamento è solo indiretto, lo dichiara e sospende il giudizio direzionale sulle notizie. Questa corrispondenza testuale può sbagliare in presenza di omonimie, nomi comuni o sigle ambigue. La corrispondenza del link con la fonte non prova l’esattezza dei valori.

## Come leggere un rapporto

`report(asset, context, use_ai=False)` usa le statistiche calcolate dal motore di Atlante e le fonti della cache. Produce sette schede senza generare un segnale numerico. I ruoli sono macro, fondamentali o struttura dello strumento, quantitativo, notizie e insider, contraddittorio, rischio e coordinamento. Il rischio segnala volatilità annualizzata almeno pari al 30% o perdita dal picco almeno pari al 20% nell’ultima finestra annuale disponibile. Sono soglie di attenzione euristiche e non predicono le perdite future.

Con `use_ai=True` il motore chiama sette volte lo stesso modello, in sequenza. Le ultime tre chiamate vedono anche i giudizi già espressi. Il modello sceglie una lettura fra alternative formulate per quel contesto e cita una fonte disponibile per quel ruolo. Lo schema [JSON di Ollama](https://docs.ollama.com/api/chat) è verificato nuovamente in Python. I numeri e le descrizioni delle evidenze vengono forniti dal programma. Una citazione valida prova che il riferimento era ammesso, senza garantire che l’interpretazione sia corretta. Un articolo può contenere testo fuorviante. In assenza di notizie il ruolo si astiene e la fonte del prezzo identifica unicamente lo strumento.

Il processo ascolta su `127.0.0.1:19561`. L’avvio avviene a richiesta con cloud disabilitato, un solo modello e una sola elaborazione simultanea. Il processo creato da Atlante si arresta dopo circa 90 secondi di inattività o alla chiusura dell’applicazione. Le richieste al modello rimangono sul computer e contengono solo dati pertinenti allo strumento. Movimenti, importi del portafoglio, note personali e punteggio precedente restano esclusi. Le richieste ai fornitori pubblici espongono i simboli delle quotazioni consultate.

Il comitato sospende l’AI quando mancano prezzi pubblici verificabili, almeno una serie macro recente o, per un’azione, una scheda societaria recente. Sono esclusi prezzi importati manualmente, dati futuri, prezzi più vecchi di cinque giorni o due per le cripto e serie prive di rendimenti a 21 e 63 osservazioni, volatilità o perdita dal picco. I fondamentali devono risalire al massimo a quattordici giorni. Per le notizie la finestra è di dieci giorni, per le operazioni insider di quarantacinque. Le serie macro devono essere state lette negli ultimi sette giorni e il mese di riferimento deve rientrare negli ultimi cento giorni.

Il campo `mode` può valere `rules`, `mixed` oppure `ollama`. Se uno dei sette giudizi fallisce o viola il formato, il rapporto conserva i contributi validi, usa regole per le parti mancanti e lascia `signal` nullo. Con sette risposte valide, il coordinatore può astenersi con valore zero oppure confermare il segno della maggioranza. La forza del segnale è il valore assoluto della differenza fra pareri favorevoli e avversi, diviso per sei. I pareri sono correlati. Questo valore non misura una probabilità né il rendimento atteso. L’indicazione di confidenza resta qualitativa e priva di calibrazione statistica.

Il registro del server conserva data, versione del prompt, modello e impronta, contenuto delle richieste, risposte ammesse, fonti, eventuali errori e impronta degli input. I voti non validati vengono esclusi. Un segnale acquisisce significato sperimentale solo nelle valutazioni successive alla sua effettiva produzione. Per giudicarne l’utilità servono confronti prospettici dopo costi effettivi e con strumenti di controllo.

## Verifiche

Dalla cartella `atlante` eseguire `python3 -m unittest -v test_intel` per i test offline. Il controllo facoltativo seguente esegue un rapporto locale senza modificare il registro. Richiede dati recenti e Ollama installato.

```sh
python3 - <<'PY'
import engine, intel, json
context = intel.load()
assets = engine.enrich(json.loads((intel.ROOT/'data/markets.json').read_text()), context, {}, {})
report = intel.report(next(a for a in assets if a['id']=='AAPL'), context, True)
print(report['mode'], report['model'], report['error'], len(report['roles']))
assert report['mode']=='ollama' and report['signal'] is not None
PY
```
