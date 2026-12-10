# Hisab

Hisab is a workspace-backed WhatsApp order book. The React client handles chat-file parsing and review in the browser; confirmed order rows are stored by the FastAPI/PostgreSQL backend. A LangGraph supervisor routes read-only assistant questions through dedicated order, payment, import, and reporting specialists. An authenticated MCP service exposes read-only order tools.

Hisab can also link a WhatsApp Business account with a QR code and request available existing history while receiving new text chats live. Messages appear in a workspace inbox for review; orders are only saved after a user confirms them. WhatsApp controls how much history it shares with linked devices, so a complete lifetime archive cannot be guaranteed. This uses WhatsApp Web's unofficial linked-device protocol, so account restrictions may apply and Hisab does not send WhatsApp messages. See [WhatsApp Business setup](docs/backend-operations.md#whatsapp-business-qr-link).

## Run the application with Docker

1. Copy `.env.example` to `.env`.
2. Replace `POSTGRES_PASSWORD` and `JWT_SECRET` with unique values. Keep `.env` private.
3. Run `docker compose up --build`.

## Live Railway deployment

The production stack is deployed in the Railway project `Hisab-live` at:

https://frontend-production-e41dcdcb.up.railway.app

Railway hosts the frontend, FastAPI API, PostgreSQL, and WhatsApp linked-device service. The API also hosts the MCP server on its private port. The WhatsApp service uses a persistent Railway volume for session credentials.
4. Open [http://localhost:8080](http://localhost:8080), create an account, and create a workspace.

The API health endpoint is `/health`. The MCP Streamable HTTP endpoint is `/mcp`; MCP clients must send a Hisab bearer access token. The PostgreSQL port is not exposed outside the Compose network.

The chatbot requires `AI_API_KEY` and `AI_MODEL`. Set those in `.env` to your chosen OpenAI-compatible provider and restart the API service. Until configured, the chat endpoint returns a clear service-unavailable error; core order-book functionality remains available. Do not commit provider credentials.

## Local frontend development

Start the database and backend services with Docker, then run `npm install` and `npm run dev` from `frontend/`. Allow the Vite origin in `CORS_ORIGINS`, for example `http://localhost:8080,http://localhost:5173`, before starting the API.

For backend development from `backend/`, create a virtual environment, install `.[dev]`, configure `.env`, apply migrations with `alembic upgrade head`, then run:

```powershell
uvicorn app.main:app --reload
```

Run the MCP server separately with `python -m app.mcp_server`.

## Tests and builds

```powershell
Set-Location backend
python -m pytest
Set-Location ..\frontend
npm run build
```

## Data and deployment notes

- Exported/pasted chat text is parsed and reviewed in the browser. The backend receives only the rows the user confirms; it does not retain the raw export. QR-linked WhatsApp messages are held in the workspace inbox until imported or dismissed. Importing or dismissing clears message text, sender details, and chat labels; deduplication retains the external message ID.
- The assistant does not retain conversation history. Questions, recent in-memory conversation context, and only relevant saved order details are sent to the configured AI provider for an answer.
- Browser authentication uses an HttpOnly, SameSite=Strict cookie. The login/register response also returns a short-lived access token for MCP clients.
- Set `ENVIRONMENT=production` behind HTTPS to enable Secure authentication cookies. Use managed secret storage, a TLS-terminating reverse proxy, database backups, monitoring, and a tested restore procedure before production use.
- Account registration creates a private workspace. Workspace invitations, password recovery, email verification, and multi-workspace switching are not implemented.

