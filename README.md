# NimbusLab

## Project overview

NimbusLab is a production-ready cloud resource management and billing platform.

## System parameters

The centralized backend configuration is [backend/config/systemConfig.js](backend/config/systemConfig.js).

- 4 physical hosts
- 16 physical CPU cores per host
- 32 GB RAM per host
- 1.5x CPU overcommit
- 24 virtual CPUs per host
- RAM overcommit disabled
- Best-Fit default; First-Fit alternative
- CPU: ₹3/vCPU-hour
- RAM: ₹0.50/GB-hour

## Architecture

Vercel serves the React/Vite frontend. Render runs the Express API. MongoDB Atlas M0 stores users, tenants, hosts, VMs, events, billing, settings, utilization, and autoscaling state. The allocation, lifecycle, migration, billing, and audit logic runs in modular backend services.

An architecture diagram is available as [architecture-diagram.png](architecture-diagram.png).

## Service models

- **IaaS:** Hosts, virtual CPUs, RAM, VM lifecycle, migration, and resource placement.
- **PaaS:** Express APIs, allocation engines, metering, audit processing, and autoscaling services.
- **SaaS:** Role-based browser console for administration, tenant operations, billing, and events.

## Free-tier and zero-cost proof

NimbusLab uses only MongoDB Atlas M0, Render free web service, Vercel static hosting, and the free local/development environment. No payment method or paid cloud account is required. Do not enable paid plans, extra instances, or external paid models.

## Scaling to 800 simultaneous users

The stateless Express API can scale horizontally behind Render's load-balanced service tier. JWT authentication avoids server sessions; MongoDB indexes and pagination maintain database throughput; Vite assets are cached at the CDN; and migration/allocation use MongoDB atomic updates. For sustained 800-user traffic, add cache/rate limiting, connection pooling, horizontal API instances, CDN caching, and database monitoring as capacity testing shows.

## Setup

### Backend

```powershell
cd backend
npm install
copy .env.example .env
npm run seed
npm run dev
```

Set `MONGODB_URI`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ROLL_NO`. `COMMIT_HASH` should contain the deployed commit hash.

### Optional demo data

```powershell
cd backend
npm run seed:demo
```

Demo seeding is explicit, idempotent, and uses the real allocation engine. It refuses capacity breaches.

### Frontend

```powershell
cd frontend
npm install
copy .env.example .env.local
npm run dev
```

Leave `VITE_API_URL` empty for local Vite proxying. Set it to the Render API URL in production.

## Environment variables

- Backend: [backend/.env.example](backend/.env.example)
- Frontend: [frontend/.env.example](frontend/.env.example)

## API

Complete endpoint documentation is in [docs/API.md](docs/API.md).

## Deployment

Follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). [render.yaml](render.yaml) describes the backend service and [frontend/vercel.json](frontend/vercel.json) configures SPA routing.

## Demo and testing

- [docs/DEMO_VIDEO_SCRIPT.md](docs/DEMO_VIDEO_SCRIPT.md)
- [docs/TEST_REPORT.md](docs/TEST_REPORT.md)

## Repository status

The roll number has intentionally not been invented. Set `ROLL_NO` in the backend environment. Set `COMMIT_HASH` to the actual commit hash after pushing.

## AI tools declaration

Development used Copilot SDK in VS Code. The optional NimbusLab assistant is rule-based and does not call an external paid model. Suggestions require confirmation before VM creation.
