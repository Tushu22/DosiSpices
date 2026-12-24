# Dosi Spices inventory

## Start on this Windows computer

1. Double-click **Start-Inventory.cmd** in the project root. Keep its window open. The launcher opens the dashboard at http://127.0.0.1:4080/dashboard/ and includes the private first-run setup key in the link. If the browser does not open, use the full link printed in that window. Keep it private.
2. Choose a founder username and a password of at least 12 characters. Only the first account can be created through setup. Save your password in your password manager. This pilot has no self-service password reset.
3. Use **Set opening stock** to enter counted packets by size. Blank sizes remain zero. Use **Stock in** for subsequent receipts. Select a product row to set the low-stock threshold (initially 20 packets) and confirm the grams per ₹10 sachet. Unknown weights stay separate. Setting a weight applies to historical summaries too.
4. Under **Team**, create an account per person. Managers can see all activity, handle stock and close the day. Salespeople can sell and record retailer returns against warehouse or personal stock, and see their own activity. Disable an account after receiving any remaining assigned stock.
5. For route sales, use **Stock actions → Issue to employee** before dispatch. The employee chooses **My stock** on the sale. For a sale directly from the warehouse choose **Warehouse**. Enter the shop, actual packet counts and optionally the total received or billed for that sale. Use **Receive from employee** for unsold packets, and **Retailer return** for resellable goods returned by the shop. Sales value is gross and excludes missing amounts. This is not a payments ledger.
6. Review **Activity** and **Day close**. Compare expected quantities with a physical count. Use a reasoned correction for discrepancies in warehouse stock. Corrections adjust balances and remain visible in activity. They do not rewrite the original sales figures. Download the daily CSV. Closing is irreversible and blocks all further stock movements for that Indian calendar day. Stock carries over even if nobody clicks close.
7. Stop with Ctrl+C in the launcher. Restart with the same file. To stop the separate local database if it remains running, use `node inventory/start.mjs --stop` from the root after closing the app.

The local website at http://127.0.0.1:4080/ also includes **Staff sign in** in the footer. Launching a static HTML file or uploading dist alone cannot run this service.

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

- Run `node build.mjs` then `node inventory/start.mjs --test` with the app stopped. Tests use a separate randomly named database and remove only that test database.
- The working dashboard uses ES modules, responsive HTML and CSS. The JSON API is under /api. The UI checks the server revision every five seconds while visible. New entries need a connection. Each movement includes a unique request ID and all quantities commit together.
- This pilot is loopback-only. It uses a local development server. It does not provide phone access from other devices. For shared use, deploy a supported application server behind HTTPS with a restricted database role, secure cookies, origin validation for the chosen domain, individual password provisioning and resets, monitored backups and real-device testing. Keep PostgreSQL off the public network. The public Netlify build is unchanged.
- Future mobile clients can use the same inventory API and database rules. A web wrapper could reuse these screens. Fully native views would require a mobile interface and authentication integration.
