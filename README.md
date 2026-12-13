# StockLedger — Retail Stock & Billing

FastAPI + SQLite backend with a vanilla JavaScript frontend. Requires Python 3.10+.

## Local Development

From the project root:

```bash
pip install -r requirements.txt
uvicorn backend.main:app --reload
```

The database is created and seeded on first start.

- App: http://127.0.0.1:8000/ (opens the login screen)
- API docs: http://127.0.0.1:8000/docs

To start from another folder: `uvicorn backend.main:app --app-dir /path/to/stockledger`

## Demo accounts (password: `password123`)

| Name | Email | Role |
|---|---|---|
| Rihab Shariff | admin@hkbkstore.in | ADMIN |
| N Mohammed Fareed | owner@hkbkstore.in | OWNER |
| P Pavan Kumar | staff1@hkbkstore.in | STAFF |
| R Sarvesh | staff2@hkbkstore.in | STAFF |

Change these passwords and remove the quick sign-in cards before any real deployment.

## Permissions

| Action | ADMIN | OWNER | STAFF |
|---|---|---|---|
| Billing, sales, customers, view inventory | Yes | Yes | Yes |
| Add, edit, delete, restock products; dashboard | Yes | Yes | No |
| Manage users | Yes | No | No |

## Reset the demo data

Stop the server, delete `stockledger.db`, and start it again.

## Vercel Cloud Deployment

The repo is Vercel-ready (`vercel.json` routes every request to `backend/main.py`, so FastAPI serves both `/api/*` and the static frontend).

1. Push this repository to GitHub.
2. Go to https://vercel.com/new, import the repository and click **Deploy** (no build settings needed).
3. Open `https://<project>.vercel.app/` — the login screen loads at the root.
4. Optional: set an environment variable `STOCKLEDGER_SECRET` (any long random string) in Project Settings to sign login tokens with your own key.

**Note:** On Vercel the SQLite database lives in `/tmp/stockledger.db`. It is created and seeded automatically on every cold start, and is temporary and per-instance — changes made on the hosted demo can reset. For permanent data, run locally or move to a hosted database.
