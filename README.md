# PULSE

**Every system has a heartbeat.** PULSE makes resource use in a synthetic multi-tenant SaaS system visible, measurable, and actionable.

This delivery is a dependency-free browser MVP. It runs locally from `index.html` and needs no installation, server, API key, network service, or GPU. The brief requested React/FastAPI/SQLite; those tools were unavailable in this environment, so this build uses browser JavaScript, Canvas, and local in-memory state. It does not claim to be that backend stack.

## Run on Windows

1. Open `index.html` in Chrome, Edge, or another modern browser. Double-clicking the file in File Explorer works.
2. Or from PowerShell in this folder, run `Start-Process .\index.html`.

The page loads `styles.css` and `app.js` beside the HTML. There are no external font or script requests. No server needs to be started.

## What works

- **Seeded ecosystem:** 100 tenants, 500 users, 5 services, 10 virtual instances, 3 database workloads, and 3,000 synthetic requests. Seed `48271` keeps generated values reproducible; the modeled hour uses a fixed time window.
- **Orbital Canvas topology:** a layered star field, constellation links, central gravity well, and request asteroids frame service branches and tenant leaves. The map stays data-driven. Hover for metrics, click a tenant for its profile, filter by tenant, service, modeled database, or AI inference, drag to pan, scroll or use controls to zoom, switch cost/energy/latency/efficiency coloring, pause, and change particle speed.
- **Waste intelligence:** duplicate-key reads, full-window low-use instances, low-efficiency tenants, and repeated requests. Findings show evidence, a proposed action, a confidence label, modeled impact, and a trade-off. Filters and inspect/simulate actions work.
- **Deterministic local command:** recognizes questions about the top tenant, repeated database requests, idle/overprovisioned resources, and optimization order. It does not call an LLM.
- **Optimization laboratory:** cache and request-dedup workloads execute repeatedly in the browser and record timing, cache hit/miss counts, or coalesced request counts. Right-sizing, idle-capacity, and scheduling are explicitly labeled simulation estimates. Each experiment can be applied to the displayed model or reverted. Multiple results remain in the session log.
- **Analytics:** CPU seconds are aggregated from generated timestamps into 24 actual time bins per service. The request heatmap, database query frequencies, service utilization, cost, and energy views use the same data.
- **Impact report:** updates from the current model and experiment log. `Generate report / PDF` opens the browser print dialog; choose **Save as PDF** there.
- **Keyboard and accessibility:** numbered navigation shortcuts `1`–`5`, `Space` to pause/resume, `Escape` to close the tenant drawer, labelled controls, visible focus, semantic buttons, and a reduced-motion toggle.

## Model and units

Each synthetic request has a tenant, service, fixed-window timestamp, CPU milliseconds, memory MB, latency milliseconds, query key, database ID, response bytes, and a duplicate marker. Every fourth request repeats the preceding request's tenant, service, database, and query key within 100 ms. Tenant request selection is weighted so the seeded enterprise cohort can generate more load. These are model inputs, not production traces.

- **CPU charge estimate:** `$0.000012 × CPU seconds`.
- **Allocated infrastructure charge estimate:** `$0.00075 × allocated vCPU × modeled hour`.
- **Energy estimate:** `0.0000181 kWh × CPU seconds` plus `0.065 kWh × allocated vCPU × modeled hour` (65 W per allocated vCPU for the modeled hour).
- **Latency:** mean generated request duration, in milliseconds.
- **Idle signal:** an instance whose generated CPU demand is below 24% of its allocation across the entire modeled hour. This intentionally small load against relatively large allocations surfaces consolidation opportunities.
- **Efficiency index:** a bounded synthetic tenant score derived from its generated CPU per request and request volume. It is not an ML anomaly score.

Cost and energy numbers are illustrative model estimates. They are not meter readings, vendor pricing, or verified carbon savings. Carbon conversion is deliberately omitted. The applied-scenario metric delta is a separate, conservative model assumption; it is not inferred as infrastructure savings from browser microbenchmark timing.

## Benchmark methodology

- The **cache** trial runs 12 repetitions of 1,200 deterministic hash workloads. Baseline computes each lookup; the trial uses a timestamp-based TTL-bounded `Map` cache. The UI records mean elapsed browser milliseconds, cache hits, and misses.
- The **deduplication** trial processes the timestamp-ordered 3,000-request stream. Baseline executes each deterministic hash workload; the trial skips identical tenant/query pairs that recur inside the configured millisecond window. It records elapsed milliseconds and skipped requests.
- These are actual browser-side CPU/Map measurements, not SQLite/database benchmarks. Browser scheduling, CPU speed, and other device activity affect elapsed time. They do not prove end-to-end service latency or financial savings.
- Latest observed run in the development browser: cache was 6.9% faster across the repeated workload; request deduplication was 83.3% slower on this small CPU task because Map bookkeeping exceeded the saved work. PULSE reports that regression and does not let it apply an assumed savings delta. Timings can differ by machine and run.
- Right-sizing, idle-capacity, and scheduling controls are modeled scenarios, not real infrastructure changes.

## Validation

PULSE runs 15 dependency-free model checks at startup and exposes the results through `window.PULSE.validation` / `window.PULSE.runChecks()`. The checks cover entity counts, unique request IDs, request foreign keys, positive resource values, tenant attribution conservation, intentional repeat-pair timing, insight evidence/trade-offs, positive model totals, and finite utilization. The footer reports the pass count.

## Known limits and next engineering steps

- No React/FastAPI/SQLAlchemy/SQLite service, REST API, WebSocket, persistence, Isolation Forest, server-side cache, or actual PDF-writing library is included. Browser print-to-PDF is the report export path.
- Experiments, applied scenarios, and generated data are in memory and reset on reload. The report uses the current browser-local session only.
- The generated dataset is a transparent demonstration, not a capacity plan. Replace model parameters with measured traces and a documented tariff before making infrastructure or sustainability decisions.
- A production extension should extract the deterministic simulator and detectors into a tested Python package/API, persist runs to SQLite, move real SQL benchmarks to SQLite, and connect the client through typed REST/WebSocket contracts. Replace chart and detector estimates with validated telemetry before making operational claims.

## File map

- `index.html` — all screens and semantic controls
- `styles.css` — responsive dark bioluminescent theme and print styling
- `app.js` — deterministic simulator, rendering, detection, local queries, experiments, reports, and startup checks
- `PLAN.md` — scope and milestone record
