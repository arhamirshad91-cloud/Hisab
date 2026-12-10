# Backend Schema

## Status

**Implemented schema:** migrations create `users`, `workspaces`, `workspace_members`, `orders`, `whatsapp_integrations`, and `whatsapp_messages`. WhatsApp text, sender identity, and chat labels are retained only in the review inbox and cleared when imported or dismissed. See `backend/migrations/versions/` for the migration history.

The expanded PostgreSQL design below is a proposed future extension. Payment events, workspace invitations, partial payments, and the full audit/retention policy are not implemented. Exported chat files remain browser-local; QR-linked message text is temporarily persisted in the inbox until the user imports or dismisses it.

## Design choices

- PostgreSQL as the relational source of truth.
- Store normalized order fields and payment events, not raw exported chat by default.
- Scope shared resources to a workspace; authorize every read/write against workspace membership.
- Store monetary amounts as integer minor units (`amount_paisa`) to avoid floating-point arithmetic. The UI displays PKR.
- Use soft deletion/audit timestamps where shared-workspace history matters.

## Entity relationships

```text
users --< workspace_members >-- workspaces --< chat_groups
                                             |
                                             +--< imports
                                             +--< orders --< payment_events
```

`imports` should retain metadata and processing outcomes only unless a product decision, explicit consent, and retention policy approve temporary source storage.

## PostgreSQL DDL

```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email           text NOT NULL UNIQUE,
    display_name    text NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE workspaces (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name            text NOT NULL,
    currency_code   char(3) NOT NULL DEFAULT 'PKR',
    created_by      uuid NOT NULL REFERENCES users(id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE workspace_members (
    workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role            text NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
    joined_at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (workspace_id, user_id)
);

CREATE TABLE chat_groups (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name            text NOT NULL,
    source          text NOT NULL DEFAULT 'manual'
                    CHECK (source IN ('manual', 'whatsapp_export')),
    created_by      uuid NOT NULL REFERENCES users(id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (workspace_id, id)
);

CREATE TABLE imports (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    chat_group_id   uuid NOT NULL,
    initiated_by    uuid NOT NULL REFERENCES users(id),
    source_name     text,
    status          text NOT NULL CHECK (status IN ('review', 'committed', 'failed', 'discarded')),
    candidate_count integer NOT NULL DEFAULT 0 CHECK (candidate_count >= 0),
    committed_at    timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (workspace_id, chat_group_id)
        REFERENCES chat_groups(workspace_id, id) ON DELETE CASCADE
);

CREATE TABLE orders (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    chat_group_id   uuid NOT NULL,
    import_id       uuid REFERENCES imports(id) ON DELETE SET NULL,
    person_name     text NOT NULL,
    person_phone    text,
    item_description text NOT NULL,
    amount_paisa    bigint NOT NULL DEFAULT 0 CHECK (amount_paisa >= 0),
    payment_status  text NOT NULL DEFAULT 'unpaid'
                    CHECK (payment_status IN ('unpaid', 'paid', 'partially_paid')),
    ordered_at      timestamptz,
    created_by      uuid NOT NULL REFERENCES users(id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    deleted_at      timestamptz,
    FOREIGN KEY (workspace_id, chat_group_id)
        REFERENCES chat_groups(workspace_id, id) ON DELETE CASCADE
);

CREATE INDEX orders_group_created_idx
    ON orders (workspace_id, chat_group_id, created_at DESC)
    WHERE deleted_at IS NULL;
CREATE INDEX orders_unpaid_idx
    ON orders (workspace_id, chat_group_id, payment_status)
    WHERE deleted_at IS NULL;
CREATE INDEX orders_person_search_idx
    ON orders USING gin (to_tsvector('simple', person_name || ' ' || item_description))
    WHERE deleted_at IS NULL;

CREATE TABLE payment_events (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    order_id        uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    recorded_by     uuid NOT NULL REFERENCES users(id),
    amount_paisa    bigint NOT NULL CHECK (amount_paisa > 0),
    method          text CHECK (method IN ('cash', 'bank_transfer', 'wallet', 'other')),
    note            text,
    paid_at         timestamptz NOT NULL DEFAULT now(),
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payment_events_order_idx ON payment_events (workspace_id, order_id, paid_at DESC);
```

## Invariants and access rules

- The authenticated user's membership in `workspace_members` is required for every workspace-scoped operation.
- Only owners/admins may manage group membership; members may view and contribute orders according to product policy.
- `payment_status` should be derived from total recorded payment events versus the order amount in a hosted release; never trust a client-supplied total.
- Create imported order rows and mark an import committed in one database transaction.
- Use row-level security or enforce workspace predicates in a trusted service layer; do not rely on obscurity of UUIDs.
- Do not persist raw chat text or phone numbers unless necessary, disclosed, and retention-limited.

## Future migration notes

Decide role permissions, partial payment UX, deletion/retention, duplicate imports, contact identity, and currency handling before production. Add idempotency keys to import commit operations and an audit log if payment edits need traceability.
