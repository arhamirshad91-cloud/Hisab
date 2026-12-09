# UI/UX Brief

## Design challenge

Give a market-run organizer the confidence to shop and collect without the mental overhead of searching a busy WhatsApp group.

## Audience and context

People coordinating family, flatmate, office, or neighborhood shopping. They may be on a phone while walking through a market, or on a laptop before leaving. They value a quick answer over a full accounting workflow.

## Experience objectives

- Answer “how many orders, how much collected, and who still owes?” at a glance.
- Make importing feel safe and reversible.
- Keep order details readable and payment status scannable.
- Use familiar, friendly language rather than financial-product jargon.

## Information architecture

1. Workspace/group context.
2. Overview: total orders, collected, outstanding.
3. Payment attention: unpaid names and a direct route to unpaid rows.
4. Orders: searchable, filterable table with status and row action.
5. Import dialog: file/paste, local privacy assurance, parsing errors.
6. Review dialog: editable person, details, and amount; confirm or go back.

## Primary flow and interaction notes

- **Import:** button opens a modal. Explain supported `.txt` format, local processing, and review before adding.
- **Parse:** candidate preview includes editable fields. If no candidates are found, explain an example format instead of silently succeeding.
- **Add:** only explicit confirmation commits candidates. After adding, update derived totals and scroll to the list.
- **Payment:** the row action toggles paid/unpaid and updates the unpaid callout immediately. An undo action is a recommended next iteration.
- **Search/filter:** maintain a consistent order table; show an empty state and one-click clear.
- **Export:** download a CSV with a predictable filename.

## Visual direction

- Calm, warm, lightly editorial dashboard.
- Deep botanical green for primary actions and selected navigation; warm peach for attention and unsettled balances; soft greens for paid states.
- Off-white page canvas, white cards, thin borders, subtle rounded corners.
- Display headings in Manrope; utility copy and controls in DM Sans.
- Small decorative accents, not illustrations that compete with the order list.
- Keep contrast strong enough for small labels; never use color alone to convey payment state.

## Responsive behavior

- Desktop: persistent left rail and full-width order table.
- Tablet: compact icon rail and flexible action controls.
- Mobile: compact navigation rail, stacked summary cards, horizontally scrollable table, and full-width dialogs with a narrow viewport inset.
- Preserve access to search, filters, import, and unpaid status at all widths.

## Accessibility

- Use semantic headings, buttons, labels, table markup, dialog elements, and an accessible name for icon-only controls.
- Provide keyboard operation, focusable controls, visible browser focus, and `role=status` for import/payment feedback.
- Ensure paid and unpaid status have text labels as well as color.
- Respect reduced-motion preference.
- Verify contrast and keyboard focus in browser; improve contrast if automated/manual checks fail.

## Content voice

- Friendly, direct, and reassuring.
- Prefer “Still to collect” and “A little nudge, maybe?” over “Accounts receivable.”
- State uncertainty clearly: “We found…” and “Review before adding.”
- Never claim that every Roman Urdu message was understood.

## Current product limitations

The workspace and account details are loaded from the authenticated backend; workspace switching and member invitations are not implemented. The displayed date follows the browser's current date, but the date control does not open a picker. Notifications and password recovery are not implemented. The order row action updates payment status through the API. The assistant is read-only and requires a configured model provider.
