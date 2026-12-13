# Atlante · Laboratorio

Questa sezione misura strategie in euro su conti virtuali. Nessun ordine raggiunge un intermediario. I risultati servono a formulare e verificare ipotesi. La prova storica sfrutta la composizione attuale del catalogo, quindi soffre di possibili distorsioni da selezione, sopravvivenza e revisioni dei prezzi.

## Come leggere un esperimento

1. In **Storico** scegli il mercato e imposta capitale, data di fine facoltativa, durata e frequenza. In **Costi e parametri** imposta commissione fissa e attrito variabile per singola esecuzione. Riprova con costi maggiori e periodi diversi. Conserva l’elenco delle varianti, anche quelle sfavorevoli.
2. In **Prospettico** scegli prima una regola, un universo e i costi. Per usare i modelli, avvia **Prepara segnali AI** e aspetta che aumenti la copertura. Il pulsante richiede fino a otto strumenti idonei, alternando le classi e dando precedenza ai candidati privi di risposta. Se la sorgente AI manca o si astiene, la copertura può restare nulla.
3. **Registra protocollo** fissa la configurazione, il catalogo e la prima osservazione. La stessa configurazione già attiva si riapre. La registrazione è possibile anche con copertura nulla. Il motore avanza al primo aggiornamento utile del server in un nuovo giorno UTC con una nuova seduta del riferimento. Non ricostruisce giornate perse. **Rileggi** consulta ciò che è stato registrato. **Archivia** arresta i nuovi campioni dopo conferma e mantiene i precedenti.
4. Confronta C con B dopo tutti i costi. Controlla quante decisioni cambiano, se il capitale effettivamente investito è comparabile, il drawdown, la concentrazione e i dati mancanti. Una differenza favorevole su poche decisioni è fragile. Se la copertura AI è nulla, manca una prova dell’effetto del modello. Verifica a parte se lo strumento risparmia tempo.
5. Conserva **Risultati e operazioni** e **Dati e impronte**. Quest’ultimo verifica la corrispondenza dei dati storici con l’ultima simulazione e avvisa se sono cambiati. Esportalo prima di aggiornare le fonti.

## Regole fissate nella versione 1.1

| Regola | Universo e revisione | Criterio |
| --- | --- | --- |
| Momentum | Una classe, settimanale o mensile | Rendimento in EUR fra 63 e 5 sedute prima, ordine decrescente. Richiede 64 rilevazioni. |
| Allocazione | Più classi, mensile | Stesso momentum. Due ETF azionari dividono il 70% meno la quota cripto, un obbligazionario pesa il 20%, un monetario il 10% e una cripto da 0 a 20%. Si ribilancia se cambia la composizione o almeno un peso dista oltre 5 punti dall’obiettivo. I pesi effettivi possono superare gli obiettivi tra due revisioni. |
| Qualità | Solo azioni, trimestrale, prospettica | Percentile di redditività calcolato dall’applicazione sui dati acquisiti. Una revisione successiva non cambia i punteggi già registrati. |
| Eventi | Una classe, giornaliera, prospettica | Numero di notizie associate e acquisite negli ultimi cinque giorni. L’attenzione mediatica può riflettere eventi negativi. La direzione dipende dal modello solo nei conti C e D. |

La selezione avviene alla prima osservazione idonea del periodo di calendario. In assenza di prezzi comuni, le posizioni restano valutate all’ultimo valore osservato e l’intero ribilanciamento attende. Una decisione ancora aperta può essere sostituita alla revisione successiva. Le chiusure internazionali della stessa data avvengono a ore diverse.

### Calendari e copertura minima

Per ogni classe con peso positivo calcoliamo il massimo numero di strumenti quotati nello stesso giorno nelle **20 sedute precedenti del riferimento**. Usiamo tutte le sedute precedenti disponibili se sono meno di 20. Si richiede almeno l’80% di quel massimo, arrotondato per eccesso e con minimo di un titolo. Il calcolo riguarda solo le quotazioni. Una notizia mancante, l’assenza di un fondamentale o l’astensione del modello non bloccano da sole la revisione.

