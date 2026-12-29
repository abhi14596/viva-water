# VIVA Water

A phone web app for recording daily water can deliveries. It has no server and no
dependencies. Records stay in the phone's browser (`localStorage`).

- `js/water.js`: delivery rules (cans with each customer, totals, checks). No screen code.
- `js/message.js`, `backup.js`, `report.js`, `xlsx.js`: WhatsApp text, backup file, Excel export.
- `js/app.js`, `dom.js`, `store.js`: screens and saving.
- `sw.js`: opens the app offline. **Change `VERSION` in it whenever any app file changes.**

## Run and test

    node --test
    python -m http.server 8124 --bind 127.0.0.1

## Put it on a phone

Host `index.html`, `styles.css`, `manifest.webmanifest`, `sw.js`, `js/` and `icons/`
on any static HTTPS host, open the address on the phone, then choose
"Add to Home screen". Keep the same address afterwards: records belong to that
address, so moving to a new one needs a backup and restore.
