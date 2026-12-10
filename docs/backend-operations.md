# Backend Operations

## Service map

| Service | Runtime responsibilities |
| --- | --- |
| `frontend` | Vite-built React assets served by Nginx; proxies API, health, and MCP requests. |
| `api` | FastAPI, Alembic migrations, workspace APIs, assistant, WhatsApp webhooks, and MCP on port 8001. |
| `Postgres` / `db` | Persistent relational application data. |
| `whatsapp` | Node.js/Baileys linked-device sessions, QR generation, synchronization, and callbacks. |

In Docker Compose, the API, MCP, and WhatsApp services are private to the Compose network. On Railway, the API hosts MCP in the same container to keep the deployment to four services.

## Configuration

### Local Docker Compose

Copy the root `.env.example` to `.env`. Set unique `POSTGRES_PASSWORD`, `JWT_SECRET`, and `WHATSAPP_SERVICE_TOKEN` values. Set `AI_BASE_URL`, `AI_API_KEY`, and `AI_MODEL` only when enabling the assistant. Keep `.env` out of version control.

### Railway production

The production project is `Hisab-live`; the frontend is served at <https://frontend-production-e41dcdcb.up.railway.app>.

Configure service variables in Railway's managed variable UI. Never commit production values.

**API service**

- `DATABASE_URL=${{Postgres.DATABASE_URL}}`
- `JWT_SECRET`: unique high-entropy secret.
- `ENVIRONMENT=production`
- `CORS_ORIGINS=https://frontend-production-e41dcdcb.up.railway.app`
- `WHATSAPP_SERVICE_URL=http://whatsapp.railway.internal:3000`
- `WHATSAPP_SERVICE_TOKEN`: high-entropy shared secret.
- `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`: optional provider settings.

**WhatsApp service**

- `HISAB_API_URL=http://api.railway.internal:8000`
- `HISAB_SERVICE_TOKEN`: same value as API `WHATSAPP_SERVICE_TOKEN`.
- `SESSION_DIRECTORY=/app/sessions`
- `PORT=3000`

**Frontend service**

- `API_UPSTREAM=api.railway.internal:8000`
- `MCP_UPSTREAM=api.railway.internal:8001`
- `UPSTREAM_SCHEME=http`

The WhatsApp service must have a persistent volume mounted at `/app/sessions`. The PostgreSQL service also requires persistent storage and an independently configured backup policy.

## HTTP API reference

All application routes are under `/api/v1`; `/health` is the unauthenticated process health endpoint.

| Method | Route | Description |
| --- | --- | --- |
| POST | `/auth/register` | Create an account, private workspace, and owner membership. |
| POST | `/auth/login` | Authenticate and issue a short-lived session. |
| POST | `/auth/logout` | Clear the browser session cookie. |
| GET | `/auth/me` | Return the authenticated account and workspace. |
| GET | `/orders` | Search, filter, and paginate workspace orders. |
| POST | `/orders` | Create one order. |
| POST | `/orders/bulk` | Create 1–500 reviewed orders transactionally. |
| PATCH | `/orders/{id}` | Update order fields or paid state. |
| DELETE | `/orders/{id}` | Delete an order in the active workspace. |
| GET | `/summary` | Return workspace-wide counts and payment totals. |
| GET | `/orders.csv` | Export workspace orders as CSV. |
| POST | `/chat` | Ask the read-only specialist assistant. |
| GET/POST/DELETE | `/whatsapp/connection` | Read, start, or remove the linked-device connection. |
| POST | `/whatsapp/connection/resync` | Remove the saved device session and request a fresh QR/history sync. |
| GET | `/whatsapp/messages` | Page inbox messages awaiting review. |
| DELETE | `/whatsapp/messages/{id}` | Dismiss and clear a message. |
| POST | `/whatsapp/messages/import` | Create reviewed orders and clear source message content transactionally. |
| POST | `/whatsapp/qr/webhook` | Accept authenticated session status and normalized message callbacks. |

MCP is exposed at `/mcp` through the frontend proxy. The tools `get_order_summary`, `search_orders`, and `list_unpaid_orders` require a bearer access token and are read-only.

## WhatsApp connection operations

1. In Hisab, open the WhatsApp inbox and start a QR connection.
2. On WhatsApp Business, open **Linked devices → Link a device** and scan the QR code.
3. Keep the phone online during synchronization. Only history shared by WhatsApp is available; complete lifetime history is not guaranteed.
4. Review incoming text in Hisab and confirm order details before importing.

This integration uses the unofficial WhatsApp Web linked-device protocol through Baileys. WhatsApp may restrict or disconnect automated sessions. Hisab does not send WhatsApp messages.

The `whatsapp` service health endpoint confirms only that Node is responding. It does not verify WhatsApp pairing, webhook delivery, or volume capacity. Check Railway service logs when a QR request hangs or a scan does not connect. The Baileys session volume stores authentication and synchronization data; monitor its used capacity and leave headroom for history sync. A full volume causes `ENOSPC` write failures and can prevent the linked session from saving credentials. Expand the Railway volume before retrying; avoid deleting the volume unless intentionally unlinking the device and accepting a fresh QR pairing.

## Data lifecycle

- Exported `.txt` chat files are parsed only in the browser and are not uploaded.
- User-confirmed normalized orders are persisted in PostgreSQL.
- QR-linked message text, sender identity, and chat labels are held in the workspace inbox until imported or dismissed.
- Import and dismissal clear message content and identifying fields while retaining the unique external message ID for deduplication.
- Disconnecting deletes the linked-device credentials and pending inbox messages for that workspace.
- Assistant prompts and recent context are transient. Relevant saved order details may be sent to the configured AI provider and are not written as chat history.

## Deployment and recovery checklist

Before a production rollout:

- Confirm API and WhatsApp service variables reference the correct Railway private hostnames.
- Confirm `WHATSAPP_SERVICE_TOKEN` and `HISAB_SERVICE_TOKEN` match without exposing either value in logs.
- Confirm the WhatsApp volume is mounted at `/app/sessions`, is writable, and has capacity headroom.
- Confirm database migrations completed and the API `/health` endpoint responds.
- Confirm Nginx upstream variables target the Railway private hostnames.
- Configure database backups and practice restoring them.
- Keep HTTPS enabled, use managed secrets, and restrict CORS to the deployed origin.

For a WhatsApp-only failure, first inspect the WhatsApp service logs and volume capacity. For an API failure, inspect API startup/migration logs and database connectivity. A healthy public `/health` response does not prove that authenticated operations or the linked-device session are healthy.

## Local commands

Start the complete stack from the repository root:

```powershell
docker compose up --build
```

Run backend development from `backend/` after installing `.[dev]` and configuring the database:

```powershell
alembic upgrade head
uvicorn app.main:app --reload
```

Run the MCP process separately only when not using the combined API entrypoint:

```powershell
python -m app.mcp_server
```
