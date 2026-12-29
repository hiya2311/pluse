# PULSE

**Every system has a heartbeat.** PULSE is a space-themed request observability dashboard backed by FastAPI and a persistent SQL database. Its normal view uses recorded HTTP request events; it no longer treats the seeded demo workload as production data.

## Start locally

### Python

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
$env:DATABASE_URL = "sqlite+aiosqlite:///./data/pulse.db"
$env:PULSE_INGEST_TOKEN = "local-development-token"
uvicorn backend.main:app --reload
```

Open <http://127.0.0.1:8000>. Request events persist to `data/pulse.db`. The **Record a real API request** button calls `/api/demo/ping`; FastAPI middleware measures and stores that actual local HTTP request. Other requests to API routes are recorded automatically.

Opening `index.html` directly still shows the clearly labelled offline preview. Use the FastAPI URL to see live mode.

### Docker Compose

1. Copy `.env.example` to `.env`.
2. Replace `POSTGRES_PASSWORD` and `PULSE_INGEST_TOKEN` with long random values.
3. Run `docker compose up --build -d`.
4. Open <http://localhost:8000>; check <http://localhost:8000/api/health>.

Compose runs the FastAPI app and PostgreSQL with a persistent named database volume and health checks. The Docker image runs as a non-root user. For a public deployment, terminate TLS at your host/proxy, set the two secrets, protect dashboard access at the proxy, and back up PostgreSQL.

## How real telemetry enters

- **Automatic FastAPI observation:** middleware records requests handled by routes in this app. A service label comes from a registered FastAPI route template (`GET /api/demo/ping`, for example), or from an explicitly supplied `X-Pulse-Service` header. Unmatched routes get a clear `Unmatched <METHOD> route` label; they are never rendered as `undefined`.
- **Tenant attribution:** pass a stable, non-sensitive `X-Tenant-ID` value. Without that header, PULSE reports no identified tenants; it does not guess identities from IP addresses.
- **Other services:** send their *measured* request metadata to the authenticated `POST /api/telemetry/events` endpoint, or batch up to 500 records at `POST /api/telemetry/batch`. Configure `PULSE_INGEST_TOKEN` and send `Authorization: Bearer <token>`. Payload fields are `service`, route template, HTTP `method`, `status_code`, measured `duration_ms`, optional `tenant_id`, and optional UTC `occurred_at`. Feed values from your real instrumentation; the endpoint does not generate sample data.
- Live API reads do not record themselves. Static UI files, `/`, health checks, docs, and telemetry ingestion endpoints are excluded from automatic capture to keep the event table about application traffic.

Useful read endpoints:

- `GET /api/live/overview?window_minutes=60`
- `GET /api/live/services?window_minutes=60`
- `GET /api/live/tenants?window_minutes=60`
- `GET /api/live/requests?window_minutes=60&limit=500`
- `GET /api/live/timeseries?window_minutes=60&buckets=24`
- `GET /api/health`
- Interactive API docs: `/docs`

The API writes one event per observed request. Rows older than `PULSE_RETENTION_DAYS` are pruned at startup (30 days by default). The service stores route templates rather than raw URLs, and it does not store request bodies, query strings, client IPs, or full headers.

## What the dashboard measures

- Request counts, throughput over the selected window, route/service labels, HTTP 5xx counts/rate, average and p50/p95 response time, and tenant IDs explicitly supplied by callers.
- Route nodes and service shares are derived from actual persisted events. Empty windows say **waiting for traffic** and show zero/unavailable values rather than generated rows.
- The ECG heartbeat is a scaled visualization of measured request throughput. Its peaks grow with observed p95 response time, and the panel marks slow responses and HTTP 5xx errors. With no events, the trace stays flat.
- Slow-route and server-error observations use documented thresholds on actual response times/status codes. They are not ML anomaly scores.
- The existing cache/dedup lab remains an isolated browser microbenchmark; it is not presented as a production database test.

HTTP request middleware cannot measure per-route CPU, memory, instance headroom, database query count, cloud bill, electricity use, or carbon emissions. Those are shown as unavailable. Add OpenTelemetry/host metrics, database instrumentation, cloud billing exports, and energy-source integrations before using those views operationally. Response time is server-observed middleware duration, not a client-side browser measurement.

## Implementation

- `backend/main.py` — FastAPI app, async SQLAlchemy database, request middleware, telemetry ingestion, aggregation endpoints, retention, health, and UI serving.
- `live-dashboard.js` — polls the live API and renders persisted real data into the existing PULSE screens. It leaves the old seeded UI as an explicit offline preview if the API is unreachable.
- `index.html`, `styles.css`, `app.js` — existing PULSE interface, space styling, and offline preview.
- `requirements.txt`, `Dockerfile`, `docker-compose.yml`, `.env.example` — Python dependencies and local/deployment container setup.

SQLite is the local default; PostgreSQL is the Docker Compose default. `DATABASE_URL` selects the SQLAlchemy backend. The first run creates the table and indexes. Before scaling a production deployment or changing the schema, add Alembic migrations, ingestion rate limits, API authentication/authorization, and managed database backups.