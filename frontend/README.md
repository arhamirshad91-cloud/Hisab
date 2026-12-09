# Hisab frontend

React + Vite frontend for the Hisab order book. The dashboard uses the FastAPI backend for authentication, workspace orders, payments, summaries, CSV export, and the assistant. WhatsApp text parsing and review remain in the browser.

## Run locally

```sh
npm install
npm run dev
```

The Vite server proxies `/api` to `http://localhost:8000`. Configure backend `CORS_ORIGINS` to include `http://localhost:5173`.

## Build

```sh
npm run build
npm run preview
```

## Structure

- `src/App.jsx` — dashboard, API-backed order state, local chat parser, and import/review flow.
- `src/api.js` — API and export requests.
- `src/AuthGate.jsx` — account registration and login.
- `src/ChatAssistant.jsx` — read-only specialist assistant UI.
- `src/main.jsx` — React entry point.
- `src/styles.css` — responsive UI styles.
- `vite.config.js` — Vite React plugin.

Run the full stack from the repository root with Docker Compose; see the root `README.md`. Imported raw text stays in the browser, while confirmed order records are stored in the user's backend workspace.
