# Deployment guide

## 1. MongoDB Atlas M0

Create a free Atlas M0 cluster, database user, and network access entry. Copy the connection string into `MONGODB_URI`. Render must be allowed to reach the cluster.

## 2. Render backend

Option A: create a new Blueprint from [render.yaml](../render.yaml).

Option B: create a Render Web Service manually:

- Repository: public GitHub repository
- Root directory: `backend`
- Runtime: Node
- Build command: `npm ci`
- Start command: `npm start`
- Health check: `/health`

Set the backend environment variables from [backend/.env.example](../backend/.env.example). Do not use placeholder credentials in production.

After deployment, verify:

```text
GET https://<render-service>/health
```

Use the real roll number and deployed commit hash in `ROLL_NO` and `COMMIT_HASH`.

## 3. Vercel frontend

Create a Vercel project from the `frontend` directory.

- Framework preset: Vite
- Build command: `npm run build`
- Output directory: `dist`
- `VITE_API_URL`: Render backend URL without a trailing slash

[frontend/vercel.json](../frontend/vercel.json) supplies SPA routing.

Set Render `CORS_ORIGIN` to the exact Vercel URL and any preview domain that is intentionally allowed.

## 4. Seed

Render jobs are not required. Run the seed locally against the Atlas URI:

```powershell
cd backend
npm run seed
npm run seed:demo
```

Seed demo data only when it is explicitly wanted.

## 5. Verification

- Admin login succeeds.
- `/health` returns `problem: 1`.
- Exactly four hosts exist.
- VM create/start/stop/migrate operations use live API and MongoDB.
- Billing, events, and tenant isolation are visible.
