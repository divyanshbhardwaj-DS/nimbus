# NimbusLab API

All `/api` routes except `/api/auth/login` and `/api/auth/register` require `Authorization: Bearer <JWT>`.

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/health` | Public | Hackathon health contract |
| POST | `/api/auth/register` | Public | Register a tenant user |
| POST | `/api/auth/login` | Public | Authenticate and return a JWT |
| GET | `/api/auth/me` | Authenticated | Return current user |
| PATCH | `/api/auth/me` | Authenticated | Update profile/password |
| GET | `/api/hosts` | Authenticated | List hosts; tenant access is limited by visibility rules |
| GET | `/api/hosts/:id` | Authenticated | Host detail and utilization history |
| POST | `/api/hosts/consolidate` | Admin | Pack VMs and estimate energy savings |
| GET | `/api/vms` | Authenticated | List VMs; tenants see only their tenant |
| POST | `/api/vms` | Authenticated | Create a VM |
| GET | `/api/vms/:id` | Authenticated | VM detail |
| PATCH | `/api/vms/:id` | Authenticated | Start or stop a VM |
| DELETE | `/api/vms/:id` | Authenticated | Terminate a VM |
| POST | `/api/vms/:id/migrate` | Admin | Migrate a running VM |
| GET | `/api/tenants` | Admin | List tenants |
| POST | `/api/tenants` | Admin | Create a tenant and login |
| GET | `/api/tenants/:id` | Authenticated/Admin tenant | Tenant detail |
| GET | `/api/tenants/:id/bill` | Authenticated/Admin tenant | Tenant bill and usage |
| GET | `/api/tenants/:id/bill/report.csv` | Authenticated/Admin tenant | Download CSV bill |
| GET | `/api/events` | Authenticated | Audit events; tenant view is scoped |
| GET | `/api/settings` | Authenticated | System settings |
| PATCH | `/api/settings/policy` | Admin | Switch allocation policy |
| GET | `/api/dashboard/overview` | Authenticated | Dashboard statistics |
| GET | `/api/autoscaling` | Admin | List autoscaling groups |
| POST | `/api/autoscaling` | Admin | Create autoscaling group |
| POST | `/api/autoscaling/evaluate` | Admin | Evaluate autoscaling groups |
| POST | `/api/assistant/suggest` | Authenticated | Return rule-based VM suggestion |

## VM lifecycle request

```json
{ "action": "stop" }
```

Actions are `start` or `stop`.

## VM creation request

```json
{
  "name": "python-lab",
  "tenantId": "<optional-for-admin>",
  "vcpu": 4,
  "ramGB": 8,
  "osImage": "ubuntu-24.04"
}
```

Supported OS IDs: `ubuntu-24.04`, `ubuntu-22.04`, `debian-12`, `windows-server-2022`.

## Migration request

```json
{ "destinationHostId": "host-2" }
```

## Health response

```json
{
  "roll_no": "<ROLL_NO environment value>",
  "problem": 1,
  "commit": "<COMMIT_HASH environment value>"
}
```
