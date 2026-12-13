# Environment variables

## Ledger API (this repo / Render Web Service)

| Name | Purpose | Example | Host |
|------|---------|---------|------|
| `PORT` | HTTP port | `4317` | Ledger API |
| `NODE_ENV` | Runtime | `production` | Ledger API |
| `DATABASE_URL` | Postgres URL | `postgresql://…/commis_ledger` | Ledger API |
| `PGSSL` | Force TLS to DB | `true` | Ledger API |
| `SETTLEMENT_WEBHOOK_SECRET` | HMAC for settlement webhook | long random | Ledger API **and** Hotspot |
| `ADMIN_PIN` | Security PIN for withdraw/settle/settings | digits only | Ledger API |
| `CORS_ORIGINS` | Allowed browser origins | `https://commiss.onrender.com` | Ledger API |
| `COMMISSION_RATE_DEPOSIT_PCT` | Deposit commission % | `5` | Ledger API |
| `COMMISSION_RATE_WITHDRAWAL_PCT` | Withdrawal commission % | `0` | Ledger API |
| `AUTO_BATCH_ENABLED` | Run 12h auto queue (`true`/`false`) | `false` | Ledger API |
| `AUTO_BATCH_CRON` | Cron for `AUTO_12H` (only if enabled) | `0 */12 * * *` | Ledger API |
| `SNIPPE_API_KEY` | Snippe Bearer API key for `/v1/payouts/send` + dashboard main-wallet balance (`/v1/payments/balance`) | `snippe_live_…` | Ledger API |
| `SNIPPE_WEBHOOK_SECRET` | Snippe webhook HMAC signing key | `whsec_…` | Ledger API |
| `SNIPPE_BASE_URL` | Snippe API origin (optional) | `https://api.snippe.sh` | Ledger API |
| `COMMIS_PUBLIC_URL` | Public ledger origin for Snippe `webhook_url` | `https://commisi.onrender.com` | Ledger API |
| `ADMIN_PIN` | Dashboard / withdraw PIN | digits | Ledger API |
| `SETTLEMENT_WEBHOOK_SECRET` | Hotspot→ledger HMAC | long random | Ledger API |

## Frontend (`https://commiss.onrender.com/`)

| Name | Purpose | Example | Host |
|------|---------|---------|------|
| `VITE_API_BASE_URL` | Public ledger API origin | `https://YOUR-LEDGER.onrender.com` | Commiss frontend build |

Never put `ADMIN_PIN`, `SETTLEMENT_WEBHOOK_SECRET`, or `DATABASE_URL` in `VITE_*`.

## Hotspot emitter (`sensiblehotspot.cloud`)

| Name | Purpose | Example | Host |
|------|---------|---------|------|
| `SETTLEMENT_LEDGER_ENABLED` | Enable emit on COMPLETED sales | `true` | Hotspot API |
| `SETTLEMENT_LEDGER_URL` | This ledger API public URL | `https://YOUR-LEDGER.onrender.com` | Hotspot API |
| `SETTLEMENT_WEBHOOK_SECRET` | Same HMAC secret as ledger | long random | Hotspot API |

## Setup commands

```bash
cp .env.example .env
# fill placeholders in hosting UI — do not commit .env

npm install
psql "$DATABASE_URL" -f schema.sql
# or: npm run db:migrate

npm start
# health: GET /health

BASE_URL=http://127.0.0.1:4317 \
SETTLEMENT_WEBHOOK_SECRET=your_dev_secret \
npm run test:smoke
```
