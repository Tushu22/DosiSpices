# Dosi Spices inventory

## Start on this Windows computer

1. Double-click **Start-Inventory.cmd** in the project root. Keep its window open. The launcher opens the dashboard at http://127.0.0.1:4080/dashboard/ and includes the private first-run setup key in the link. If the browser does not open, use the full link printed in that window. Keep it private.
2. Choose a founder username and a password of at least 12 characters. Only the first account can be created through setup. Save your password in your password manager. This pilot has no self-service password reset.
3. In Inventory, edit today's totals directly. Opening carries over from the previous day and can be corrected. Added means stock received. Enter total Sold and Returns for the day, and use a signed adjustment for damage or counting errors. Current = Opening + Added − Sold + Returns + Adjustment.
4. Enter the selling price per pack in rupees. Revenue = Sold × Price. Returns increase stock without reducing revenue. One price applies per pack for the whole day and carries forward until changed. Unpriced historic sales cannot be assigned a reliable pack price automatically.
5. Switch tabs or dates freely. Unsaved edits stay in this browser page until you save, discard, sign out or leave the page. The Inventory dot marks pending edits. Return to the same date to review them. The grid summary previews all packs even when filtering. Other tabs use saved totals. If a saved value changed, review the conflict before overwriting it. The founder can close the day after resolving local edits.
6. Under Team, the founder can add, disable or permanently remove an employee. Both legacy manager and sales accounts now have Employee access. Receive any remaining assigned stock first. Deletion removes credentials, sessions and profile information from the active database and keeps a numbered reference for records. It does not scrub transaction notes or backups.
7. Stop with Ctrl+C in the launcher. Restart with the same file. To stop the separate local database if it remains running, use `node inventory/start.mjs --stop` from the root after closing the app.

The local website at http://127.0.0.1:4080/ also includes **Staff sign in** in the footer. Launching a static HTML file or uploading dist alone cannot run this service.

## Correcting a closed day

The founder can select a closed date in Inventory or Day close, choose **Correct closed day**, enter a reason and save a grid correction or one client entry. The day remains locked for employees. Each save exits correction mode. Activity retains the reason and signed changes. Stock differences carry forward, while price corrections for prior dates affect that date only. Existing databases need the two ALTER TABLE statements for sheet_edits in schema.sql.

## Client entries and analysis

The grid sets totals. **+ Add entry** adds new sales or returns to today's counts. If you have already counted packs in the grid, use **Link existing sale** or **Link existing return** instead. Linking changes attribution only. To fix an overstatement, use **Reduce sale** or **Reduce return** for that client and enter the excess quantity. Corrections affect today's stock and leave a history. Closed days stay locked.

Clients groups shop names ignoring case and repeated spaces. Reuse the suggested shop name and distinguish branches with a locality. Older sale and return notes are treated as shop names. The client list covers all records through the selected day. Unlinked quantities appear separately.

Analysis defaults to twelve calendar months through the selected end date. Choose a preset or a custom start up to 365 days earlier. Filter by product, pack, retailer, price availability and end-date stock. Positive stock is In stock and zero is Out of stock. Use Reset filters to restore defaults. The CSV includes the full filtered period.

The comparison covers the same number of days immediately before the chosen period. Bars align by elapsed days, including partial months. Select a bar to narrow the mix ranking. The other cards use the full period. Revenue uses daily pack prices and excludes unpriced sales, which are flagged separately. Historical bill amounts remain in Activity. The volume effect uses the prior average price. Changes in selling price and pack mix account for the rest.

Repeat buyers purchased on multiple dates. Missing calendar days count as zero sales. For a new business, select a window with reliable records before using weekday averages or cover estimates. Stock cover uses total end-date stock divided by average daily packs sold. The suggested additional quantity rounds the target period's demand up to whole packs and subtracts stock. It excludes future receipts and assumes steady demand. Filtering by retailer or price disables cover estimates.

## Upgrading an existing hosted database

Before deploying this version, apply the sheet_edits and client_lines tables, index and privilege block from inventory/schema.sql as the database owner. Existing movements remain intact. The ledger view covers original movements only. The application combines it with sheet_edits for daily totals. Check the hosted app role can read and insert sheet_edits and client_lines and update staff as defined by the grant block. Deploy only the inventory branch. Verify today's balances against the previous release before accepting edits.

## Local data

The launcher uses Node 22+, PostgreSQL 19 and the Python interpreter, Flask and psycopg already installed with pgAdmin 4. It does not require the pgAdmin window. To use an independent Python environment with Flask 3 and psycopg 3, set INVENTORY_PYTHON to python.exe. PG_BIN can point at another PostgreSQL 19 bin directory.

While the app is running, pgAdmin can register the isolated instance with host 127.0.0.1, port 55432, database dosi_inventory and user dosi_master. The generated database password is stored locally in the project under .inventory-data/db-password. Keep this directory private. It includes the entire PostgreSQL cluster and secrets. Do not commit, publish or serve the project root. Do not edit balances or ledger rows directly in pgAdmin. Before using real data, configure protected backups with pg_dump and verify restoration into a separate database. CSV exports do not back up the complete ledger.

## Development and rollout

### Hosted pilot (separate from the Windows launcher)

Use a Linux Python web service with Node 22+ available at build time. From the repository root build with
`node build.mjs && python -m pip install -r inventory/requirements.txt`.
Start with `gunicorn --bind 0.0.0.0:$PORT --workers 1 --threads 4 inventory.hosted:app`.
Use /healthz for process health. This endpoint does not test database connectivity.

Set DOSI_PUBLIC_ORIGIN to the exact HTTPS origin without a path. Set DOSI_DATABASE_URL in the host's secret settings to the direct Neon URL for the migrated database with sslmode=verify-full. Use a dedicated application role with only the required table and sequence access. Keep SETUP_KEY private and randomly generated (at least 32 characters). Never put these values in the static site or Git.

The hosted entry point skips local database initialization. Apply the schema and catalogue separately. If transferring existing accounts, finish the transfer before anyone creates a new founder. Verify pack IDs, opening counts, staff and movement totals before switching users. Never import local sessions. Keep the local copy for rollback and avoid recording sales in both systems.

- Run `node tests/inventory-analysis.mjs` for the dashboard calculations. Run `node build.mjs` then `node inventory/start.mjs --test` with the app stopped. Tests use a separate randomly named database and remove only that test database.
- The working dashboard uses ES modules, responsive HTML and CSS. The JSON API is under /api. The UI checks the server revision every five seconds while visible. New entries need a connection. Each movement includes a unique request ID and all quantities commit together.
- This pilot is loopback-only. It uses a local development server. It does not provide phone access from other devices. For shared use, deploy a supported application server behind HTTPS with a restricted database role, secure cookies, origin validation for the chosen domain, individual password provisioning and resets, monitored backups and real-device testing. Keep PostgreSQL off the public network. The public Netlify build is unchanged.
- Future mobile clients can use the same inventory API and database rules. A web wrapper could reuse these screens. Fully native views would require a mobile interface and authentication integration.
