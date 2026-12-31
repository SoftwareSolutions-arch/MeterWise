# MeterWise local recovery

Recovered unchanged from the supplied HAR: index.html, style.css, engine.js, app.js, manifest.webmanifest, icon-192.png.
Reconstructed: sw.js, icon-512.png, icon-maskable.png. Added package.json and this guide. This is the deployed frontend, not a verified original development repository.

## Run on Windows

Extract the ZIP, open PowerShell in the MeterWise folder, then run `npm run dev` (Node.js required; npx downloads http-server on first use). Open http://localhost:5173.
Alternatively run `python -m http.server 5173` if Python is installed. Do not open index.html directly.

## Existing data

IndexedDB is origin-specific. Export a JSON backup from the existing hosted app and import it into the local app if you want to transfer readings. HAR does not contain your IndexedDB database. Keep the original site and backup until local validation is complete.

## Working with multiple meters

Choose a meter color and icon in Settings, then save. Each meter also displays its number and floor. Swipe left or right on a dashboard or history card to change the filter. Select **Details** for forecasts, reminders and cycle closing. The central **Add Reading** button uses the selected meter for a new draft. Check the meter name before saving.

History combines readings from all selected meters, newest first. Select **Calendar** for readings on one day or **Cycle comparison & intervals** for each meter’s previous total and recent usage. Use the cycle selector for closed periods. These retain totals and boundary readings only.

In Settings, open a meter to edit its color, icon, target or renewal schedule. Each editor saves independently. Turning off bill estimates keeps your tariff for later.

## Reports and reminders

Open History and select **Cycle summary & print** for an active or closed cycle. Choose **Print / Save as PDF** and select a destination in the browser. Active summaries run through the latest reading. Enable estimates in Settings to include charges at the current tariff, including for closed cycles.

Each meter’s **Details** section offers monthly renewal and weekly reading calendar downloads. Import the .ics file into your calendar. Weekly reminders begin in seven days. Monthly reminders use the last day of shorter months when necessary. The calendar controls notifications. Schedule changes in MeterWise do not update imported events.

The database upgrade moves existing photos into a separate IndexedDB store automatically. Full JSON backups still contain photos. Closing a cycle removes intermediate readings and their photos, so export a full backup first if you need them.

## Validation

Run `npm ci`, then `npm test`. Install Chromium with `npx playwright install chromium --only-shell` and run `npm run test:e2e`. Playwright starts a local server with disposable browser profiles. The offline suite enables the service worker, verifies the cache and disconnects the browser from the network. Actual installation requires a device check.
