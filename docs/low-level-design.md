# Low-Level Design

## Status and source map

The implemented prototype uses three runtime files:

- `index.html`: semantic layout, dashboard, import/review dialogs, and script/style references.
- `src/styles.css`: design tokens, component rules, responsive states, and reduced-motion handling.
- `src/app.js`: seeded state, local persistence, parser, rendering, interactions, and CSV generation.

## Order model (client)

```js
{
  id: string,
  name: string,
  phone: string,     // display label only in this prototype
  item: string,
  amount: number,    // integer PKR; zero means unknown/not supplied
  paid: boolean,
  added: string      // display time, not an authoritative timestamp
}
```

The prototype stores the order array under `hisab-orders-v1`. On load, entries are shape-checked. If data is absent or invalid, a sample order list is used.

## Parser pipeline

`parseChat(text)` performs the following work:

1. Split input into lines.
2. Detect common date/time-prefixed WhatsApp lines and extract sender/body after the separator.
3. Join continuation lines to the active message.
4. Also accept simple un-timestamped `sender: message` lines.
5. Identify likely shopping language or a recognizable amount. Ignore unrelated/system-only content.
6. Extract an amount from common `Rs`, `PKR`, `rupees`, or `rupay` forms.
7. Mark paid only when a small explicit payment phrase pattern matches; otherwise default to unpaid.
8. Remove amount/payment text from the candidate item description and cap it at 120 characters.
9. Deduplicate identical normalized sender/item candidates within the import.
10. Return candidates for the editable review stage; do not mutate saved orders.

### Parser limits

- Export timestamp/date patterns and language are variable. The parser is heuristic and not a general Roman Urdu NLP system.
- Messages split across several participants or system messages may not parse as intended.
- A message with multiple people or multiple independent orders becomes one candidate.
- Explicit payment language may be ambiguous. User review remains authoritative.
- Amount extraction supports one amount per message and integer currency amounts only.

## State and rendering

- `orders` is the canonical in-memory array.
- `render()` applies case-insensitive name/item search and status filter.
- Totals/counts are derived from paid/unpaid subsets on each render, avoiding separately mutable summary state.
- Order text is passed through `escapeHtml()` before interpolation into HTML.
- `saveOrders()` runs after render; a storage exception is logged and changes to the status indicator rather than silently claiming persistence.
- Import candidates remain in `pendingOrders` until the user confirms.

## Interaction handlers

- `data-open-import`: open import dialog.
- `chat-file`: read a selected plain-text file, reject files over 2 MB.
- `parse-chat`: parse text and show errors or the review dialog.
- `add-orders`: validate review fields; append candidates and rerender only after valid confirmation.
- `data-toggle-payment`: toggle one record and recalculate summary.
- Search/status filter: rerender current visible subset.
- `data-show-unpaid` and payments navigation: select unpaid and scroll to the table.
- Export: serialize all orders as quoted CSV cells, prepend UTF-8 BOM, and download `hisab-orders.csv`.
- `Ctrl/Cmd + K`: focus search.

## Validation and error cases

- Empty/unrecognized chat: show a format example and do not alter orders.
- Oversized input: reject files over 2 MB before reading.
- Unreadable input: show an inline error and preserve paste as an alternative.
- Missing person/item, non-finite amount, or negative amount: prevent review commit.
- Unknown amount: enter zero to keep it explicitly unpriced; hosted product may instead use nullable amount.
- Storage write failure: display “Could not save locally” and log the exception.

## Future API contract sketch

No endpoints are implemented. A hosted service could expose:

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/v1/groups/{groupId}/orders?payment_status=unpaid&q=...` | List authorized group orders. |
| `POST` | `/api/v1/groups/{groupId}/imports` | Create import metadata and return an import ID. |
| `POST` | `/api/v1/imports/{importId}/commit` | Atomically create user-reviewed orders; require an idempotency key. |
| `PATCH` | `/api/v1/orders/{orderId}` | Edit order details with authorization and version check. |
| `POST` | `/api/v1/orders/{orderId}/payments` | Record a payment event. |
| `GET` | `/api/v1/groups/{groupId}/orders.csv` | Export authorized order rows. |

Every endpoint must authenticate, authorize the workspace/group, validate payload limits and currency, and return a request ID for support without logging raw chat bodies.

## Local verification checklist

- `node --check src/app.js`
- Serve the project over HTTP, then check import, candidate review, add, reload persistence, search, payment filter/toggle, zero/invalid amount handling, and CSV output.
- Test common message prefixes, multiline messages, paid/unpaid wording, no matches, and HTML-like user content.
