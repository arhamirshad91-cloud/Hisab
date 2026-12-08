# Technical Requirements Document

## 1. Purpose

Hisab is a lightweight order-book application for people coordinating shared shopping runs in WhatsApp groups. It converts an exported text chat into editable order rows and makes outstanding payments easy to identify.

## 2. Scope and release boundary

### MVP included

- Responsive, accessible order-book dashboard with a small seeded example.
- Import a WhatsApp `.txt` export (up to 2 MB) or paste chat text.
- Recognize common timestamped WhatsApp text exports and simple `name: message` lines.
- Detect likely order messages, item text, rupee amounts, and explicit payment language.
- Review and edit parsed names, order details, and amounts before adding orders.
- Search orders; filter by payment status; mark an order paid/unpaid.
- Calculate collected and outstanding totals from the order list.
- Export the complete order list as CSV.
- Persist the demo order book in the current browser using local storage.

### Not included in this MVP

- WhatsApp Business API, group access, message sending, or live synchronization.
- User accounts, shared cloud workspaces, roles, server persistence, or multi-device sync.
- Automatic checkout, payment processing, receipts, or bank reconciliation.
- Guaranteed understanding of every Roman Urdu spelling, mixed-language message, voice note, image, or forwarded message.
- AI/LLM calls. Parsing is heuristic and local to the browser.

## 3. Users and supported environment

- Primary user: a group admin or volunteer coordinating a household, office, or neighborhood market run.
- Input language: Roman Urdu, Urdu/English transliteration, and common English grocery terms.
- Currency display: Pakistani rupees (PKR/Rs).
- Initial target: current desktop and mobile browsers with JavaScript and local storage enabled.
- The app is a static web page and can be served by VS Code Live Server or another static HTTP server. Opening `index.html` directly may restrict browser features in some environments.

## 4. Functional requirements

| ID | Requirement | Acceptance condition |
|---|---|---|
| FR-01 | Show the order book and payment summary | Counts and totals are calculated from the same order collection shown in the table. |
| FR-02 | Accept a text export or pasted chat | A readable `.txt` file up to 2 MB loads into the import form; unsupported/unreadable content shows a useful error. |
| FR-03 | Parse candidate orders | A recognized sender plus likely order text or a detectable amount produces a review row; unrelated lines are ignored. |
| FR-04 | Require human review | Candidates can be corrected before commit. No imported row is added until the user confirms. |
| FR-05 | Track payment status | A row can be toggled between paid and unpaid; summary counts and amounts update immediately. |
| FR-06 | Find orders | Search matches a person's name or order details without regard to case. |
| FR-07 | Filter payment state | All, paid-only, and unpaid-only views are available and can be cleared. |
| FR-08 | Export a copy | Export creates a UTF-8 CSV with a header and the full order collection. |
| FR-09 | Persist local changes | Reloading the same browser profile restores valid saved orders. Invalid or unavailable storage does not crash the page. |
| FR-10 | Protect chat privacy | Import/parsing is performed client-side; the MVP sends no chat data to a server. |

## 5. Data and parsing rules

- An order has a person, item description, non-negative integer amount in PKR, payment state, and added time.
- An unknown amount is represented as zero in the MVP and must be reviewed before import.
- Payment is considered paid only when a recognized explicit payment phrase appears; otherwise it is unpaid.
- One recognized message becomes one candidate order. Duplicate sender/item candidates in one import are deduplicated.
- Parsing is best-effort. The review step is the correctness boundary; do not imply that parser output is authoritative.
- Text is escaped before it is rendered as HTML. User-provided content is not executed.

## 6. Non-functional requirements

- **Privacy:** never upload imported chat text in the MVP; explain local processing before import.
- **Reliability:** malformed lines are skipped; invalid saved data falls back to the sample order book; storage errors are visible.
- **Usability:** core tasks work with keyboard, clear labels, visible focus, and reflow at small viewport widths.
- **Performance:** initial page and local parsing should remain responsive for a 2 MB text export.
- **Maintainability:** use plain HTML, CSS, and JavaScript with no runtime dependency or build step.
- **Security:** validate imported file size and amount, escape interpolated text, and avoid dynamic code execution.

## 7. Constraints and assumptions

- There is no existing repository framework or backend. This MVP deliberately uses static browser technology.
- WhatsApp export formats differ across operating systems and locales. Parsing support is intentionally conservative and should be expanded against anonymized fixtures.
- Browser local storage is device/profile-specific, can be cleared by the user, and is not a backup.

## 8. Verification

- Check JavaScript syntax with `node --check src/app.js`.
- Serve the page over HTTP and verify the dashboard, import/review flow, filters, payment toggle, CSV export, and reload persistence in a browser.
- Test an export containing a recognized Roman Urdu order, a paid phrase, an unrelated system line, an unknown amount, and malformed content.
- Check the layout at narrow and wide viewport widths and with keyboard-only interaction.
