# Low-Level Design

## Source map

- `frontend/src/App.jsx`: dashboard, browser-side parser/review flow, authenticated server-backed order state, and summary UI.
- `frontend/src/AuthGate.jsx`: sign-in and workspace registration.
- `frontend/src/ChatAssistant.jsx`: read-only assistant UI and short-lived browser conversation history.
- `frontend/src/api.js`: credentialed API and CSV requests.
- `frontend/src/styles.css`: responsive UI styles.
- `backend/app/main.py`: authentication, orders, summary, CSV, and chat endpoints.
- `backend/app/auth.py`: password hashing, short-lived JWT creation, and workspace membership checks.
- `backend/app/agents/`: OpenAI-compatible provider client, supervisor routing, and four specialists.
- `backend/app/mcp_server.py`: authenticated read-only MCP tools.
- `backend/app/models.py`: PostgreSQL/SQLAlchemy entities.
- `backend/migrations/`: Alembic migrations.

## Order model

The browser displays:

```js
{
  id: string,
  name: string,
  item: string,
  amount: number, // integer PKR
  paid: boolean,
  added: string
}
```

The API stores integer `amount_paisa` and converts to whole PKR for the client. A workspace scopes each order. The initial account registration creates one private workspace; invitations, roles beyond the initial owner, and workspace switching are not implemented.

## Import pipeline

The existing client-side `parseChat(text)` pipeline remains the same: recognize common WhatsApp timestamp/sender formats, join continuation lines, detect likely order text and integer rupee amounts, mark only explicit paid phrases, deduplicate candidates, then show editable rows. File input is limited to 2 MB. No raw chat is sent to the backend. The user explicitly confirms before the client sends the normalized candidates in one `/orders/bulk` request.

## API and state

- Browser authentication uses an HttpOnly, SameSite=Strict cookie. Short-lived bearer access tokens are also returned for MCP clients.
- `GET /orders` accepts `q`, `payment`, `limit` (maximum 500), and `offset`; the response includes `items` and filtered `total`.
- The dashboard loads one page of orders plus database-derived summary totals and a small unpaid preview. Search is debounced.
- Bulk creation is transactional. The browser refreshes authoritative server state only after successful writes.
- CSV export is produced server-side for the full workspace. Formula-like cells are prefixed to mitigate spreadsheet formula injection.
- Chat history is held in browser memory and bounded. Chat turns are not persisted.

## Supervisor and specialists

The supervisor routes to one of `orders`, `payments`, `imports`, or `reports` using the configured OpenAI-compatible chat-completions API. The specialist assembles scoped context from shared order query services and asks the configured provider for a concise answer. The agents have no write operations. Payment/report totals are database aggregates; unpaid row context is capped and explicitly labeled.

## MCP tools

The separate Streamable HTTP service exposes:

- `get_order_summary`
- `search_orders`
- `list_unpaid_orders`

Each tool reads the caller's Authorization header, validates the same JWT and workspace membership as the API, and applies the workspace predicate to queries. No order-write tools are registered.

## Data validation and errors

- New passwords require at least 12 characters; passwords are stored as Argon2 hashes.
- User-facing order names/items are trimmed and size-limited; amounts are non-negative whole PKR bounded to avoid integer overflow.
- Invalid/expired JWTs return 401. Cross-workspace order IDs are indistinguishable from missing IDs and return 404.
- Provider keys/model identifiers are environment configuration; missing AI configuration returns 503.
- Provider network/response failures return a generic 502 without logging prompt or order content.

## Local verification

From `backend/`: `python -m pytest`, `python -m alembic upgrade head --sql`.
From `frontend/`: `npm run build`.
The end-to-end Docker deployment uses `docker compose up --build` after configuring `.env`.
