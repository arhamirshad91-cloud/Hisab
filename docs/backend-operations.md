# Backend operations

## Components

- `backend/app/main.py`: FastAPI authentication, workspace-scoped order CRUD, summary, CSV export, and chatbot API.
- `backend/app/agents/`: provider client, LangGraph supervisor workflow, and specialist nodes for orders, payments, imports, and reports.
- `backend/app/mcp_server.py`: separate authenticated Streamable HTTP MCP server exposing read-only tools.
- `whatsapp-service/`: Node linked-device service that renders the QR code, stores the WhatsApp session, synchronizes chats, and sends normalized messages to the API.
- `backend/migrations/`: Alembic schema history. The API container runs migrations before startup.
- `docker-compose.yml`: PostgreSQL, API, MCP, and Nginx-served production frontend.

## Configuration

Copy the root `.env.example` to `.env` and set unique `POSTGRES_PASSWORD` and `JWT_SECRET` values. The model endpoint is configurable with `AI_BASE_URL`, `AI_API_KEY`, and `AI_MODEL`; credentials are read from the environment, not source. `ENVIRONMENT=production` enables Secure cookies and requires HTTPS.

`CORS_ORIGINS` is a comma-separated exact-origin allowlist. Include the Vite development origin only when using the development server. Do not use wildcard CORS for authenticated deployments.

## API

All application endpoints use `/api/v1`:

| Method | Route | Description |
|---|---|---|
| POST | `/auth/register` | Create an account and private workspace. |
| POST | `/auth/login` | Sign in and issue a short-lived session. |
| POST | `/auth/logout` | Clear the browser session cookie. |
| GET | `/auth/me` | Return the authenticated user's workspace. |
| GET | `/orders` | Search/filter and paginate workspace orders. |
| POST | `/orders` | Add one order. |
| POST | `/orders/bulk` | Add up to 500 reviewed rows transactionally. |
| PATCH | `/orders/{id}` | Edit order details or payment status. |
| DELETE | `/orders/{id}` | Delete an order from the active workspace. |
| GET | `/summary` | Return exact aggregate order/payment totals. |
| GET | `/orders.csv` | Export workspace orders as CSV. |
| POST | `/chat` | Route a read-only question to a specialist. |
| GET/POST/DELETE | `/whatsapp/connection` | Read, start, or remove a workspace's QR-linked WhatsApp connection. |
| POST | `/whatsapp/connection/resync` | Restart the linked-device session and request available full history; requires scanning a new QR code. |
| GET | `/whatsapp/messages` | List new incoming text messages for review. |
| DELETE | `/whatsapp/messages/{id}` | Dismiss a message and clear its content. |
| POST | `/whatsapp/messages/import` | Save reviewed orders and mark their source messages imported in one transaction. |
| POST | `/whatsapp/qr/webhook` | Receive normalized messages and connection status from the private WhatsApp session service. |

Use the browser's HttpOnly cookie for the frontend. MCP clients use the `access_token` returned by login/register as an `Authorization: Bearer ...` header.

## Chatbot and MCP

The LangGraph supervisor node chooses one domain specialist; specialist nodes receive only the authorized workspace data needed for that question. Chat turns are kept in the browser for the current page and are not written to the database. Relevant saved order fields are sent to the configured model provider when a chat question is submitted. Raw imported WhatsApp text is not sent by the import flow.

The MCP service is available at `/mcp` through the frontend reverse proxy. Its read-only tools are:

- `get_order_summary`
- `search_orders`
- `list_unpaid_orders`

Each tool validates the caller's bearer token and scopes queries to the membership in that token. Do not expose the MCP service without TLS and an authentication-aware reverse proxy in production.

## WhatsApp Business QR link

The QR integration uses a dedicated Node session service with the Baileys WhatsApp Web linked-device library. It requests full available chat history and listens for new text messages and captions. WhatsApp controls what history it shares with a linked device, so a complete lifetime archive cannot be guaranteed. It does not send replies.

This is not Meta's official WhatsApp Business Cloud API. It uses the unofficial WhatsApp Web linked-device protocol. WhatsApp may restrict, disconnect, or block automated sessions; use a dedicated WhatsApp Business number and keep the phone online during synchronization.

1. In Hisab, open **WhatsApp** and choose **Start QR connection**. Baileys requests full available history; existing connections can use **Request full history again** to relink and request it again.
2. Open **WhatsApp Business** on the phone, go to **Linked devices → Link a device**, and scan the displayed QR code.
3. Keep the phone online while Hisab performs the initial chat synchronization. Connection state and inbox messages refresh automatically; older inbox messages can be paged in for review.
4. Review existing and new text messages in the Hisab inbox. Confirm the parsed order details before saving them.

The session service persists WhatsApp's local authentication under the `whatsapp_sessions` Docker volume. The API and session service authenticate callbacks with `WHATSAPP_SERVICE_TOKEN`; keep this secret private and rotate it through managed secret storage.

Hisab retains synced text, sender names, and chat labels in the inbox until messages are imported or dismissed. Both actions clear message text and sender/chat details while retaining the external ID for deduplication. The resync action relinks the session while preserving the existing inbox. Disconnecting removes the session, its local authentication, and pending inbox messages.

The `0004_qr_whatsapp_sessions` migration replaces the earlier Make.com token table. Existing Make connections are removed; pending inbox messages remain in place.

## Production checklist

### Railway deployment

The live Railway project is `Hisab-live`. The public frontend URL is:

https://frontend-production-e41dcdcb.up.railway.app

The project contains four services:

- `Postgres`: managed PostgreSQL with a persistent database volume.
- `api`: FastAPI, Alembic migrations, LangGraph agents, and the MCP server.
- `frontend`: Nginx-served React build with private proxy routes to `api`.
- `whatsapp`: Baileys linked-device session service with a persistent `/app/sessions` volume.

The API service uses these production variables:

- `DATABASE_URL=${{Postgres.DATABASE_URL}}`
- `JWT_SECRET`: unique high-entropy secret.
- `ENVIRONMENT=production`
- `CORS_ORIGINS=https://frontend-production-e41dcdcb.up.railway.app`
- `WHATSAPP_SERVICE_URL=http://whatsapp.railway.internal:3000`
- `WHATSAPP_SERVICE_TOKEN`: unique high-entropy secret shared with the WhatsApp service.

The WhatsApp service uses:

- `HISAB_API_URL=http://api.railway.internal:8000`
- `HISAB_SERVICE_TOKEN`: the same value as `WHATSAPP_SERVICE_TOKEN`.
- `SESSION_DIRECTORY=/app/sessions`
- `PORT=3000`

The frontend service uses:

- `API_UPSTREAM=api.railway.internal:8000`
- `MCP_UPSTREAM=api.railway.internal:8001`

The Railway free plan allows four resources, so MCP is co-hosted in the API container instead of using a fifth service. The API entrypoint starts Alembic, FastAPI, and MCP together.

To attach a custom domain later, add it to the `frontend` service, create the CNAME/verification records Railway provides, and add the final HTTPS origin to `CORS_ORIGINS`.

- Replace all example credentials with high-entropy secrets in managed secret storage.
- Set `ENVIRONMENT=production`, terminate HTTPS, and restrict CORS to deployed origins.
- Configure and verify PostgreSQL backups and restore drills.
- Configure the AI provider/model and review its privacy/retention terms before sending order data.
- Add email verification, password recovery, invitation/role management, and operational rate limiting before opening registration broadly.
- Add monitoring and alerting that excludes chat prompts and order content.

