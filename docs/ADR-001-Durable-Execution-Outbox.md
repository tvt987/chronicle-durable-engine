# ADR-001: Durable Execution, Transactional Outbox & .NET 10 HybridCache

## Status
Accepted (Production Reference · 2026-12-04)

## Context
High-throughput retail and financial settlement pipelines cannot rely on distributed two-phase commit (2PC) across microservices, nor can they allow dual-write drift between PostgreSQL/SQL Server state commits and asynchronous Kafka/ServiceBus publications.

## Architectural Decisions
1. **Immutable Hash-Chained Event History**: Every activity boundary appends a monotonically sequenced, SHA-256 hash-chained `WorkflowEvent` keyed by deterministic `IdempotencyKey`.
2. **Deterministic Crash-Replay**: When a worker dies (`SIGKILL`) at step `K`, replacement workers hydrate committed steps `1..K-1` directly from the event store without re-running external side effects (`0` duplicate debits).
3. **LIFO Saga Compensation**: Non-retryable poison faults unwind committed reversible steps in strict LIFO order (`ReleaseInventory -> RefundLedger -> ReleaseFunds`) and emit an atomic compensating outbox message.
4. **.NET 10 Native AOT & HybridCache**: All wire DTOs use `[ImmutableObject(true)]` and `System.Text.Json` Source Generation (`ChronicleJsonContext`) with single-flight coalescing to prevent cache stampedes.
5. **Local-First Browser Postgres (`PGlite` WASM)**: The Studio executes real PostgreSQL 17 DDL, `JSONB` queries, and `EXPLAIN ANALYZE` in-browser for zero-mock inspection.