La finestra è di circa un mese di borsa e limita l’effetto di interruzioni lontane nel tempo. La soglia tollera l’assenza di un titolo su cinque e riduce i ribilanciamenti causati dalla chiusura di interi mercati. È una scelta prudenziale fissa della versione 1.1, applicata prima di osservare il rendimento successivo. Non è una soglia ottimizzata. Può non cogliere chiusure piccole oppure adattarsi a una carenza di dati prolungata. Nelle classi con meno di cinque strumenti richiede la presenza di tutti quelli di norma quotati.

Se anche una classe scende sotto soglia, nessun conto genera nuovi pesi. Prezzi, valutazioni e ordini già decisi seguono la procedura ordinaria. Si ritenta alla seduta successiva. Un periodo interamente scoperto rimane senza decisioni. Il rapporto elenca ogni rinvio con data, classe, quotazioni disponibili e minimo richiesto. Per esempio, con un massimo recente di 153 azioni servono 123 prezzi. Una seduta con 60 azioni disponibili resta nel grafico e non determina una rotazione automatica delle posizioni.

Le prove prospettiche già avviate in versione 1.0 conservano il calendario originale. Per adottare la regola di copertura si può registrare un nuovo protocollo mantenendo consultabile quello precedente.

| Conto | Regola |
| --- | --- |
| A · Passivo | Acquisto e mantenimento del riferimento della classe. Nell’allocazione compra il paniere dei riferimenti con gli stessi pesi di classe iniziali. |
| B · Quantitativo | Primi N strumenti a pesi uguali, o pesi di classe per l’allocazione. Se manca un’intera classe, la quota corrispondente resta liquida. |
| C · Ibrido | Riordina la graduatoria B sottraendo alla posizione il segnale AI fra −1 e 1 moltiplicato per il massimo fra 1 e il 15% della lunghezza della lista. Senza risposta conserva il punteggio di partenza. |
| D · Solo AI | Fra gli strumenti idonei alla regola, sceglie i segnali positivi in ordine decrescente. Le quote prive di segnale positivo restano liquide. La lista è già filtrata per idoneità, quindi anche D dipende dal filtro di partenza. |
| E · Casuale | Una delle 100 repliche, stesso universo idoneo, numero di posizioni, calendario, regole sui costi e pesi di classe di B. Il ricambio può differire. |

Ogni conto parte dallo stesso capitale, inizialmente 10.000 €. Solo il registro prospettico include C e D. I segnali sono ammessi per sette giorni dalla generazione. Se il modello analizza solo titoli già primi per momentum, la copertura è selettiva e la conclusione riguarda il processo combinato. Un archivio di notizie odierne o un modello addestrato dopo gli eventi potrebbero incorporare informazioni successive.

I riferimenti sono VWCE.DE per azioni ed ETF, AGGH.MI per obbligazioni, XEON.DE per monetario, IWDP.MI per immobiliare, PHAU.MI per materie prime, BTC per criptovalute e USD per valute rispetto all’euro. Sono proxy con rischi propri. Il calendario dell’allocazione è quello di VWCE.DE. Per una valuta si misura la variazione della sua quotazione in euro, senza portage, leva o remunerazione dei depositi.

## Esecuzione e rendicontazione

