# High-Level Design

## Status

The running prototype is a static, browser-only application. This document distinguishes implemented behavior from the target hosted architecture.

## Implemented architecture

```text
index.html
  ├── src/styles.css
  └── src/app.js
       ├── WhatsApp text/file input
       ├── local heuristic parser
       ├── review/edit UI
       ├── order state + derived summaries
       ├── localStorage persistence
       └── CSV download
```

There is no backend, build system, framework, login, network API, or third-party parser. Static assets are served directly. Chat import remains in the browser.

## Target hosted architecture (future)

```text
Responsive browser client
       |
       | HTTPS + authenticated session
       v
Application API
  ├── Workspace / membership authorization
  ├── Import orchestration + parser
  ├── Order and payment services
  └── CSV export
       |
       +---- PostgreSQL (workspace-scoped orders and payment events)
       |
       +---- Optional queued parser worker
             (only if local parsing no longer meets requirements)
```

The hosted design is a direction, not an MVP dependency. A backend must be introduced only with an explicit account, synchronization, privacy, and retention product decision.

## Major responsibilities

- **Browser UI:** present the order book, accept input, allow correction, and explain state.
- **Parser:** identify likely sender/message, item text, amount, and explicit payment indicators. Return candidates with uncertainty/provenance; do not commit rows itself.
- **Review flow:** validate editable fields and perform the commit only after user confirmation.
- **Order service (future):** enforce group membership, write orders transactionally, and expose filtered lists.
- **Payment service (future):** record payment events and compute balance/status consistently.
- **Persistence:** local storage is prototype-only; PostgreSQL is proposed for shared, authenticated use.

## Key data flow: chat import

1. User selects a text file or pastes the chat. The prototype caps the file at 2 MB.
2. Browser reads plain text; no request is sent.
3. The parser scans messages and returns candidate rows.
4. The user reviews and edits sender, item, and amount.
5. Confirmation appends rows to the local order book and writes the new state to local storage.
6. Summary cards derive paid and outstanding totals from the same in-memory records.

## Key data flow: payment status

In the prototype, a row action toggles a boolean and causes all derived figures to rerender. In a hosted version, record an immutable payment event and derive paid/partial/unpaid state from amount due and confirmed payments in a transaction.

## Trust boundaries and privacy

- Imported content is untrusted input. Escape it at render time and validate numeric fields.
- Current browser-only processing avoids server exposure but does not encrypt data from other scripts/extensions on the same device.
- Local storage is not a backup and must not be described as synchronized or durable.
- A future API must enforce workspace authorization on every query and must avoid raw chat retention by default.

## Failure handling

- Unsupported/oversized/unreadable file: show an inline actionable error.
- No recognized candidates: keep the import dialog open and provide an example.
- Invalid editable values: prevent commit and identify requirements.
- Local storage write failure: keep the app usable, visibly show saving failure, and log the browser error for diagnosis.
- Invalid stored shape: use the seeded example rather than trusting malformed data.

## Deployment and operations

The MVP can be hosted as static files on any HTTPS-capable static web host. No server secrets or environment variables are required. Future hosted deployment needs TLS, session management, database migrations, backups, audit/retention policy, and observability that excludes message bodies and personal order content.
