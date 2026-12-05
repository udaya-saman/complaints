# Customer Complaints Hub 2.10.1

Offline-first complaint reporting for 14 approved outlets. Select a monthly PHSL workbook; the month and year are detected from its filename, extraction runs automatically, and new months are saved directly. Replacing an existing month requires confirmation. For a filename without a month/year, select the reporting period manually. Reports stay on the device.

## Extraction
- Use the recognized Master Sheet (including Master Sheet (2)) and its anchored columns, not summary sheets.
- Match approved outlets and explicit aliases only; Kegalle is not Megalle.
- Retain each PHSL source row, worksheet location, and all mapped original field values in the browser backup. Display values are normalized for reporting. Historical reporting ownership remains Morris through May 2026; the six Tharanga outlets transfer in June. Source coach and reporting coach are separate.
- The existing administrative closure rule remains in effect; the original closure status is retained separately.
- Empty imports never replace saved data.

Independent source extraction of the six supplied 2026 workbooks: April 27, May 18, June 27, July 31, August 30, September 15 (148 rows total). Older releases included eight Kegalle rows. Reimport original reports to correct old snapshots; they are not automatically modified.

Run `node build.mjs` to regenerate versioned scripts; run `npm test` for regression tests. Do not commit customer workbooks or browser backups.

Expected reporting classification: April 22 resolved / 5 pending; May 14 / 4; June 25 / 2; July 30 / 1; August 25 / 5; September 11 / 4. These use the existing administrative closure rule, not a correction of the workbook. To test the actual six files locally, run `node tests/phsl-workbook-regression.mjs /path/to/reports` and `node tests/phsl-fallback-regression.mjs /path/to/reports`.
