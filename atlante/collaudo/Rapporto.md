# Atlante · Prova storica del motore

**Dati fino al 2026-12-11** · Vendite e acquisti virtuali in EUR · 34 configurazioni · 100 controlli casuali per configurazione

Con i costi di base, la regola quantitativa supera il riferimento in **7 casi su 17** e la mediana delle repliche casuali in **12 su 17**. In **3** casi supera entrambi mantenendo una perdita massima dal picco minore o uguale a quella del riferimento. Con attriti più alti supera il riferimento in **6 casi su 17**.

Le configurazioni condividono mercati, date e spesso gli stessi titoli. Si tratta di confronti descrittivi dipendenti. Il campione è troppo breve e selezionato per concludere che la strategia sia redditizia. **Questa prova non misura il contributo dell’AI.** Per stimarlo serve confrontare i conti prospettici C e B dopo i costi, controllando quante decisioni il modello ha realmente modificato.

In **3 dei 7** casi sopra il riferimento il capitale finale resta sotto i 10.000 € iniziali. Il vantaggio relativo e il guadagno assoluto rispondono a domande diverse.

## Tutte le configurazioni

Le colonne A e B mostrano rispettivamente rendimento del riferimento e rendimento quantitativo. Lo scarto è B meno A in punti percentuali. La colonna «Scarto con costi alti» ricalcola entrambi i conti. Le perdite dal picco sono espresse con segno negativo.

| Gruppo | Cadenza | A | B | Scarto | Scarto con costi alti | Mediana casuale | Calo massimo B | Operazioni B |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Azioni | Mensile | 15,17% | -8,45% | -23,62 | -26,56 | 16,75% | -41,99% | 104 |
| Azioni | Settimanale | 15,17% | 29,53% | 14,36 | 4,23 | 8,19% | -37,33% | 350 |
| ETF azionari | Mensile | 15,17% | 13,99% | -1,18 | -3,98 | 11,08% | -16,17% | 93 |
| ETF azionari | Settimanale | 15,17% | 3,39% | -11,79 | -18,24 | 4,12% | -19,63% | 320 |
| Valute fiat | Mensile | 8,35% | 3,79% | -4,56 | -7,09 | 2,06% | -2,45% | 91 |
| Valute fiat | Settimanale | 8,35% | 1,86% | -6,50 | -12,98 | -3,97% | -4,09% | 317 |
| Obbligazioni | Mensile | -0,06% | -2,84% | -2,78 | -4,71 | -1,06% | -5,14% | 54 |
| Obbligazioni | Settimanale | -0,06% | -3,93% | -3,87 | -8,88 | -4,89% | -6,35% | 184 |
| Monetario | Mensile | 2,09% | 1,23% | -0,85 | -3,09 | 1,05% | -0,13% | 15 |
| Monetario | Settimanale | 2,09% | -1,14% | -3,23 | -11,15 | -2,08% | -1,39% | 53 |
| Immobiliare | Mensile | 15,14% | 19,41% | 4,27 | 2,26 | 14,18% | -13,65% | 51 |
| Immobiliare | Settimanale | 15,14% | 18,27% | 3,13 | -2,49 | 10,56% | -16,81% | 188 |
| Materie prime | Mensile | -6,05% | -0,33% | 5,72 | 3,93 | 9,72% | -28,08% | 67 |
| Materie prime | Settimanale | -6,05% | 3,01% | 9,06 | 2,90 | 2,71% | -23,56% | 260 |
| Cripto | Mensile | -43,44% | -29,80% | 13,64 | 11,57 | -38,18% | -48,36% | 96 |
| Cripto | Settimanale | -43,44% | -37,72% | 5,72 | 0,50 | -45,72% | -47,57% | 332 |
| Allocazione | Mensile | 7,85% | 4,51% | -3,34 | -6,43 | 6,56% | -13,92% | 99 |

## Procedura

- Finestra di 365 giorni di calendario fino all’ultima data comune dei riferimenti. Il CSV riporta le sedute effettive e gli estremi per ogni mercato.
- 10.000 € iniziali. Commissione di 1 € e 5 punti base per eseguito. Nel caso più oneroso si applicano 2 € e 20 punti base. Tasse, remunerazione della liquidità e costi AI pari a zero. Il cambio fiat è misurato in euro senza interessi.
- Momentum fra 63 e 5 sedute prima, a pesi uguali. Numero di posizioni pari a metà della classe arrotondata per difetto, con minimo una e massimo cinque. Nell’allocazione mensile si applica il protocollo multiattivo con quota cripto del 5%.
- Controlli casuali con semi da 42 a 141, stesso calendario e stesse regole di costo. Il primo prezzo usato per un’esecuzione deve essere successivo al segnale. La scelta dei componenti di oggi comporta distorsioni di sopravvivenza e selezione. I riferimenti sono veicoli o singoli asset, con esposizioni e rischi diversi.
- Non è stato ottimizzato alcun parametro sulla base dei risultati della tabella. Non sono stati esclusi risultati sfavorevoli. Le 34 varianti e le impronte delle serie elaborate sono nel [CSV](simulazioni.csv).
- Il programma esegue controlli su saldi finali, assenza di segnali AI storici, ordine delle date di decisione ed esecuzione e ampiezza della serie. Metodo e limiti sono descritti in [Laboratorio](../lab.md).

Motore `atlante-lab-1.1` · SHA-256 del file dei prezzi `6e21657762ebc45839a9e2651dafac635f712d58030921ecbea2e460d89d72a4`
