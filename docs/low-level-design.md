# Hisab | Low-Level Design

## Scope

This document describes the current implementation. Schema proposals and unimplemented product ideas are marked separately in the relevant documents.

## Repository map

| Path | Responsibility |
| --- | --- |
| `frontend/src/App.jsx` | Dashboard, local chat parser, order table, summary, and import review. |
| `frontend/src/AuthGate.jsx` | Registration and sign-in screens. |
| `frontend/src/WhatsAppInbox.jsx` | QR connection, inbox review, message paging, dismissal, and import. |
| `frontend/src/ChatAssistant.jsx` | Read-only assistant panel and bounded browser-side conversation context. |
| `frontend/src/api.js` | Same-origin credentialed API and CSV requests. |
| `backend/app/main.py` | FastAPI auth, order, summary, export, and chat routes. |
| `backend/app/auth.py` | Password hashing, JWT creation/decoding, and workspace membership validation. |
| `backend/app/whatsapp.py` | Session-service requests, webhook authentication, inbox, and message import operations. |
| `backend/app/services/orders.py` | Workspace-scoped order queries and summary aggregates. |
| `backend/app/agents/` | Provider client, LangGraph supervisor, and specialist prompts/data access. |
| `backend/app/mcp_server.py` | Authenticated read-only MCP tools, hosted alongside the API. |
| `backend/app/models.py` | SQLAlchemy persistence models. |
| `backend/migrations/versions/` | Alembic schema history. |
| `whatsapp-service/server.js` | Baileys session lifecycle, QR generation, message normalization, and API callbacks. |
| `docker-compose.yml` | Local PostgreSQL, API/MCP, WhatsApp, and frontend services. |

## Order and import flow

![Hisab import and review flow](order-and-message-flow.svg)

### Exported chat parser

`parseChat(text)` runs in `frontend/src/App.jsx`. It recognizes common timestamped WhatsApp text exports and simple `sender: message` lines, joins continuation lines, and uses conservative keyword and amount patterns. Candidates are deduplicated by normalized sender and item. The parser is heuristic; the review screen is the correctness boundary. File input is capped at 2 MB.

### Confirmed order persistence

The client submits confirmed candidates to `POST /api/v1/orders/bulk`. Pydantic validates between 1 and 500 orders. The API assigns the authenticated workspace ID, stores the amount in integer paisa, and commits the batch in one database transaction. The response is authoritative; the UI refreshes server state after a successful write.

### Linked-device message lifecycle

The browser calls the authenticated connection endpoints. The API makes a private, bearer-authenticated request to the WhatsApp service. Baileys stores credentials under a workspace-specific directory within `/app/sessions`. Incoming text is normalized and delivered to `POST /api/v1/whatsapp/qr/webhook` using the shared service token. The API deduplicates messages by the unique external message ID and scopes them to the webhook workspace.

The inbox returns pending messages in pages. Importing reviewed messages creates orders and marks their source messages imported transactionally; message body and sender/chat fields are cleared. Dismissal also clears content and context. Disconnecting removes the linked session, integration, and pending inbox records.

## API behavior

Routes are rooted at `/api/v1`; the health endpoint is `/health`.

| Area | Operations |
| --- | --- |
| Authentication | Register, login, logout, current user/workspace. |
| Orders | Create one, create a batch, search/filter/page, update, delete, CSV export. |
| Summary | Workspace-wide order count and collected/outstanding totals. |
| WhatsApp | Read/start/resync/delete connection; page/import/dismiss inbox messages; receive private callbacks. |
| Assistant | Route a read-only question to one domain specialist. |
| MCP | Read-only summary, order search, and unpaid order list using bearer JWTs. |

Amounts are whole PKR values in the API and integer paisa in PostgreSQL. CSV export covers the workspace and prefixes formula-like text cells to reduce spreadsheet formula execution risk.

## Authentication and authorization

Passwords use `pwdlib`'s recommended Argon2 scheme. JWTs include user and workspace identifiers and an expiration. Browser auth is stored in an HttpOnly, SameSite=Strict cookie (Secure in production); registration/login also return the access token for MCP clients. Every data request validates both the user and workspace membership. New registrations create one private workspace with an owner membership.

## Assistant orchestration

The LangGraph supervisor chooses `orders`, `payments`, `imports`, or `reports`. When no provider is configured, a small keyword router selects a specialist; the specialist still requires the provider to generate a natural-language answer. Specialist data is fetched using the authenticated workspace scope. Conversation turns are not persisted and the graph has no order mutation tools.

## Persistence model

The implemented tables are `users`, `workspaces`, `workspace_members`, `orders`, `whatsapp_integrations`, and `whatsapp_messages`. See [Backend Schema](backend-schema.md) for fields and relationships. The current payment model is a paid/unpaid boolean; partial payments and payment-event history are not implemented.

## Errors and operational behavior

- Invalid input returns validation errors before writes.
- Missing/expired auth returns 401; cross-workspace order records are not exposed.
- WhatsApp service connection errors return 503; service rejection or invalid payload returns 502.
- Missing assistant provider configuration returns an explicit service-unavailable response; the order book remains usable.
- Database migrations run from the API container entrypoint before the API starts.
- The WhatsApp `/health` endpoint checks process availability, not WhatsApp connectivity or writable volume capacity.

## Future work

Idempotency for browser batch submissions, richer parser localization, pagination/retention policies for the inbox, health checks for session-volume capacity, password recovery, invitation workflows, and partial-payment events require separate product and migration work.
