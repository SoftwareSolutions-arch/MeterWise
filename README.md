# MeterWise local recovery

Recovered unchanged from the supplied HAR: index.html, style.css, engine.js, app.js, manifest.webmanifest, icon-192.png.
Reconstructed: sw.js, icon-512.png, icon-maskable.png. Added package.json and this guide. This is the deployed frontend, not a verified original development repository.

## Run on Windows

Extract the ZIP, open PowerShell in the MeterWise folder, then run `npm run dev` (Node.js required; npx downloads http-server on first use). Open http://localhost:5173.
Alternatively run `python -m http.server 5173` if Python is installed. Do not open index.html directly.

## Existing data

IndexedDB is origin-specific. Export a JSON backup from the existing hosted app and import it into the local app if you want to transfer readings. HAR does not contain your IndexedDB database. Keep the original site and backup until local validation is complete.

## Validation

JavaScript syntax checked separately. Browser functionality and offline installation have not been end-to-end tested. Test setup, readings, reports, backup and offline reload before relying on this copy.
