# Hisab | High-Level Design

## Purpose

Hisab is a workspace-based order book for coordinating shared shopping through WhatsApp. It turns reviewed order details into a persistent list, highlights unpaid amounts, and provides optional read-only assistant and MCP access.

## System architecture

![Hisab system architecture](system-architecture.svg)

The React application is served by Nginx. Nginx proxies `/api/*` and `/health` to FastAPI and `/mcp` to the MCP HTTP endpoint hosted by the API container. PostgreSQL is the source of truth for accounts, workspace membership, orders, and the WhatsApp review inbox. A separate Node.js service manages the linked-device session and forwards normalized WhatsApp text to the API.

The API and browser share an origin in the hosted deployment. Browser sessions use an HttpOnly, SameSite=Strict cookie; MCP clients authenticate with a short-lived bearer token. Every order and inbox operation is scoped to the authenticated workspace.

## Components and responsibilities

| Component | Responsibility |
| --- | --- |
| React browser client | Authentication, order dashboard, local import/review, WhatsApp inbox, and assistant UI. |
| FastAPI API | Authentication, workspace authorization, order operations, aggregates, CSV export, chat orchestration, and WhatsApp webhooks. |
| PostgreSQL | Persistent accounts, memberships, orders, linked-device integration state, and reviewable WhatsApp messages. |
| WhatsApp session service | Baileys linked-device connection, QR generation, session credentials, history synchronization, and incoming text forwarding. |
| MCP endpoint | Bearer-authenticated, read-only order summary, search, and unpaid-order tools. |
| AI provider | Optional OpenAI-compatible chat-completions endpoint used for assistant routing and responses. |

## Principal data flows

### Exported chat import

The browser reads pasted text or a WhatsApp `.txt` file, parses it locally, and presents editable candidates. The server receives only the fields the user confirms. The confirmed batch is validated and committed transactionally.

### Linked WhatsApp inbox

The user starts a QR session from the inbox. The WhatsApp service stores linked-device credentials on its persistent volume and forwards available history and new text messages to the API. Messages remain in the authenticated workspace inbox until imported or dismissed. Importing or dismissing clears message text and identifying context while keeping the external message ID for deduplication.

### Assistant

The assistant receives a question and bounded recent browser context. A LangGraph supervisor selects an order, payment, import, or reporting specialist. The specialist retrieves only relevant records from the user's workspace; the provider receives the question and relevant saved-order context. The assistant has no write tools, and conversation history is not persisted.

## Security and privacy boundaries

- Workspace membership is checked on every authenticated data operation.
- Passwords are hashed with Argon2. Browser authentication uses a short-lived JWT in an HttpOnly cookie; MCP uses a bearer JWT.
- Raw exported chat files stay in browser memory. Only user-confirmed normalized order fields are stored.
- QR-linked messages are temporarily stored in the inbox for review. The integration uses an unofficial WhatsApp Web linked-device protocol and may be restricted by WhatsApp.
- Provider credentials and service-to-service tokens are deployment secrets, not source configuration.
- Logs and metrics should not include chat bodies, prompts, tokens, or order details.

## Runtime and deployment

The local Docker Compose stack contains PostgreSQL, FastAPI, the WhatsApp service, and the Nginx frontend; MCP runs alongside the API in the same container. The Railway deployment uses four services: PostgreSQL, API, frontend, and WhatsApp. Railway persistent volumes hold PostgreSQL data and WhatsApp session credentials.

Production operation requires HTTPS, managed secrets, database backup and restore procedures, and monitoring. WhatsApp session storage must be sized for Baileys credentials and synchronization activity.

## Known product boundaries

Workspace invitations and switching, password recovery, email verification, partial payments, inventory, message sending, media processing, and guaranteed full-history synchronization are not implemented. The assistant requires a configured provider and model; order-book functions remain available without them.
