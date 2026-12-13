# Atlante

Atlante è un laboratorio personale per simulare un portafoglio e studiare azioni, ETF, valute, criptovalute e altre classi di investimento. I dati iniziali sono di esempio, con prezzi differiti. Le analisi sono strumenti di ricerca, non istruzioni per eseguire operazioni. Atlante non invia ordini.

## Avvio sul Mac

Servono Python 3.11 o successivo, Node.js recente e npm. Da questa cartella esegui

```sh
cd atlante
python3 prepare-sample.py
npm ci
npm run build
python3 server.py
```

Apri [Atlante sul Mac](http://127.0.0.1:8765/). Il registro personale è salvato in `atlante/data`, esclusa da Git. Lo script iniziale copia solo i file di esempio mancanti. I backup personali e le credenziali devono rimanere fuori dal repository.

Consulta la [guida desktop](atlante/README.md) per modelli, fonti, analisi, aggiornamenti e limiti. Per verificare il motore esegui `python3 -m unittest discover` dalla cartella atlante.
