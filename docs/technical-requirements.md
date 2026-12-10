# Technical Requirements Document

## 1. Purpose

Hisab is a workspace-backed order book for people coordinating shared shopping runs in WhatsApp groups. It extracts editable order candidates locally, stores confirmed orders in an authenticated backend, and makes outstanding payments easy to identify.

## 2. Scope

### Included

- Responsive React dashboard, registration/sign-in, private workspaces, summaries, searchable/filterable/paginated orders, payment updates, and CSV export.
- WhatsApp `.txt` import up to 2 MB or pasted text. Parsing and review remain in the browser; raw chat text is not uploaded.
- Optional QR-linked WhatsApp sync for available text history and new text messages; synced text and chat/sender names remain in the inbox until imported or dismissed.
- Human-reviewed orders are committed to the backend in an atomic batch.
- FastAPI REST API backed by PostgreSQL and Alembic migrations.
- Password hashing and short-lived JWTs; HttpOnly, SameSite=Strict cookie for the browser; workspace checks for every order operation.
- Read-only supervisor-agent chatbot with order, payment, import, and reporting specialists.
- Authenticated Streamable HTTP MCP service with read-only summary, search, and unpaid-order tools.
- Configurable OpenAI-compatible provider; no keys committed to source.

### Not included

- Message sending and automated reminders remain out of scope.
- Email verification, password recovery, account invitations, team-role administration, or workspace switching.
- Payment gateway, partial payments, receipts, reconciliation, multiple currencies, or inventory management.
- OCR/media/voice-note processing or guaranteed broad Roman Urdu understanding.
- Unbounded raw chat archive retention or AI conversation history.

## 3. Users and supported environment

- Primary user: a group admin or volunteer coordinating a household, office, or neighborhood market run.
- Input language: Roman Urdu, Urdu/English transliteration, and common English grocery terms.
- Currency display: Pakistani rupees (PKR/Rs), stored as integer paisa.
- Frontend: current desktop/mobile browsers; Vite build and Nginx production container.
- Backend: Python 3.11+, FastAPI, SQLAlchemy async, PostgreSQL, Alembic; Docker Compose for local deployment.

## 4. Functional requirements

| ID | Requirement | Acceptance condition |
|---|---|---|
| FR-01 | Account and workspace access | Sign-in/registration provides a private workspace; all data APIs enforce membership. |
| FR-02 | Show order and payment summary | Database aggregates reflect the full workspace, not only the current page. |
| FR-03 | Import and parse WhatsApp text | A `.txt` up to 2 MB or pasted text is parsed locally; unsupported input shows an actionable error. |
| FR-04 | Require human review | Candidates can be corrected; nothing is stored until explicit confirmation. |
| FR-05 | Store order batches | Confirmed rows are validated and saved atomically to the authenticated workspace. |
| FR-06 | Search, filter, and paginate | Name/item search, paid/unpaid filters, bounded pages, and total match count are server-backed. |
| FR-07 | Track payment state | An authorized row action toggles paid/unpaid; summary values update from the server. |
| FR-08 | Export a copy | Authenticated export produces UTF-8 CSV for the full workspace and mitigates formula injection. |
| FR-09 | Answer relevant questions | Supervisor assigns a read-only question to the appropriate domain specialist; responses use scoped saved data. |
| FR-10 | Expose MCP tools | Bearer-authenticated MCP tools are read-only and workspace-scoped. |
| FR-11 | Protect chat privacy | Export-file parsing stays client-side. QR-linked messages are disclosed as temporarily stored in the workspace inbox and cleared on import/dismiss. Chat questions and bounded recent context are transiently sent to the configured provider and are not persisted. |

## 5. Data and parsing rules

- An order has a person, item description, non-negative integer PKR amount, payment state, and creation timestamp.
- Unknown amount is represented as zero and must be reviewed.
- Payment defaults to unpaid unless the local parser detects an explicit payment phrase; users can correct the state after import.
- Imported candidates are editable and deduplicated before confirmation.
- Parser output is best-effort; review is the correctness boundary.
- User text is rendered as React text and escaped in CSV output.
- Only the configured provider receives relevant saved-order context when the user asks a chatbot question; provider retention terms must be reviewed.

## 6. Non-functional requirements

- **Privacy:** keep file imports client-side; temporarily retain linked WhatsApp messages only for review; clear their text and identifying details when imported or dismissed; do not persist assistant prompts/history.
- **Reliability:** database migrations are versioned; bulk order commits are transactional; errors do not claim success.
- **Security:** Argon2 password hashes, bounded inputs, workspace-scoped queries, HttpOnly/SameSite cookies, JWT validation, exact-origin CORS, and secrets from environment configuration.
- **Usability:** keyboard-accessible controls, visible errors, and responsive layout.
- **Performance:** async database access, indexed workspace/order timestamps, bounded pagination, debounced search, and aggregate SQL for dashboard totals.
- **Maintainability:** separate API, shared query services, supervisor/specialists, MCP adapters, migrations, and React client; Docker Compose provides a reproducible stack.

## 7. Constraints and assumptions

- Each new account receives one private workspace. Sharing/inviting collaborators is a future capability.
- The chatbot requires an OpenAI-compatible API key and model identifier; core order APIs work without them.
- `.env.example` contains placeholders only. Deployments must configure high-entropy secrets, HTTPS, database backups, and provider privacy settings.
- Browser-side parsing remains intentionally conservative and may not recognize every export locale or Roman Urdu spelling.

## 8. Verification

- Backend: `python -m pytest` from `backend/`.
- Migration SQL: `python -m alembic upgrade head --sql` from `backend/`.
- Frontend: `npm run build` from `frontend/`.
- Full local stack: configure `.env`, then run `docker compose up --build`.
- Verify auth, workspace isolation, totals, search/payment filters, review-before-commit, export, and assistant behavior after configuring the AI provider.
