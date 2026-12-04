# CHRONICLE // .NET 10 Durable Execution, HybridCache & Live PGlite WASM Studio

> **Live Interactive Control Plane (Real PostgreSQL 17 WASM + 3D Durable DAG)**: https://tvt987.github.io/chronicle-durable-engine/

## Architecture Overview
Chronicle is a full-stack polyglot reference monorepo solving enterprise distributed workflow durability, dual-write elimination, and cache-stampede resilience:

1. **`.NET 10` Native-AOT-Ready Durable Kernel (`services/chronicle-kernel-dotnet/`)**:
   - **Deterministic Crash-Replay Engine (`DurableSagaEngine`)**: Persists every activity boundary to an append-only SHA-256 hash-chained `ImmutableEventLog` keyed by idempotency tokens. Worker `SIGKILL` mid-flight replays completed steps with **0 duplicate side effects**.
   - **LIFO Saga Compensation + Transactional Outbox**: Non-retryable poison faults unwind committed steps in strict reverse order (`ReleaseInventory -> RefundLedger -> ReleaseFunds`) and write compensating events atomically to `OutboxMessage` (with retry tracking and Dead-Letter Queue quarantine).
   - **`.NET 10 HybridCache` Stampede Shield**: Single-flight request coalescing + `[ImmutableObject(true)]` + `System.Text.Json` Source Generation (`ChronicleJsonContext`) + `ArrayBufferWriter<byte>` zero-copy buffer measurement.
2. **Interactive Web Workbench (`web/chronicle-studio/`)**:
   - **Real PostgreSQL 17 in WebAssembly (`@electric-sql/pglite`)**: Boots a real in-browser Postgres engine storing live `ledger_accounts`, `workflow_events` (`JSONB` + B-Tree indexes), and `outbox_messages`, enabling real `EXPLAIN ANALYZE` and CTE/Window SQL queries.
   - **Three.js 3D Durable Pipeline Arena**: Real-time 3D visualization of forward commit streams, mid-flight `SIGKILL` crash states, deterministic cyan replay sweeps, LIFO amber rollback waves, and Outbox vault drops.

## Quick Verification
```bash
# .NET 10 Kernel xUnit Suite
cd services/chronicle-kernel-dotnet && dotnet test ChronicleKernel.sln -c Release

# Web Workbench Vitest + Production Build
cd web/chronicle-studio && npm ci && npm test && npm run build
```
