# ADR-003: Cross-Region Active-Active Replication & Monotonic Epoch Fencing Tokens

## Status
Accepted (Production Reference v3.0 · 2026-12-04)

## Context
Distributed locks and leader leases (Redis Redlock, etcd leases, ZooKeeper ephemeral nodes) **cannot alone guarantee mutual exclusion** in asynchronous networks. As Martin Kleppmann demonstrated in *"How to do distributed locking"*:

1. Worker A in `ap-southeast-1` acquires a 10-second lease on partition `LEDGER-SHARD-01`.
2. Worker A enters a 15-second stop-the-world GC pause (or suffers an asymmetric network stall).
3. The coordinator expires Worker A's lease and elects Worker B in `us-east-1` as the new leader. Worker B commits a `$4,500.00` ledger settlement.
4. Worker A wakes from its pause, unaware that its lease expired, and sends its delayed write request to the ledger storage engine.

Without storage-layer fencing, both writes succeed — causing **split-brain ledger corruption and double-spending**.

## Architectural Decisions
1. **Strictly Monotonic Epoch Fencing Tokens (`FencingTokenEngine`)**:
   - Every new leader lease election atomically increments a strictly monotonic 64-bit `CurrentEpoch` (`1, 2, 3, ...`) stored per partition and persisted into `ImmutableEventLog` (`LeaderLeaseGranted`).
   - Same-leader lease renewals extend `LeaseExpiresAtUnixMs` without rotating the epoch; contested acquisitions while an active lease is unexpired are rejected (`409 LEASE_HELD_BY_ACTIVE_LEADER`).
2. **Storage-Layer Fencing Validation (`409 STALE_FENCING_TOKEN`)**:
   - Every ledger mutation (`POST /api/v1/cluster/fencing-guard` with `Action = COMMIT_LEDGER`) must present its `FencingToken`.
   - The storage guard enforces `submittedToken >= CurrentEpoch && submittedToken >= HighestCommittedToken`.
   - Any zombie worker presenting a stale token (`submittedToken < CurrentEpoch`) is **hard-rejected with HTTP `409 Conflict` (`STALE_FENCING_TOKEN`)**, incrementing `ZombieCommitsRejected` and writing a tamper-evident `ZombieCommitRejected` audit frame to the SHA-256 hash chain with **0 bytes of ledger mutation**.
3. **Cross-Region Active-Active Replication & Quorum Verification**:
   - Accepted epoch grants and fenced commits replicate their monotonic watermark across three active-active regions (`ap-southeast-1`, `us-east-1`, `eu-central-1`), validating strict majority quorum (`>= 2/3` regions synchronized at `CurrentEpoch`) before confirming commit finality.
4. **Idempotent Leader Retries**:
   - Even for the legitimate active leader holding the latest epoch, per-partition `IdempotencyKey` tracking ensures network retries never apply the same settlement delta twice.

## Consequences
- Eliminates split-brain double-spends even under arbitrary process pauses, clock skew, or cross-region failovers.
- Produces an inspectable `LeaseTimeline` and `RegionReplicationStates` audit trail surfaced directly in Chronicle Studio Tab 05 and exportable as a signed JSON audit dossier.
