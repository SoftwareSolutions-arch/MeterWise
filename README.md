# MeterWise local recovery

Recovered unchanged from the supplied HAR: index.html, style.css, engine.js, app.js, manifest.webmanifest, icon-192.png.
Reconstructed: sw.js, icon-512.png, icon-maskable.png. Added package.json and this guide. This is the deployed frontend, not a verified original development repository.

## Run on Windows

Extract the ZIP, open PowerShell in the MeterWise folder, then run `npm run dev` (Node.js required; npx downloads http-server on first use). Open http://localhost:5173.
Alternatively run `python -m http.server 5173` if Python is installed. Do not open index.html directly.

## Existing data

IndexedDB is origin-specific. Export a JSON backup from the existing hosted app and import it into the local app if you want to transfer readings. HAR does not contain your IndexedDB database. Keep the original site and backup until local validation is complete.

## Working with multiple meters

Choose a meter color and icon in Settings, then save. Meter cards show the floor. Open Details for the meter number. Swipe left or right on a dashboard or history card to change the filter. Select **Details** for forecasts, reminders and cycle closing. The central **Add Reading** button uses the selected meter for a new draft. Check the meter name before saving.

History groups each meter’s readings by local date, newest first. Expand a day to see individual measurements and manage each note or photo. An increase since a previous date can cover several days. A reset starts a new baseline and excludes the gap across the meter change.

Each measurement has a local date and an optional 24-hour time with second precision. Creation and edit timestamps are separate. A meter can have one reading per distinct local timestamp. Older date-only readings keep their IDs and sort before timed readings that day. Confirm that order when adding the first timed measurement. If the order is wrong, correct the earlier entry in History where editable. Unknown times remain blank in exports.

Use **Readings**, **Calendar** and **Analytics** to browse one cycle or all retained readings. Calendar squares mark boundaries. Analytics shows actual changes for short intervals. For longer intervals it can show a rate per 24 hours, using calendar days if a time is missing. Billing projections continue to count measured calendar days.

The Dashboard separates elapsed billing days from measured days. Remaining units refer to the last recorded readings. A forecast can exceed a target even early in a cycle. Update overdue readings before relying on forecasts. The reminder interval is configurable in Settings.

In Settings, open a meter to edit its color, icon, target or renewal schedule. Each editor saves independently. Turning off bill estimates keeps your tariff for later.

## Reports and reminders

Open History and select **Cycle summary & print** or the three dots on a compact meter summary. Choose **Print / Save as PDF** and select a destination in the browser. Active summaries run through the latest reading. New closed summaries use the tariff and estimation setting saved at closure. Scheduled transitions use the saved schedule tariff when available. Older manual summaries without a tariff snapshot use the current tariff when estimates are enabled.

Each meter’s **Details** section offers monthly renewal and weekly reading calendar downloads. Import the .ics file into your calendar. Weekly reminders begin in seven days. Monthly reminders use the last day of shorter months when necessary. The calendar controls notifications. Schedule changes in MeterWise do not update imported events.

## Closing cycles and keeping records

Choose **Details → Close cycle** and verify the closing date, measurement and reset flag. If there are several readings, the latest is selected by default. Choosing an earlier one leaves later readings in the new cycle. The shared reading closes one cycle and opens the next. A scheduled renewal uses the first reading on its start date or a labelled estimate. Historical numbers and targets are locked. Notes and photos remain editable. Older summary-only cycles cannot recover previously deleted details.

Photos remain in their own IndexedDB store. **Settings → Data & backup → Photo storage** defaults to keeping every photo. Manual review estimates storage and asks before deleting eligible closed-cycle photos. With an explicitly enabled time limit, closing any cycle removes eligible photos across meters after 3, 6 or 12 calendar months from the reading date. The active opening and later photos stay protected.

Export a **Complete backup** to a separate safe location before removing photos, resetting or restoring. Lightweight backups exclude all images. Both JSON options include historical measurements, notes and summaries. Version 3 imports also accept prior v1 and v2 files. Restoring replaces local data after validation and confirmation. Re-enable any timed cleanup policy in the restore preview if desired. CSV includes retained readings across all meters and lists shared readings once.

The backup reminder returns for unsaved changes or after 30 days. Dismiss hides it for this tab session. Verify downloaded files yourself. Browser storage can be cleared or evicted and device loss can remove the only local copy.

## Validation

Run `npm ci`, then `npm test`. Install Chromium with `npx playwright install chromium --only-shell` and run `npm run test:e2e`. Playwright starts a local server with disposable browser profiles. The offline suite enables the service worker, verifies the cache and disconnects the browser from the network. Actual installation requires a device check.
