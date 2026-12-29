# PULSE full-stack implementation plan

## Goal

Keep the existing space-themed dashboard while replacing simulated production claims with persisted HTTP telemetry from a FastAPI service and SQL database.

## Architecture

- FastAPI serves the existing HTML/CSS/JS and live JSON API from one origin.
- Async SQLAlchemy persists each real app request in SQLite locally or PostgreSQL in Docker Compose.
- Middleware labels events from route templates or explicit service headers; optional tenant IDs come only from `X-Tenant-ID`.
- A browser adapter polls aggregate, service, tenant, request, and time-series endpoints and renders the existing UI with real records.
- If the backend is unavailable, the UI marks the seeded local experience as preview mode. If the backend is online with zero records, it shows an empty live window rather than demo values.

## Delivered

- [x] FastAPI health, live aggregation, route/service/tenant/request/time-series endpoints, single/batch external telemetry ingestion, retention cleanup.
- [x] SQLite/PostgreSQL SQLAlchemy models and indexes.
- [x] Live UI adapter, explicit live/preview states, actual route labels, and unavailable labels for uninstrumented metrics.
- [x] Dockerfile and PostgreSQL Docker Compose stack.
- [x] Deployment, integration, privacy, and measurement-boundary documentation.

## Measurement limits

Middleware supplies observed route, method, status and response time. It does not supply CPU, memory, database operations, provider charges, energy or carbon. Connect those sources before rendering such values. The project has not been deployed to a public host, and an empty database will remain empty until instrumented traffic arrives.