# ADR-002: Durable Hashed Timing Wheel, Cron Misfire Policies & Sleep Checkpoints

## Status
Accepted (Production Reference v3.0 · 2026-12-04)

## Context
Long-running enterprise financial workflows (subscription renewals, delayed settlement holds, escrow releases, reconciliation batch jobs) routinely sleep for minutes, hours, or days (`Workflow.Sleep(24h)`) or execute on recurring 5-field cron schedules (`*/5 * * * *`). Naive implementations using in-memory `Task.Delay` or volatile job queues fail in three critical ways:

1. **Sleep-Timer Reset on Worker SIGKILL**: When a pod restarts mid-sleep, naive workers either drop the timer entirely or reset the full sleep duration from zero, causing unbounded SLA drift.
2. **Misfire Thundering Herd After Outages**: When a worker cluster recovers from a 60-minute network outage, blindly firing every missed cron tick can trigger cascading downstream DB overload; conversely, silently dropping missed billing periods causes revenue leakage.
3. **Duplicate Firing on Replay**: Without deterministic idempotency keys per scheduled occurrence, replaying an event history fires delayed side effects twice.

## Architectural Decisions
1. **O(1) Hashed Timing Wheel Addressing (`DurableTimerEngine`)**:
   - Every scheduled timer deadline `fireAtUnix` is deterministically mapped to `(wheelSlot, wheelRound)` over a configurable power-of-two ring (`default = 64 slots`, `tick = 60s`):
     - `deltaTicks = max(0, (fireAtUnix - baseUnix) / tickSeconds)`
     - `wheelSlot = deltaTicks % wheelSlots`
     - `wheelRound = deltaTicks / wheelSlots`
   - Addressing is pure and deterministic across both the `.NET 10` kernel and the TypeScript Studio runtime.
2. **Crash-Proof Sleep Checkpoints in `ImmutableEventLog`**:
   - Scheduling a timer persists an immutable `TimerScheduled` checkpoint recording the absolute `fireAtUnix` wall-clock deadline keyed by `${workflowId}:timer:schedule:${timerId}`.
   - If a worker receives `SIGKILL` mid-sleep, the replacement worker hydrates `TimerCheckpointHydrated` from the log and computes exact `remainingSleepSeconds = max(0, originalFireAt - now)`, never resetting the deadline.
3. **Explicit Cron Misfire Catch-Up Policies**:
   - `SKIP`: Discards missed ticks outside the `5s` grace window (`TimerMisfireSkipped`), preventing burst overload for idempotent health/telemetry jobs.
   - `FIRE_ONCE`: Coalesces any number of missed ticks during an outage into exactly **1** execution of the latest due slot (ideal for cache warmers and materialized view refreshes).
   - `CATCH_UP`: Deterministically fires every missed tick in strict chronological order (bounded by `MaxCatchUpFires`), recording per-tick idempotency keys `${workflowId}:timer:cron:${timerId}:${tickUnix}` so billing and ledger settlement windows are never dropped.
4. **Zero-Duplicate Replay Guarantee**:
   - Re-evaluating an already-fired occurrence emits `TimerReplayed` (`ReplayedFromCheckpoint`) and increments `DuplicateFiresPrevented`, guaranteeing at-most-once side effects across arbitrary replays.

## Consequences
- Every timer schedule, SIGKILL hydration, misfire skip, and firing event participates in the same SHA-256 hash chain as Saga activities, giving auditors a single tamper-evident proof log.
- Operators select the exact operational trade-off (`SKIP` vs `FIRE_ONCE` vs `CATCH_UP`) explicitly per workflow contract instead of relying on implicit scheduler defaults.
