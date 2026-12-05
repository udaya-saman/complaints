# Customer Complaints Hub 2.11.1

The dashboard extracts complaints for 14 approved Pizza Hut Sri Lanka outlets from monthly Excel or CSV reports. It runs offline after the first successful load. Reports are stored in the current browser.

## Import a report

- Choose **Upload report**. The app detects the reporting month from filenames such as `April 2026.xlsx`, `Apr_2026.xlsx`, or `2026-04.xlsx`. If the filename is ambiguous, select the reporting month once.
- The Data library shows the extracted complaints and the pending and resolved counts. New months save automatically. Use **Replace saved report** to overwrite an existing month. An empty extraction leaves the saved report in place.
- Use Overview, Complaints, and Monthly trends to filter by reporting month, cluster, outlet, channel, or status and review individual records. Service channel and Complaint channel are visible directly in the filter panel. PDF reports use the current selection.

## Extraction rules

- A recognized Master Sheet, including a numbered copy such as **Master Sheet (2)**, is the source register. Summary sheets do not supply complaint rows. Outlet matching uses the approved names and explicit aliases. Megalle and Kegalle are distinct.
- Every eligible source row is retained, including repeated entries. The database and JSON backups preserve the original mapped values and worksheet location. Reports use normalized values for grouping and display.
- The six Tharanga outlets are grouped under Morris before June 2026 and under Tharanga from June onward. The workbook's Area Coach and closure status are retained separately from the reporting classifications.

## Development

Run `node build.mjs` to regenerate the release assets and `npm test` for the regression suite. Use `node build.mjs --stage site` to stage the GitHub Pages files and `npm run test:browser` after installing Playwright and Chromium. Set `APP_ASSET_DIR=site` to test only the staged release. Keep customer workbooks and backups out of Git.
