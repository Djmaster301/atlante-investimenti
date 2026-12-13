# Prezzi, conversioni e catalogo di Atlante

L’archivio della consegna contiene 252 strumenti e 132.738 osservazioni. Il 13 dicembre 2026 UTC sono state aggiornate le 22 serie cripto. Per le 21 coppie Kraken l’ultima chiusura è il 12 dicembre. BNB è all’11 dicembre. L’ultima data comune è l’11 dicembre 2026. Le quotazioni sono differite. Il valore in euro che ne deriva è una stima per la ricerca personale. Spese, fiscalità, spread, liquidità effettiva e condizioni del proprio intermediario possono cambiare il risultato.

| Gruppo | Strumenti | Osservazioni per strumento |
|---|---:|---:|
| Azioni | 153 | 498–511 |
| ETF azionari | 33 | 500–511 |
| Criptovalute | 22 | 720–730 |
| Valute, EUR incluso | 20 | 553 |
| ETF obbligazionari | 7 | 503–507 |
| ETC sulle materie prime | 8 | 504–506 |
| Immobiliare quotato e REIT | 6 | 501–510 |
| Monetario e titoli a brevissima scadenza | 3 | 507–511 |

## Metodo e limiti

- [Yahoo Finance](https://finance.yahoo.com/quote/VWCE.DE/history/) fornisce due anni di chiusure giornaliere per i titoli quotati e BNB/EUR tramite un’interfaccia pubblica senza garanzia di continuità. Atlante usa il fuso del mercato ed esclude il giorno corrente fino a 30 minuti dopo la chiusura regolare indicata dal fornitore. Il prezzo storico può già incorporare i frazionamenti. Si usa la serie rettificata del fornitore solo se completa, altrimenti l’intera serie analitica coincide con le chiusure. I dati possono subire revisioni retroattive.
- [Kraken](https://docs.kraken.com/api-reference/market-data/get-ohlc-data) fornisce le altre 21 coppie in EUR. L’ultima candela aperta è sempre esclusa. La finestra dell’API copre circa due anni. Giorni UTC, compresi sabato e domenica. Il volume è quello della sola sede di scambio. Per BNB il volume non viene usato, data l’incertezza sull’unità. Le stablecoin presentano rischio di controparte e di scostamento dal valore obiettivo.
- I [cambi di riferimento BCE](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html) sono espressi in unità di valuta estera per euro. Dividiamo il prezzo locale per quel tasso. Invertiamo il tasso per valutare una singola unità di valuta, mentre EUR resta pari a 1. Le quotazioni in pence sono divise per 100 prima di applicare il cambio GBP. In mancanza di un fixing di giornata si usa il più recente già trascorso entro cinque giorni solari. Oltre quel limite la riga manca. Il fixing non è una proposta di cambio eseguibile e può avere un orario diverso dalla chiusura locale.
- VWCE.DE è un riferimento azionario globale. AGGH.MI e VAGF.DE sono fondi obbligazionari con copertura in euro. La categoria monetaria include XEON.DE e due fondi governativi a breve durata, C3M.PA e XG01.DE, che hanno rischio di tasso. Gli ETC possono divergere dai prezzi spot. Le categorie sono indicative e più strumenti possono esporsi alle stesse società, materie prime o indici. Le quotazioni in euro non eliminano il rischio di cambio del sottostante.
- La lista iniziale privilegia grandi aziende e strumenti liquidi. Lo storico dei componenti odierni soffre di selezione e sopravvivenza. Usarlo per ricostruire decisioni passate come se la composizione e le revisioni fossero note allora produrrebbe stime distorte.
- La prima acquisizione ha due intervalli oltre sette giorni solari, in CSNDX.MI ed ERNX.DE tra il 23 dicembre 2025 e il 5 gennaio 2026. L’applicazione conserva le osservazioni effettive e lascia i vuoti. Le variazioni fra due osservazioni possono coprire più sedute. Prezzi rilevati nella stessa data possono riferirsi a orari diversi.

## Archivio e aggiornamenti

Ogni elemento di `data/markets.json` ha `id`, nome, classe, settore, area, valuta, fonte e collegamento. `history` contiene righe ordinate `[data ISO, chiusura EUR, chiusura analitica EUR, volume o null]`. `nativePrice` indica l’ultimo prezzo prima della conversione, `fxDate` il fixing applicato, `fxCarryDates` le date con fixing precedente. `adjusted` documenta la disponibilità della serie rettificata. `gaps` segnala gli intervalli oltre sette giorni, o oltre un giorno per le cripto. `skipped` sul flusso Yahoo conta i record esclusi per prezzo o conversione assenti.

`knownAt` è il momento UTC dell’acquisizione riuscita. `payloadSHA256` e, quando pertinente, `fxPayloadSHA256` identificano le risposte originali, che non vengono archiviate con il programma. La fotografia corrente viene sostituita durante l’aggiornamento. Per conservare una prova storica servono anche dati e decisioni congelati al momento della valutazione.

L’azione di aggiornamento del server chiama `markets.refresh(progress=...)`. Si può eseguire `python3 markets.py` dalla cartella del progetto con il server fermo. Sono necessari curl e il database dei fusi orari del sistema. Le richieste sono spaziate per fonte e una risposta HTTP 401, 403 o 429 sospende il servizio per 15 minuti nel processo. La cache dura fino a sei ore, o trenta minuti se manca l’ultima data attesa. `force=True` ignora la cache. La scrittura atomica avviene ogni 20 strumenti e a fine lavoro. Per questo la fotografia può includere orari di acquisizione diversi. Un errore mantiene l’ultima serie valida, segnala `error` e aggiorna `lastAttemptedAt`. Senza una serie precedente restano lo storico vuoto e il prezzo nullo.

## Catalogo aggiuntivo

La fotografia di `data/catalog.json` contiene 503 simboli statunitensi da [S&P 500 Companies, DataHub](https://github.com/datasets/s-and-p-500-companies) e 600 europei dalla [tabella STOXX Europe 600 su Wikipedia](https://en.wikipedia.org/wiki/STOXX_Europe_600#Index_components), rielaborata per mappare i simboli delle sedi locali. Sono elenchi pubblici indicativi, senza garanzia di allineamento agli indici ufficiali. Inizialmente 156 simboli erano già attivi, 947 erano aggiuntivi. La verifica puntuale della disponibilità avviene all’importazione.

- `catalog.search(q)` cerca localmente per simbolo, nome o ISIN europeo e restituisce fino a 40 titoli non attivi. Nello scanner scegliere **Cerca anche nel catalogo esteso**.
- `catalog.add(symbol)` scarica solamente il titolo presente in elenco e l’eventuale cambio necessario, controlla il ticker, il tipo e la valuta. Se l’importazione riesce, il titolo rimane attivo negli aggiornamenti successivi. Alcuni simboli possono cambiare sede o interrompere le negoziazioni. Verificare sempre nome e mercato. Lo storico dei prezzi può arrivare prima dei fondamentali e del relativo punteggio.
- `python3 catalog.py` rigenera il catalogo locale dalle due fonti, senza importare prezzi. Una struttura diversa o incompleta lascia intatto il catalogo precedente.
- `python3 -m unittest -v test_markets` esegue le verifiche di coerenza e i test di errore senza contattare i fornitori.

L’archivio è destinato alla ricerca locale. Prima di pubblicare o redistribuire dati occorre verificare le condizioni di ciascun fornitore.
