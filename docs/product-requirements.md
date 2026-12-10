# Product Requirements Document

## Product

**Hisab — WhatsApp Order Book**

## Product vision

Make the chaotic group-chat market run feel organized: turn scattered Roman Urdu requests into a clear list, then answer “who has not paid?” without scrolling through the chat.

## Problem

People coordinating shared shopping in WhatsApp groups repeatedly search old messages to remember who asked for what, estimate each person's share, and chase unpaid amounts. The work is informal, easy to forget, and difficult to hand over.

## Target audience

- A volunteer coordinating a family or neighborhood grocery run.
- A group admin collecting office or shared-household orders.
- A local shopper who buys items for several people from a market.

The target audience already uses WhatsApp and may not want to learn accounting software.

## Jobs to be done

1. When a group sends a flood of requests, I want one reviewable list so I can shop without rereading every message.
2. When I have paid for the run, I want to see who still owes money and how much is outstanding.
3. When the parser misunderstands Roman Urdu, I want to correct the order before it becomes part of the list.
4. When I need to share or keep a record, I want a simple export.

## Goals and success measures

- A first-time user can find the unpaid list without onboarding.
- A user can import, review, and add at least one order in under two minutes.
- The unpaid amount matches the sum of unpaid rows; collected amount matches the sum of paid rows.
- Every imported candidate is editable before it is added.
- Exported WhatsApp text is parsed on-device. QR-linked messages are sent to the signed-in workspace inbox for review and cleared when imported or dismissed. Relevant saved order details may be sent to the configured AI provider when the user asks a question.

For a later hosted release, measure import completion, correction rate by field, time from import to confirmed order list, payment-status updates, and repeat usage. Do not retain raw chat content for analytics.

## MVP scope

### Must have

- Overview with order count, paid amount, outstanding amount, and visible unpaid people.
- Import by paste or WhatsApp `.txt` file.
- Candidate extraction for common timestamped exports and straightforward sender/message text.
- Human review and edit before adding.
- Search, payment filter, mark-paid action, workspace persistence, and CSV export.
- Authenticated workspaces and a read-only assistant routed to order, payment, import, and reporting specialists.
- Optional authenticated MCP tools for read-only chatbot integrations.
- Responsive interface and a clear privacy explanation.

### Should have

- Helpful parsing error and empty states.
- Starter sample that demonstrates Roman Urdu import.
- Keyboard shortcut to focus search.

### Not now

- Automated reminder sending.
- OCR/media/voice-note processing or broad natural-language understanding.
- Team invitations/roles, shared live editing, payment gateway, or inventory management.
- Multiple currencies or accounting/tax workflows.

## Core user journey

1. Admin opens the group order book and sees outstanding amount and unpaid names.
2. Admin selects **Import chat**, pastes a chat or selects the exported `.txt`.
3. Hisab identifies candidate messages and shows a review list.
4. Admin fixes any names, items, or amounts and confirms.
5. Confirmed orders are stored in the signed-in workspace; summary totals update.
6. Admin searches or filters unpaid rows, marks settled orders paid, or exports the list.

## Product principles

- **Human-confirmed, not magical:** extraction suggests; the user decides.
- **Privacy before convenience:** exported chat parsing stays local. Linked-device sync clearly discloses that available message text and sender/chat names are temporarily stored for review. Assistant questions disclose that relevant saved order details are sent to the configured provider.
- **Everyday language:** interface language should feel approachable to people who organize group buys.
- **One source of truth:** summary numbers are derived from order rows.
- **Low-friction:** a new account creates a private workspace without requiring an invitation or setup flow.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| Roman Urdu variation causes incorrect extraction | Keep parsing heuristic, show editable candidates, and collect test fixtures with consent before improving recognition. |
| A detected amount is mistaken for a confirmed price | Make review explicit; allow zero/unknown and correction. |
| User assumes chat content never leaves their device | Explain that exported text is parsed locally, while QR-linked messages are stored temporarily in the workspace inbox; relevant saved order fields are sent to the configured provider for assistant answers. |
| User assumes data is backed up | Explain that hosted PostgreSQL is the source of truth; deployment operators must configure backups and restore testing. |
| Real chat contains private data | Parse in-browser, do not log chat, and avoid third-party analytics on imported text. |
| Payment markers are ambiguous | Default to unpaid unless explicit phrases match; make status reversible. |

## Release criteria

- Functional requirements in the technical requirements document pass manually.
- Keyboard navigation and mobile layout have been checked.
- Raw imported chat data is not transmitted.
- AI-provider data handling and known parser limitations are disclosed.
