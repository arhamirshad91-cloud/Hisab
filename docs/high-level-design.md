# High-Level Design

## Status

The application has a React client, a FastAPI/PostgreSQL backend, a supervisor-routed read-only assistant, and an authenticated MCP tool service.

## Implemented architecture

```text
Browser client
  ├── Dashboard, import/review, search/filter, pagination, CSV download
  ├── Local WhatsApp text/file parser (raw chat does not leave browser)
  ├── Live WhatsApp inbox with review and older-message paging
  ├── HttpOnly-cookie authenticated API client
  └── Read-only assistant panel
          |
          +-- HTTPS --> FastAPI API
          |              ├── Account and workspace authorization
          |              ├── Order CRUD, summary, pagination, CSV
          |              └── Supervisor -> order/payment/import/report agents
          |                              └── Configured OpenAI-compatible provider
          |
          +-- HTTPS + bearer JWT --> MCP read-only tools
                                      ├── Order summary
                                      ├── Order search
                                      └── Unpaid orders

PostgreSQL <--------- API and MCP service
                         ^
                         | authenticated callbacks / history batches
                 Baileys WhatsApp service
```

The frontend is built with Vite. Alembic migrations manage PostgreSQL schema. Users register into a private workspace; every database query and MCP tool call is workspace-scoped.

## Major responsibilities

- **Browser UI:** present the order book, accept and review import candidates, and explain saved state.
- **Browser parser:** identify likely sender/message, item text, amount, and explicit payment indicators. It returns candidates; it never commits rows.
- **Order service:** validate order changes, write reviewed batches transactionally, and expose filtered/paginated lists and derived totals.
- **Supervisor and specialists:** route a chat question to order, payment, import, or reporting guidance. Agents only read authorized records.
- **MCP service:** expose the same workspace-scoped read capabilities to MCP clients. It has no write tools.
- **Persistence:** PostgreSQL stores accounts, workspace memberships, confirmed orders, and pending QR-linked message text with sender/chat context until review.

## Key data flow: chat import

1. The user selects a text file or pastes a chat. The client caps the file at 2 MB.
2. The browser parses locally; raw chat text is not sent to the backend.
3. The user reviews and edits candidates.
4. On confirmation, the browser sends normalized order fields to the workspace-scoped bulk endpoint.
5. The backend commits the batch in one transaction. Summary cards use exact database aggregates.

## Key data flow: assistant

1. The authenticated client submits a question and short in-memory conversation context.
2. The supervisor selects one specialist; the specialist retrieves only the relevant workspace data.
3. The configured AI provider generates a read-only answer. No tool can create or change orders.
4. Chat turns are not persisted. Relevant saved order fields may be sent to the configured provider; review its data-retention terms before deployment.

## Trust boundaries and privacy

- Imported content is untrusted. Validate numeric values and render user text as React text, not executable markup.
- The raw WhatsApp export stays in browser memory. Only user-confirmed, normalized order fields are stored server-side.
- QR-linked messages are synced into the workspace inbox for review; message text and sender/chat context are cleared when imported or dismissed. WhatsApp limits how much history it shares with linked devices.
- Browser authentication uses an HttpOnly, SameSite=Strict cookie. MCP callers use short-lived bearer tokens.
- Workspace authorization is checked on every order query and MCP tool call.
- Chat questions/history are not persisted. Provider requests contain the user's question, short recent conversation context, and only the relevant saved order context.

## Failure handling

- Unsupported/oversized/unreadable file: show an inline actionable error.
- No recognized candidates: keep the import dialog open and provide an example.
- Invalid editable values: prevent commit and identify requirements.
- API/network failure: show a connection status and actionable notification; do not claim a save succeeded.
- Missing AI configuration or provider error: surface an explicit assistant error; order-book functionality remains available.
- Invalid/expired session: return to sign-in; never fall back to another workspace.

## Deployment and operations

Docker Compose runs PostgreSQL, the API, MCP service, and an Nginx-served frontend. Production deployment still requires TLS, managed secrets, database backups and restore drills, monitoring that excludes prompts/order data, and account lifecycle features such as password recovery and email verification.
