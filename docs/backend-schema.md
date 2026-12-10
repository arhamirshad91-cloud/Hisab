# Backend Schema

## Status and source of truth

This document describes the implemented SQLAlchemy models and Alembic migrations under `backend/`. The database schema is authoritative; the UI may expose fewer fields than the database. Payment events, group records, import-run records, and partial payments are future design ideas and are not part of the current schema.

## Entity relationship

```mermaid
erDiagram
    USERS ||--o{ WORKSPACE_MEMBERS : belongs_to
    WORKSPACES ||--o{ WORKSPACE_MEMBERS : has
    WORKSPACES ||--o{ ORDERS : contains
    WORKSPACES ||--o| WHATSAPP_INTEGRATIONS : connects
    WORKSPACES ||--o{ WHATSAPP_MESSAGES : receives

    USERS {
        uuid id PK
        string email UK
        string display_name
        string password_hash
        datetime created_at
    }
    WORKSPACES {
        uuid id PK
        string name
        datetime created_at
    }
    WORKSPACE_MEMBERS {
        uuid workspace_id PK,FK
        uuid user_id PK,FK
        string role
    }
    ORDERS {
        uuid id PK
        uuid workspace_id FK
        string person_name
        string item_description
        bigint amount_paisa
        boolean paid
        datetime created_at
        datetime updated_at
    }
    WHATSAPP_INTEGRATIONS {
        uuid workspace_id PK,FK
        string status
        string phone_number
        datetime last_synced_at
        datetime created_at
        datetime updated_at
    }
    WHATSAPP_MESSAGES {
        uuid id PK
        uuid workspace_id FK
        string external_message_id UK
        string chat_id
        string chat_name
        string sender_id
        string sender_name
        text body
        datetime received_at
        datetime imported_at
        datetime dismissed_at
    }
```

## Implemented tables

### `users`

| Column | Type | Rules / purpose |
| --- | --- | --- |
| `id` | UUID | Primary key. |
| `email` | String(320) | Unique account email. |
| `display_name` | String(80) | Account display name. |
| `password_hash` | String(255) | Argon2 password hash; never a plaintext password. |
| `created_at` | Timestamp with time zone | Server-generated creation time. |

### `workspaces`

| Column | Type | Rules / purpose |
| --- | --- | --- |
| `id` | UUID | Primary key. |
| `name` | String(100) | Workspace name. |
| `created_at` | Timestamp with time zone | Server-generated creation time. |

### `workspace_members`

Composite primary key: (`workspace_id`, `user_id`). Both fields reference their parent rows with cascading deletes. `role` is a string and new registrations receive `owner`. The application currently creates a private workspace per account; invitation and role-management flows are not implemented.

### `orders`

| Column | Type | Rules / purpose |
| --- | --- | --- |
| `id` | UUID | Primary key. |
| `workspace_id` | UUID | Owning workspace foreign key. |
| `person_name` | String(80) | Required order contact name. |
| `item_description` | String(120) | Required item text. |
| `amount_paisa` | BigInteger | Non-negative amount in integer paisa; API displays whole PKR. |
| `paid` | Boolean | Defaults to false. |
| `created_at` | Timestamp with time zone | Server-generated creation time. |
| `updated_at` | Timestamp with time zone | Server-generated and ORM-updated time. |

An index on (`workspace_id`, `created_at`) supports workspace order listing. Payment state is a boolean in the current release; there is no payment ledger or partial-payment calculation.

### `whatsapp_integrations`

One row per workspace, keyed by `workspace_id`. It stores the current connection status, optional phone number, last synchronization time, and created/updated timestamps. Device credentials are not stored in this table; Baileys stores them on the WhatsApp service's persistent volume.

### `whatsapp_messages`

Each row is a normalized incoming text message awaiting review or a previously handled message with identifying content cleared. `external_message_id` is unique for deduplication. An index over workspace, dismissed/imported markers, and received time supports inbox queries. `body`, sender fields, and chat fields are nullable so they can be cleared after import or dismissal while retaining the external ID.

## Invariants and authorization

- Every API and MCP order query includes the authenticated workspace identifier.
- Membership is validated from `workspace_members`; UUID opacity is not an authorization mechanism.
- Confirmed order batches and WhatsApp message imports are committed transactionally.
- Exported chat files are parsed in the browser. The backend stores only confirmed orders, not the raw export.
- QR-linked text and sender/chat details are temporarily stored for review and cleared when imported or dismissed.
- Monetary values are stored as integer paisa to avoid floating-point arithmetic.

## Migration history

Alembic migrations are located in `backend/migrations/versions/`. They create the initial order-book schema, add the WhatsApp inbox, replace the earlier webhook-token integration with QR session records, and add inbox chat context. Deployments should apply migrations through the API entrypoint and should not edit production tables manually.

## Future schema decisions

If product requirements expand, design and migrate these separately: payment-event ledger and partial payments; group/order provenance; import-run metadata; soft deletion/audit history; and explicit retention controls. Decide role permissions, currency behavior, and deletion semantics before adding those entities.
