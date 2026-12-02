# Independent commerce core

This is an **isolated preview**, with no WordPress runtime or plugin dependency. It is a persistent foundation for the clone blueprint, not a production migration. The catalogue starts empty: an admin must publish owned product records. No copied product catalogue, invented ratings, sample customer identities, or simulated payment success appears in the UI.

## Run locally

Node 24 or newer is required. No packages or API keys are needed.

```powershell
cd apps/independent-platform
npm test
node server.mjs
```

Open `http://127.0.0.1:8790/`. The SQLite database is stored at `data/platform.sqlite` by default. Set `DB_PATH` to an absolute path for an isolated database.

Create the first admin with `ADMIN_EMAIL` and `ADMIN_PASSWORD` environment variables, then run `node create-admin.mjs`. Use a password of at least 12 characters. Do not put the password in the repo or command line. Create customer accounts through the UI.

## Implemented

- Independent local/PKR and global/USD published catalogues with search, category and price sort.
- Customer registration, scrypt password hashes, host-only HttpOnly session cookies, same-origin mutation checks, and admin role checks.
- Separate persistent carts; local unpaid COD request submission with a snapshot of products and shipping rule (Rs 250, free when subtotal exceeds Rs 5,000).
- Customer order list, admin product create/update API, admin recent order list, audit records.
- Customer-only order tracking history and guarded admin status updates (confirmation, dispatch with tracking number, delivery or cancellation).
- Atomic JSON product import by an existing admin; records remain drafts unless `--publish` is explicitly used and the source row marks them published.
- Four responsive panels: shop filters, account, admin, and travel draft. Travel draft stays in the browser; no fare is invented.
- Streaming assistant using a configured local Ollama endpoint; a labelled deterministic catalogue response if no model is available. No hosted API key.

## Deliberate gates

Global prepaid checkout returns `503 payment_provider_unavailable` until a verified provider, webhook and order reconciliation are implemented. Local requests are unpaid and need staff confirmation. The AI assistant is informational; do not use it for checkout claims. Product media URLs must be rights-cleared before publication.

The following blueprint areas remain unimplemented: supplier-specific CSV/XML adapters and sync, videos, reviews and Q&A moderation, address book, returns, rewards ledger, seller dashboard, travel booking, WhatsApp notification provider, translations, social scheduling, Meta Catalog sync, and full admin reporting. They need data contracts, external accounts and operational validation. This preview must not replace the live store.

## Import owned products

Provide a JSON array with `sku`, `slug`, `catalogue` (`local` or `global`), matching `currency` (`PKR` or `USD`), `title`, `category`, integer `price_minor`, nonnegative integer `stock_qty`, and optional `brand`, `description`, `image_url`, `video_url`, `published`. Use only product data and media you have rights to use. Set `IMPORT_ADMIN_EMAIL` and `IMPORT_ADMIN_PASSWORD` in the process environment for an existing admin. Then run `node import-products.mjs products.json` to import new records as drafts. After reviewing the records and availability, run with `--publish` to publish rows whose `published` field is `true`. Reimporting preserves publication of existing records. Each batch is limited to 1,000 rows and rolls back if any row fails validation.

## Deployment

The service requires a Node 24 runtime with persistent disk. The existing GitHub Pages site cannot run it, and Freebuff Sites serves Workers rather than this Node/SQLite process. A container/VPS deployment needs a mounted persistent database, HTTPS reverse proxy, `PUBLIC_ORIGIN` set to the exact public origin, backups, and a verified payment/notification setup before cutover.

For an isolated container preview, run `docker compose up --build -d` from this directory. The app binds to host loopback on port 8790. Set `PUBLIC_ORIGIN` to the browser's exact HTTPS origin behind your reverse proxy. Start the optional local model with `docker compose --profile local-ai up -d`, set `OLLAMA_URL=http://ollama:11434` for the app, and pull the model before relying on responses. The compose file does not expose Ollama or the database publicly.