- L’ordine simulato usa la prima chiusura comune disponibile con data successiva alla decisione. Nello storico il periodo effettivo viene accorciato fino a quando almeno un candidato per classe dispone di 64 rilevazioni e il riferimento è quotato. I prezzi rettificati in euro possono essere ricalcolati dalle fonti. Nel prospettico si concatena la variazione tra l’ultimo dato comune e il nuovo prezzo per evitare salti da riaggiustamento.
- Le quote sono frazionarie. Le vendite finanziano gli acquisti. L’algoritmo riduce proporzionalmente gli acquisti per coprire i costi e impedire saldi di cassa negativi. La liquidità residua è infruttifera. Le posizioni aperte sono valutate senza una vendita finale forzata. Il modello non stima profondità, impatto effettivo dell’ordine, sospensioni o perdita totale di uno strumento scomparso.
- La commissione e l’attrito in punti base si applicano in acquisto e in vendita. Un punto base equivale a 0,01%. L’imposta opzionale è una sensibilità semplificata sui singoli guadagni realizzati, con costo medio e senza compensazioni. Per C e D si sottrae dal saldo il canone mensile esterno moltiplicato per 12 e per i giorni trascorsi divisi per 365. Il canone non riduce il budget operativo. Se supera il valore del conto, il saldo netto può essere negativo e le statistiche sui rendimenti sono sospese.
- Il rendimento è cumulato. Il CAGR richiede 365 giorni. Il drawdown misura il calo percentuale più profondo da un picco. Turnover = acquisti e vendite in valore assoluto divisi per il capitale medio prima del canone. La frequenza di successo considera solo le vendite, comprese quelle parziali.
- Con almeno 20 intervalli si calcolano volatilità campionaria annualizzata, Sharpe con tasso zero, Sortino con obiettivo zero, beta e alfa da regressione sul passivo, tracking error dei rendimenti attivi. Per lo storico si usano 252 sedute annue o 365 nelle cripto. Nel prospettico si usa il numero annualizzato delle osservazioni effettive. Intervalli irregolari riducono la confrontabilità. L’errore standard indicativo dello Sharpe presume intervalli indipendenti e rendimenti approssimativamente normali.
- Da 60 intervalli si stimano gli intervalli esplorativi al 95% con 250 ricampionamenti di blocchi consecutivi lunghi cinque osservazioni, seme 137. Per il confronto C meno B si usano gli scarti appaiati per intervallo, in punti base, quando cambiano i pesi obiettivo. Un cambio di obiettivo può essere ancora in attesa di esecuzione. I risultati non correggono per confronti multipli, regimi di mercato o selezione opportunistica dei parametri.
- Le repliche casuali usano il seme scelto e i 99 successivi. La curva E rappresenta la prima replica. Si mostrano anche media, mediana, 5° e 95° percentile dei saldi finali. Il rango percentuale conta per metà le parità. Questo confronto descrive sorteggi nello stesso mercato, senza misurare la probabilità di guadagno futuro.

## Verifica delle esportazioni

Dalla directory di Atlante, con la stessa versione di Python e del motore, i seguenti comandi ricostruiscono una simulazione dai file JSON scaricati. Impostare `file` al nome e percorso dell’esportazione desiderata. Le osservazioni contengono prezzi e punteggi decisionali, sufficienti a replicare le operazioni. Per ricostruire anche la generazione dei punteggi conservare le fonti originali e il backup dell’applicazione.

```python
import json
from pathlib import Path
import lab

file = Path("atlante-replay.json")  # oppure atlante-export.json per il prospettico
data = json.loads(file.read_text(encoding="utf-8"))
frames = data["frames"]
live = "protocol" in data
if live:
    protocol = data["protocol"]
    version = protocol["version"]
    assert version in lab.VERSIONS
    digest = lab.sha(protocol)
    assert digest == data["protocolHash"]
    assert len(data["hashes"]) == len(frames)
    for frame, expected in zip(frames, data["hashes"]):
        digest = lab.sha([digest, frame])
        assert digest == expected
    cfg = protocol["cfg"]
else:
    cfg = data["cfg"]
    version = data["version"]
    assert version in lab.VERSIONS
    assert lab.sha([version, cfg, frames]) == data["hash"]
report = lab.simulate(cfg, frames, live, version)
print(report["chart"][-1])
```

Le tabelle SQLite `lab_runs`, `lab_frames`, `lab_stops` e `lab_variants` rifiutano modifiche e cancellazioni ordinarie. La catena SHA-256 collega protocollo e osservazioni. Un amministratore locale potrebbe riscrivere database e impronte. Le impronte non certificano la data presso un soggetto terzo. Conservare una copia esterna per confronti successivi.

Per eseguire le verifiche automatiche usare `python3 -m unittest -v test_lab`. I casi sintetici includono date future, campioni insufficienti, costi e imposte, ricalcoli dei prezzi, duplicati giornalieri, dati assenti, registrazione e riproduzione deterministica.

## Verifica su periodi distinti

Nella scheda Robustezza si fissano regola, mercato, parametri, data finale e numero di periodi. Ogni finestra riparte a capitale iniziale e usa le osservazioni precedenti disponibili per costruire il primo segnale. La tabella riporta esiti completi, parziali e assenti. I riepiloghi aggregano solo i periodi completi e gli scarti dal passivo sono espressi in punti percentuali. L’ipotesi di stress aumenta commissione fissa o attrito proporzionale sullo stesso calendario. Ridurre la sovrapposizione delle date non garantisce indipendenza statistica. Le prove sono esportabili in CSV e JSON, senza selezione automatica dei vincitori.
