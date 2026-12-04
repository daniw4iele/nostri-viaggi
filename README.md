# I nostri viaggi (versione web)

App web installabile sulla schermata Home di iPhone. Nessun server, nessun account:
i dati restano nel telefono (Safari) e si spostano solo con i file di backup JSON.

## Provarla sul Mac (senza pubblicarla)

Nel Terminale, dentro questa cartella `web`:

    python3 -m http.server 8000

poi apri http://localhost:8000 in Safari. Vai su **Dati › Importa file JSON** e scegli
`../strumenti/import_anteprima.json`.

## Sul telefono

1. Apri l'indirizzo pubblicato (GitHub Pages) in **Safari**.
2. Condividi › **Aggiungi alla schermata Home**.
3. Apri l'app dalla Home, **Dati › Importa file JSON** e scegli `import_anteprima.json` (da File).
4. Ogni tanto: **Dati › Esporta backup** › Salva su File › nella cartella condivisa.
   Sull'altro telefono si importa quel file (e viceversa): l'import unisce senza duplicati,
   sulla stessa voce vince la modifica più recente.

Attenzione: i dati dell'app aggiunta alla Home sono separati da quelli di Safari.
Se cancelli l'app dalla Home, cancelli anche i dati: prima fai un backup.

## Cosa c'è

- `index.html`, `style.css`, `app.js`: l'app. I colori provvisori sono in cima a `style.css`.
- `noi.js`: il tracciato dell'animazione "Noi stilizzati".
- `sw.js`: funzionamento offline (l'app e le zone di mappa già viste).
- `dati/mondo.json`: confini Natural Earth (pubblico dominio), creato con `strumenti/costruisci_mondo.py`.
- `vendor/`: Leaflet 1.9.4 (licenza BSD-2).
- Mappe: tessere standard di OpenStreetMap (gratuite, senza chiave, con attribuzione), rese in grigio dal CSS.

Nessun dato dei viaggi è dentro questa cartella.
