# JOBORA API Reference (`window.JOBORA_API`)

JOBORA ships a unified, zero-dependency async API service layer in [`js/api.js`](../js/api.js). By default it operates in `local-indexeddb` mode (backed by IndexedDB `jobora_db` with `localStorage` fallback), and can be routed to any REST backend by passing `remoteBaseUrl`.

## Response Envelope

Every async call returns a consistent envelope:

```json
{
  "ok": true,
  "status": 200,
  "data": {},
  "timestamp": "2026-12-31T07:15:00.000Z"
}
```

## Core & Diagnostics

| Method | Description |
| --- | --- |
| `api.health()` | Returns API mode, IndexedDB health, active session status, and live record counts. |
| `api.syncDatabase()` | Snapshots current app state (`jobs`, `companies`, `applications`, `applicants`, `interviews`, `conversations`, `notifications`, `adminUsers`, `reports`, `profile`) into IndexedDB. |
| `api.resetDatabase()` | Clears the IndexedDB database. |

## Authentication (`api.auth`)

| Method | Description |
| --- | --- |
| `api.auth.hashPassword(plain)` | Computes salted SHA-256 hash using Web Crypto (with deterministic fallback). |
| `api.auth.getSession()` | Returns the active JWT-style 3-part session object, or `null`. |
| `api.auth.issueSession(user)` | Creates and stores a signed session token for `{ name, email, role }`. |
| `api.auth.logout()` | Clears the active session token. |

## Domain Resources

| Namespace | Methods |
| --- | --- |
| `api.jobs` | `list()`, `get(id)`, `create(job)`, `remove(id)` |
| `api.companies` | `list()`, `get(id)` |
| `api.applications` | `list()` |
| `api.interviews` | `list()` |
| `api.messages` | `list()` |
| `api.notifications` | `list()` |
| `api.admin` | `getMetrics()` — returns counts for users, employers, jobs, and open reports. |

## Declared REST Endpoints (`api.meta.endpoints`)

- `POST /api/auth/login`, `POST /api/auth/register`, `POST /api/auth/logout`
- `GET /api/jobs`, `POST /api/jobs`, `PUT /api/jobs/:id`, `DEL /api/jobs/:id`
- `GET /api/companies`
- `POST /api/applications`, `PATCH /api/applications/:id`
- `GET /api/interviews`, `POST /api/interviews`
- `GET /api/messages`, `POST /api/messages`
- `GET /api/notifications`
- `GET /api/admin/metrics`, `PATCH /api/admin/reports/:id`
