# CHRONICLE v3.0 // .NET 10 Durable Execution, Timers, Fencing Guard & Live PGlite PG17 Studio

> **Live Interactive Control Plane (Real PostgreSQL 17 WASM + 3D Durable DAG + Fencing Guard)**: https://tvt987.github.io/chronicle-durable-engine/

## Architecture Overview (v3.0)
Chronicle is a full-stack polyglot reference monorepo solving enterprise distributed workflow durability, dual-write elimination, cron misfire storm control, split-brain write fencing, and cache-stampede resilience:

1. **`.NET 10` Native-AOT-Ready Durable Kernel (`services/chronicle-kernel-dotnet/`)**:
   - **Strict Zero-Warning AOT Contract**: `<TreatWarningsAsErrors>true</TreatWarningsAsErrors>`, `<IsAotCompatible>true</IsAotCompatible>`, `<EnableTrimAnalyzer>true</EnableTrimAnalyzer>`, and `<EnableRequestDelegateGenerator>true</EnableRequestDelegateGenerator>` with classic `ChronicleKernel.sln`.
   - **Deterministic Crash-Replay Engine (`DurableSagaEngine`)**: Persists every activity boundary to an append-only SHA-256 hash-chained `ImmutableEventLog` keyed by idempotency tokens. Worker `SIGKILL` mid-flight replays completed steps with **0 duplicate side effects**.
   - **LIFO Saga Compensation + Transactional Outbox**: Non-retryable poison faults unwind committed steps in strict reverse order (`ReleaseInventory -> RefundLedger -> ReleaseFunds`) and write compensating events atomically to `OutboxMessage` (with retry tracking and Dead-Letter Queue quarantine).
   - **Cron & Durable Timer Wheel Scheduler (`DurableTimerEngine`, `POST /api/v1/timers/schedule-replay`)**: Deterministic O(1) 64-slot hashed timing wheel with explicit misfire catch-up policies (`SKIP`, `FIRE_ONCE`, `CATCH_UP`) and crash-proof sleep checkpoints surviving worker `SIGKILL`s with 0 duplicate fires.
   - **Cross-Region Active-Active Replication & Monotonic Epoch Fencing Guard (`FencingTokenEngine`, `POST /api/v1/cluster/fencing-guard`)**: Monotonically increasing epoch fencing tokens replicated across 3 active regions (`ap-southeast-1`, `us-east-1`, `eu-central-1`, majority quorum `>= 2/3`), hard-rejecting stale zombie worker writes with HTTP **`409 STALE_FENCING_TOKEN`**.
   - **`.NET 10 HybridCache` Stampede Shield**: Single-flight request coalescing + `[ImmutableObject(true)]` + `System.Text.Json` Source Generation (`ChronicleJsonContext`) + `ArrayBufferWriter<byte>` zero-copy buffer measurement.
   - **OpenAPI 3.1.0 Contract & ADRs**: Full spec at `openapi/openapi.yaml` (`version: 3.0.0`) plus `docs/ADR-001`, `docs/ADR-002`, and `docs/ADR-003`.

2. **Interactive Web Workbench (`web/chronicle-studio/`)**:
   - **Real PostgreSQL 17 in WebAssembly (`@electric-sql/pglite`)**: Boots a real in-browser Postgres 17 engine storing live `ledger_accounts`, `workflow_events` (`JSONB` + B-Tree indexes), `outbox_messages`, `durable_timers`, and `fencing_audit_log`, enabling live `EXPLAIN ANALYZE` and CTE/Window SQL queries.
   - **Three.js 3D Durable Pipeline Arena (`React.lazy` + `Suspense`)**: Real-time 3D visualization of forward commit streams, mid-flight `SIGKILL` crash states, deterministic cyan replay sweeps, LIFO amber rollback waves, and Outbox vault drops.
   - **Tab 05 // Durable Timers & Fencing Guard**: Interactive Zombie Worker Split-Brain Attack trigger proving `409 STALE_FENCING_TOKEN`, custom 64-slot SVG Hashed Timer Wheel, custom SVG Cross-Region Lease & Fencing Timeline chart, full `EN / VI` bilingual support across all 5 tabs, strict OWASP CSP, and 1-click SHA-256 Signed JSON Audit Export.

## Quick Verification
```bash
# .NET 10 Kernel xUnit Suite (68 tests, TreatWarningsAsErrors=true)
cd services/chronicle-kernel-dotnet && dotnet test ChronicleKernel.sln -c Release

# Web Workbench Vitest + Production Build (54+ tests)
cd web/chronicle-studio && npm ci && npm test && npm run build
```
