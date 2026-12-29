from __future__ import annotations

import logging
import os
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import DateTime, Float, Index, Integer, String, delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


ROOT = Path(__file__).resolve().parents[1]
DATABASE_URL = os.getenv("DATABASE_URL", "sqlite+aiosqlite:///./data/pulse.db")
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = "postgresql+asyncpg://" + DATABASE_URL.removeprefix("postgres://")
elif DATABASE_URL.startswith("postgresql://"):
    DATABASE_URL = "postgresql+asyncpg://" + DATABASE_URL.removeprefix("postgresql://")
if DATABASE_URL.startswith("sqlite"):
    Path("data").mkdir(exist_ok=True)

INGEST_TOKEN = os.getenv("PULSE_INGEST_TOKEN", "")
RETENTION_DAYS = max(1, int(os.getenv("PULSE_RETENTION_DAYS", "30")))
LOG = logging.getLogger("pulse.telemetry")


class Base(DeclarativeBase):
    pass


class RequestEvent(Base):
    __tablename__ = "request_events"
    __table_args__ = (
        Index("ix_request_events_time_service", "occurred_at", "service_name"),
        Index("ix_request_events_time_tenant", "occurred_at", "tenant_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    service_name: Mapped[str] = mapped_column(String(160), index=True)
    route_template: Mapped[str] = mapped_column(String(255), index=True)
    method: Mapped[str] = mapped_column(String(12))
    status_code: Mapped[int] = mapped_column(Integer, index=True)
    duration_ms: Mapped[float] = mapped_column(Float)
    tenant_id: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    source: Mapped[str] = mapped_column(String(40), default="fastapi-middleware")


class TelemetryIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    service: str = Field(min_length=1, max_length=160)
    route: str = Field(min_length=1, max_length=255)
    method: str = Field(min_length=1, max_length=12)
    status_code: int = Field(ge=100, le=599)
    duration_ms: float = Field(ge=0, le=86_400_000)
    tenant_id: str | None = Field(default=None, max_length=128)
    occurred_at: datetime | None = None

    @field_validator("service", "route", "method")
    @classmethod
    def non_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("must not be blank")
        return value

    @field_validator("occurred_at")
    @classmethod
    def utc_time(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)


class BatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    events: list[TelemetryIn] = Field(min_length=1, max_length=500)


engine_options = {"pool_pre_ping": True}
if DATABASE_URL.startswith("sqlite"):
    engine_options["connect_args"] = {"timeout": 30}
engine = create_async_engine(DATABASE_URL, **engine_options)
Session = async_sessionmaker(engine, expire_on_commit=False)


def utc_naive(value: datetime | None = None) -> datetime:
    value = value or datetime.now(timezone.utc)
    if value.tzinfo is None:
        return value
    return value.astimezone(timezone.utc).replace(tzinfo=None)


async def session_dependency():
    async with Session() as session:
        yield session


DbSession = Annotated[AsyncSession, Depends(session_dependency)]


def route_identity(request: Request) -> tuple[str, str]:
    """Resolve stable labels from a FastAPI route template, never a raw URL."""
    route = request.scope.get("route")
    route_template = getattr(route, "path", None)
    endpoint = getattr(route, "endpoint", None)
    explicit = request.headers.get("x-pulse-service")
    if explicit:
        service = explicit.strip()[:160]
    elif getattr(endpoint, "pulse_service", None):
        service = endpoint.pulse_service
    elif route_template:
        service = f"{request.method.upper()} {route_template}"[:160]
    else:
        service = f"Unmatched {request.method.upper()} route"
        route_template = "/unmatched"
    route_template = route_template or "/unmatched"
    return service, route_template[:255]


def should_capture(path: str) -> bool:
    if path in {"/", "/styles.css", "/app.js", "/live-dashboard.js", "/favicon.ico"}:
        return False
    if path.startswith(("/api/live/", "/api/health", "/api/telemetry/", "/docs", "/redoc", "/openapi.json")):
        return False
    return True


async def insert_event(event: TelemetryIn, source: str) -> str:
    event_id = str(uuid.uuid4())
    row = RequestEvent(
        id=event_id,
        occurred_at=utc_naive(event.occurred_at),
        service_name=event.service,
        route_template=event.route,
        method=event.method.upper(),
        status_code=event.status_code,
        duration_ms=event.duration_ms,
        tenant_id=event.tenant_id.strip()[:128] if event.tenant_id and event.tenant_id.strip() else None,
        source=source,
    )
    async with Session() as session:
        session.add(row)
        await session.commit()
    return event_id


@asynccontextmanager
async def lifespan(_: FastAPI):
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    cutoff = utc_naive(datetime.now(timezone.utc) - timedelta(days=RETENTION_DAYS))
    async with Session() as session:
        result = await session.execute(delete(RequestEvent).where(RequestEvent.occurred_at < cutoff))
        if result.rowcount:
            await session.commit()
            LOG.info("Purged %s telemetry rows older than %s days", result.rowcount, RETENTION_DAYS)
    if not INGEST_TOKEN:
        LOG.warning("PULSE_INGEST_TOKEN is unset; external telemetry ingestion is open")
    yield
    await engine.dispose()


app = FastAPI(title="PULSE Telemetry API", version="1.0.0", lifespan=lifespan)
origins = [item.strip() for item in os.getenv("PULSE_CORS_ORIGINS", "").split(",") if item.strip()]
if origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Tenant-ID", "X-Pulse-Service"],
    )


@app.middleware("http")
async def capture_real_requests(request: Request, call_next):
    started = time.perf_counter()
    status_code = 500
    response = None
    try:
        response = await call_next(request)
        status_code = response.status_code
        return response
    finally:
        path = request.url.path
        if should_capture(path):
            service, route = route_identity(request)
            event = TelemetryIn(
                service=service,
                route=route,
                method=request.method,
                status_code=status_code,
                duration_ms=round((time.perf_counter() - started) * 1000, 3),
                tenant_id=request.headers.get("x-tenant-id"),
            )
            try:
                await insert_event(event, "fastapi-middleware")
            except Exception:
                LOG.exception("Could not persist request telemetry")


def require_ingest_token(authorization: str | None = Header(default=None)) -> None:
    if INGEST_TOKEN and authorization != f"Bearer {INGEST_TOKEN}":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid ingestion token")


def percentile(values: list[float], q: float) -> float | None:
    if not values:
        return None
    values.sort()
    return round(values[min(len(values) - 1, max(0, int((len(values) - 1) * q)))], 3)


def event_json(row: RequestEvent) -> dict:
    return {
        "id": row.id,
        "occurred_at": row.occurred_at.replace(tzinfo=timezone.utc).isoformat(),
        "service": row.service_name,
        "route": row.route_template,
        "method": row.method,
        "status_code": row.status_code,
        "duration_ms": round(row.duration_ms, 3),
        "tenant_id": row.tenant_id,
        "source": row.source,
    }


@app.get("/api/health", name="health_check")
async def health_check(session: DbSession):
    await session.execute(select(1))
    return {"status": "ok", "database": "connected"}


@app.get("/api/live/overview", name="live_overview")
async def live_overview(
    session: DbSession,
    window_minutes: int = Query(default=60, ge=1, le=10080),
):
    cutoff = utc_naive(datetime.now(timezone.utc) - timedelta(minutes=window_minutes))
    base = select(RequestEvent).where(RequestEvent.occurred_at >= cutoff)
    rows = (await session.scalars(base.order_by(RequestEvent.occurred_at.desc()).limit(100_000))).all()
    durations = [float(row.duration_ms) for row in rows]
    total = len(rows)
    errors = sum(row.status_code >= 500 for row in rows)
    tenants = {row.tenant_id for row in rows if row.tenant_id}
    services = {row.service_name for row in rows}
    last_seen = rows[0].occurred_at if rows else None
    return {
        "mode": "live",
        "database": engine.url.get_backend_name(),
        "window_minutes": window_minutes,
        "window_start": cutoff.replace(tzinfo=timezone.utc).isoformat(),
        "requests": total,
        "errors_5xx": errors,
        "error_rate_pct": round(errors * 100 / total, 2) if total else 0,
        "avg_latency_ms": round(sum(durations) / total, 3) if total else None,
        "p50_latency_ms": percentile(durations, 0.50),
        "p95_latency_ms": percentile(durations, 0.95),
        "requests_per_second": round(total / (window_minutes * 60), 4),
        "services_seen": len(services),
        "tenants_seen": len(tenants),
        "last_seen": last_seen.replace(tzinfo=timezone.utc).isoformat() if last_seen else None,
        "cost": None,
        "energy_kwh": None,
        "cpu_ms": None,
        "capacity": None,
        "note": "Request counts, status codes, and response times are observed. Cost, energy, CPU, and capacity need separate infrastructure telemetry.",
    }


@app.get("/api/live/services", name="live_service_metrics")
async def live_services(
    session: DbSession,
    window_minutes: int = Query(default=60, ge=1, le=10080),
):
    cutoff = utc_naive(datetime.now(timezone.utc) - timedelta(minutes=window_minutes))
    stmt = select(RequestEvent).where(RequestEvent.occurred_at >= cutoff).order_by(RequestEvent.occurred_at.desc()).limit(100_000)
    rows = (await session.scalars(stmt)).all()
    grouped: dict[str, list[RequestEvent]] = {}
    for row in rows:
        grouped.setdefault(row.service_name, []).append(row)
    result = []
    for name, events in sorted(grouped.items(), key=lambda pair: (-len(pair[1]), pair[0])):
        times = [float(row.duration_ms) for row in events]
        errors = sum(row.status_code >= 500 for row in events)
        route_counts: dict[str, int] = {}
        for row in events:
            route_counts[row.route_template] = route_counts.get(row.route_template, 0) + 1
        result.append({
            "service": name,
            "requests": len(events),
            "errors_5xx": errors,
            "error_rate_pct": round(errors * 100 / len(events), 2),
            "avg_latency_ms": round(sum(times) / len(times), 3),
            "p95_latency_ms": percentile(times, 0.95),
            "routes": [{"route": path, "requests": count} for path, count in sorted(route_counts.items(), key=lambda item: -item[1])],
            "last_seen": events[0].occurred_at.replace(tzinfo=timezone.utc).isoformat(),
        })
    return {"window_minutes": window_minutes, "services": result}


@app.get("/api/live/tenants", name="live_tenant_metrics")
async def live_tenants(
    session: DbSession,
    window_minutes: int = Query(default=60, ge=1, le=10080),
):
    cutoff = utc_naive(datetime.now(timezone.utc) - timedelta(minutes=window_minutes))
    stmt = select(RequestEvent).where(RequestEvent.occurred_at >= cutoff, RequestEvent.tenant_id.is_not(None))
    rows = (await session.scalars(stmt.order_by(RequestEvent.occurred_at.desc()).limit(100_000))).all()
    grouped: dict[str, list[RequestEvent]] = {}
    for row in rows:
        grouped.setdefault(row.tenant_id or "", []).append(row)
    return {"window_minutes": window_minutes, "tenants": [
        {
            "id": tenant_id,
            "requests": len(events),
            "errors_5xx": sum(row.status_code >= 500 for row in events),
            "avg_latency_ms": round(sum(row.duration_ms for row in events) / len(events), 3),
            "last_seen": events[0].occurred_at.replace(tzinfo=timezone.utc).isoformat(),
        }
        for tenant_id, events in sorted(grouped.items(), key=lambda pair: (-len(pair[1]), pair[0]))
    ]}


@app.get("/api/live/requests", name="live_request_events")
async def live_requests(
    session: DbSession,
    window_minutes: int = Query(default=60, ge=1, le=10080),
    limit: int = Query(default=500, ge=1, le=5000),
):
    cutoff = utc_naive(datetime.now(timezone.utc) - timedelta(minutes=window_minutes))
    stmt = select(RequestEvent).where(RequestEvent.occurred_at >= cutoff).order_by(RequestEvent.occurred_at.desc()).limit(limit)
    rows = (await session.scalars(stmt)).all()
    return {"window_minutes": window_minutes, "requests": [event_json(row) for row in rows]}


@app.post("/api/telemetry/events", name="external_telemetry_ingest", dependencies=[Depends(require_ingest_token)])
async def ingest_one(event: TelemetryIn):
    event_id = await insert_event(event, "external-ingest")
    return {"accepted": 1, "ids": [event_id]}


@app.post("/api/telemetry/batch", name="external_telemetry_batch", dependencies=[Depends(require_ingest_token)])
async def ingest_batch(batch: BatchIn):
    ids = [str(uuid.uuid4()) for _ in batch.events]
    async with Session() as session:
        for event_id, event in zip(ids, batch.events):
            session.add(RequestEvent(
                id=event_id,
                occurred_at=utc_naive(event.occurred_at),
                service_name=event.service,
                route_template=event.route,
                method=event.method.upper(),
                status_code=event.status_code,
                duration_ms=event.duration_ms,
                tenant_id=event.tenant_id.strip()[:128] if event.tenant_id and event.tenant_id.strip() else None,
                source="external-ingest",
            ))
        await session.commit()
    return {"accepted": len(ids), "ids": ids}


@app.get("/api/demo/ping", name="demo_live_request")
async def demo_ping(request: Request):
    """A user-triggered, real HTTP request for verifying the live pipeline."""
    return {"ok": True, "message": "This response was observed by the FastAPI middleware.", "request_id": request.headers.get("x-request-id")}


@app.get("/api/live/timeseries", name="live_request_timeseries")
async def live_timeseries(
    session: DbSession,
    window_minutes: int = Query(default=60, ge=1, le=10080),
    buckets: int = Query(default=24, ge=6, le=96),
):
    cutoff = utc_naive(datetime.now(timezone.utc) - timedelta(minutes=window_minutes))
    rows = (await session.scalars(select(RequestEvent).where(RequestEvent.occurred_at >= cutoff).order_by(RequestEvent.occurred_at.asc()).limit(100_000))).all()
    span_seconds = window_minutes * 60
    result: dict[str, list[dict]] = {}
    for row in rows:
        idx = min(buckets - 1, max(0, int((row.occurred_at - cutoff).total_seconds() / span_seconds * buckets)))
        series = result.setdefault(row.service_name, [{"requests": 0, "errors_5xx": 0, "latency_ms_total": 0.0} for _ in range(buckets)])
        series[idx]["requests"] += 1
        series[idx]["errors_5xx"] += int(row.status_code >= 500)
        series[idx]["latency_ms_total"] += row.duration_ms
    return {"window_minutes": window_minutes, "buckets": buckets, "series": result}


@app.get("/", include_in_schema=False, name="frontend_shell")
async def frontend_index():
    return FileResponse(ROOT / "index.html")


@app.get("/styles.css", include_in_schema=False, name="frontend_styles")
async def frontend_styles():
    return FileResponse(ROOT / "styles.css", media_type="text/css")


@app.get("/app.js", include_in_schema=False, name="frontend_app")
async def frontend_app():
    return FileResponse(ROOT / "app.js", media_type="text/javascript")


@app.get("/live-dashboard.js", include_in_schema=False, name="frontend_live_adapter")
async def frontend_live_adapter():
    return FileResponse(ROOT / "live-dashboard.js", media_type="text/javascript")
