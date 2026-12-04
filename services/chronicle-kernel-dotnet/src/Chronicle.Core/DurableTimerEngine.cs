using System.Globalization;

namespace Chronicle.Core;

public sealed record ParsedCronSchedule(
    string Expression,
    HashSet<int> Minutes,
    HashSet<int> Hours,
    HashSet<int> DaysOfMonth,
    HashSet<int> Months,
    HashSet<int> DaysOfWeek);

/// <summary>
/// Deterministic Cron &amp; Hashed Timing Wheel scheduler with misfire catch-up policies
/// (SKIP, FIRE_ONCE, CATCH_UP) and crash-proof sleep checkpoints persisted in ImmutableEventLog.
/// </summary>
public sealed class DurableTimerEngine
{
    public const int DefaultGraceWindowSeconds = 5;

    private readonly ImmutableEventLog _log;
    private readonly object _gate = new();
    private readonly Dictionary<string, TimerCheckpointState> _checkpoints = new(StringComparer.Ordinal);
    private readonly HashSet<string> _firedOccurrenceKeys = new(StringComparer.Ordinal);

    public DurableTimerEngine(ImmutableEventLog log)
    {
        _log = log;
    }

    public static ParsedCronSchedule ParseCronExpression(string expression)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(expression);
        var fields = expression.Trim().Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (fields.Length != 5)
        {
            throw new ArgumentException(
                $"Cron expression '{expression}' must contain exactly 5 space-separated fields (min hour dom month dow).",
                nameof(expression));
        }

        return new ParsedCronSchedule(
            Expression: string.Join(' ', fields),
            Minutes: ParseCronField(fields[0], 0, 59, "minute"),
            Hours: ParseCronField(fields[1], 0, 23, "hour"),
            DaysOfMonth: ParseCronField(fields[2], 1, 31, "day-of-month"),
            Months: ParseCronField(fields[3], 1, 12, "month"),
            DaysOfWeek: ParseCronField(fields[4], 0, 6, "day-of-week", allowSevenAsSunday: true));
    }

    public static bool MatchesCron(ParsedCronSchedule schedule, DateTimeOffset utc)
    {
        var dow = (int)utc.DayOfWeek;
        return schedule.Minutes.Contains(utc.Minute)
            && schedule.Hours.Contains(utc.Hour)
            && schedule.DaysOfMonth.Contains(utc.Day)
            && schedule.Months.Contains(utc.Month)
            && schedule.DaysOfWeek.Contains(dow);
    }

    public static (int Slot, int Round) ComputeWheelPosition(
        long fireAtUnixSeconds,
        long baseUnixSeconds,
        int wheelSlots = 64,
        int tickSeconds = 60)
    {
        if (wheelSlots < 4)
        {
            throw new ArgumentOutOfRangeException(nameof(wheelSlots), "WheelSlots must be >= 4.");
        }
        if (tickSeconds <= 0)
        {
            throw new ArgumentOutOfRangeException(nameof(tickSeconds), "tickSeconds must be positive.");
        }

        var deltaTicks = Math.Max(0L, (fireAtUnixSeconds - baseUnixSeconds) / tickSeconds);
        var slot = (int)(deltaTicks % wheelSlots);
        var round = (int)(deltaTicks / wheelSlots);
        return (slot, round);
    }

    public static IReadOnlyList<long> EnumerateCronOccurrences(
        ParsedCronSchedule schedule,
        long fromExclusiveUnixSeconds,
        long toInclusiveUnixSeconds,
        int maxOccurrences = 512)
    {
        if (toInclusiveUnixSeconds <= fromExclusiveUnixSeconds)
        {
            return [];
        }

        var results = new List<long>();
        // Align to next whole minute strictly greater than fromExclusiveUnixSeconds
        var startMinuteUnix = ((fromExclusiveUnixSeconds / 60) + 1) * 60;
        var cap = Math.Clamp(maxOccurrences, 1, 2048);

        for (var ts = startMinuteUnix; ts <= toInclusiveUnixSeconds && results.Count < cap; ts += 60)
        {
            var utc = DateTimeOffset.FromUnixTimeSeconds(ts);
            if (MatchesCron(schedule, utc))
            {
                results.Add(ts);
            }
        }

        return results;
    }

    public static long FindNextCronOccurrence(ParsedCronSchedule schedule, long afterUnixSeconds)
    {
        var startMinuteUnix = ((afterUnixSeconds / 60) + 1) * 60;
        // Scan up to 366 days of minutes as a bounded safety ceiling
        const int maxMinutes = 366 * 24 * 60;
        for (var i = 0; i < maxMinutes; i++)
        {
            var ts = startMinuteUnix + (i * 60L);
            if (MatchesCron(schedule, DateTimeOffset.FromUnixTimeSeconds(ts)))
            {
                return ts;
            }
        }

        throw new InvalidOperationException($"No cron match found within 366 days for '{schedule.Expression}'.");
    }

    public IReadOnlyList<TimerCheckpointState> GetCheckpoints(string workflowId)
    {
        lock (_gate)
        {
            return _checkpoints.Values
                .Where(c => string.Equals(c.WorkflowId, workflowId, StringComparison.Ordinal))
                .OrderBy(c => c.FireAtUnixSeconds)
                .ToList();
        }
    }

    public TimerScheduleReplayResult ScheduleAndReplay(TimerScheduleReplayRequest request)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(request.WorkflowId);
        ArgumentException.ThrowIfNullOrWhiteSpace(request.TimerId);

        if (request.SleepDurationSeconds < 0)
        {
            throw new ArgumentOutOfRangeException(nameof(request), "SleepDurationSeconds cannot be negative.");
        }
        if (request.OutageDurationSeconds < 0)
        {
            throw new ArgumentOutOfRangeException(nameof(request), "OutageDurationSeconds cannot be negative.");
        }
        if (request.WheelSlots is < 4 or > 512)
        {
            throw new ArgumentOutOfRangeException(nameof(request), "WheelSlots must be between 4 and 512.");
        }

        ParsedCronSchedule? cron = null;
        if (!string.IsNullOrWhiteSpace(request.CronExpression))
        {
            cron = ParseCronExpression(request.CronExpression);
        }

        var evaluatedAt = request.CurrentTimeUnixSeconds ??
            (request.ScheduledAtUnixSeconds + request.SleepDurationSeconds + request.OutageDurationSeconds);
        if (evaluatedAt < request.ScheduledAtUnixSeconds)
        {
            throw new ArgumentOutOfRangeException(
                nameof(request),
                "CurrentTimeUnixSeconds cannot precede ScheduledAtUnixSeconds.");
        }

        lock (_gate)
        {
            var checkpointKey = $"{request.WorkflowId}:{request.TimerId}";
            var isExistingCheckpoint = _checkpoints.TryGetValue(checkpointKey, out var checkpoint);

            if (!isExistingCheckpoint)
            {
                var fireAt = request.ScheduledAtUnixSeconds + request.SleepDurationSeconds;
                var (slot, round) = ComputeWheelPosition(fireAt, request.ScheduledAtUnixSeconds, request.WheelSlots);
                checkpoint = new TimerCheckpointState(
                    WorkflowId: request.WorkflowId,
                    TimerId: request.TimerId,
                    CronExpression: cron?.Expression,
                    ScheduledAtUnixSeconds: request.ScheduledAtUnixSeconds,
                    FireAtUnixSeconds: fireAt,
                    WheelSlot: slot,
                    WheelRound: round,
                    Fired: false,
                    FiredAtUnixSeconds: null);
                _checkpoints[checkpointKey] = checkpoint;

                _log.Append(
                    request.WorkflowId,
                    "TimerScheduled",
                    request.TimerId,
                    "SCHEDULED",
                    $"{request.WorkflowId}:timer:schedule:{request.TimerId}",
                    $"{{\"timerId\":\"{request.TimerId}\",\"fireAtUnix\":{fireAt},\"wheelSlot\":{slot},\"wheelRound\":{round},\"policy\":\"{request.MisfirePolicy}\"}}");
            }

            var activeCheckpoint = checkpoint!;
            var checkpointPreserved = false;

            if (request.SimulateSigkillDuringSleep || isExistingCheckpoint)
            {
                var existingCount = _log.GetWorkflowEvents(request.WorkflowId).Count;
                if (request.SimulateSigkillDuringSleep && !isExistingCheckpoint)
                {
                    _log.Append(
                        request.WorkflowId,
                        "WorkerCrashed",
                        request.TimerId,
                        "SIGKILL_DURING_SLEEP",
                        $"{request.WorkflowId}:timer:sigkill:{request.TimerId}:{existingCount}",
                        $"{{\"timerId\":\"{request.TimerId}\",\"outageSec\":{request.OutageDurationSeconds},\"preservedFireAt\":{activeCheckpoint.FireAtUnixSeconds}}}");
                }

                _log.Append(
                    request.WorkflowId,
                    "TimerCheckpointHydrated",
                    request.TimerId,
                    "CHECKPOINT_RESTORED",
                    $"{request.WorkflowId}:timer:hydrate:{request.TimerId}:{evaluatedAt}",
                    $"{{\"timerId\":\"{request.TimerId}\",\"originalFireAt\":{activeCheckpoint.FireAtUnixSeconds},\"wheelSlot\":{activeCheckpoint.WheelSlot}}}");
                checkpointPreserved = true;
            }

            var occurrences = new List<TimerWheelOccurrence>();
            var firedCount = 0;
            var skippedCount = 0;
            var replayedCount = 0;
            var duplicateFiresPrevented = 0;
            long remainingSleepSeconds = Math.Max(0L, activeCheckpoint.FireAtUnixSeconds - evaluatedAt);

            if (cron is null)
            {
                // Pure durable sleep timer (one-shot checkpoint)
                var occKey = $"{request.WorkflowId}:timer:fire:{request.TimerId}:0";
                if (evaluatedAt < activeCheckpoint.FireAtUnixSeconds)
                {
                    occurrences.Add(new TimerWheelOccurrence(
                        OccurrenceIndex: 0,
                        ScheduledUnixSeconds: activeCheckpoint.FireAtUnixSeconds,
                        WheelSlot: activeCheckpoint.WheelSlot,
                        WheelRound: activeCheckpoint.WheelRound,
                        Outcome: TimerOutcome.Sleeping,
                        IdempotencyKey: occKey));
                }
                else if (_firedOccurrenceKeys.Contains(occKey))
                {
                    replayedCount++;
                    duplicateFiresPrevented++;
                    occurrences.Add(new TimerWheelOccurrence(
                        OccurrenceIndex: 0,
                        ScheduledUnixSeconds: activeCheckpoint.FireAtUnixSeconds,
                        WheelSlot: activeCheckpoint.WheelSlot,
                        WheelRound: activeCheckpoint.WheelRound,
                        Outcome: TimerOutcome.ReplayedFromCheckpoint,
                        IdempotencyKey: occKey));

                    _log.Append(
                        request.WorkflowId,
                        "TimerReplayed",
                        request.TimerId,
                        "REPLAYED_FROM_CHECKPOINT",
                        $"{occKey}:replay:{evaluatedAt}",
                        $"{{\"timerId\":\"{request.TimerId}\",\"duplicatePrevented\":true}}");
                }
                else
                {
                    _firedOccurrenceKeys.Add(occKey);
                    firedCount++;
                    _checkpoints[checkpointKey] = activeCheckpoint with
                    {
                        Fired = true,
                        FiredAtUnixSeconds = evaluatedAt
                    };
                    occurrences.Add(new TimerWheelOccurrence(
                        OccurrenceIndex: 0,
                        ScheduledUnixSeconds: activeCheckpoint.FireAtUnixSeconds,
                        WheelSlot: activeCheckpoint.WheelSlot,
                        WheelRound: activeCheckpoint.WheelRound,
                        Outcome: TimerOutcome.Fired,
                        IdempotencyKey: occKey));

                    _log.Append(
                        request.WorkflowId,
                        "TimerFired",
                        request.TimerId,
                        "FIRED",
                        occKey,
                        $"{{\"timerId\":\"{request.TimerId}\",\"fireAtUnix\":{activeCheckpoint.FireAtUnixSeconds},\"evaluatedAtUnix\":{evaluatedAt}}}");
                }

                return new TimerScheduleReplayResult(
                    WorkflowId: request.WorkflowId,
                    TimerId: request.TimerId,
                    CronExpression: null,
                    MisfirePolicy: request.MisfirePolicy,
                    WheelSlots: request.WheelSlots,
                    EvaluatedAtUnixSeconds: evaluatedAt,
                    CheckpointPreservedAcrossSigkill: checkpointPreserved,
                    DueOccurrencesCount: evaluatedAt >= activeCheckpoint.FireAtUnixSeconds ? 1 : 0,
                    FiredCount: firedCount,
                    SkippedCount: skippedCount,
                    ReplayedFromCheckpointCount: replayedCount,
                    DuplicateFiresPrevented: duplicateFiresPrevented,
                    RemainingSleepSeconds: remainingSleepSeconds,
                    NextFireUnixSeconds: evaluatedAt < activeCheckpoint.FireAtUnixSeconds ? activeCheckpoint.FireAtUnixSeconds : 0,
                    Occurrences: occurrences,
                    HashChainValid: _log.VerifyHashChain(),
                    Events: _log.GetWorkflowEvents(request.WorkflowId));
            }

            // Cron schedule evaluation with Misfire Catch-Up Policies
            var maxCatchUp = Math.Clamp(request.MaxCatchUpFires, 1, 1024);
            var dueTicks = EnumerateCronOccurrences(cron, activeCheckpoint.ScheduledAtUnixSeconds, evaluatedAt, maxCatchUp);

            for (var idx = 0; idx < dueTicks.Count; idx++)
            {
                var tickUnix = dueTicks[idx];
                var (slot, round) = ComputeWheelPosition(tickUnix, activeCheckpoint.ScheduledAtUnixSeconds, request.WheelSlots);
                var occKey = $"{request.WorkflowId}:timer:cron:{request.TimerId}:{tickUnix}";
                var isLastDue = idx == dueTicks.Count - 1;
                var isWithinGrace = (evaluatedAt - tickUnix) <= DefaultGraceWindowSeconds;

                bool shouldFire = request.MisfirePolicy switch
                {
                    MisfirePolicy.SKIP => isWithinGrace,
                    MisfirePolicy.FIRE_ONCE => isLastDue,
                    MisfirePolicy.CATCH_UP => true,
                    _ => false
                };

                if (!shouldFire)
                {
                    skippedCount++;
                    occurrences.Add(new TimerWheelOccurrence(
                        OccurrenceIndex: idx,
                        ScheduledUnixSeconds: tickUnix,
                        WheelSlot: slot,
                        WheelRound: round,
                        Outcome: TimerOutcome.SkippedMisfire,
                        IdempotencyKey: occKey));

                    _log.Append(
                        request.WorkflowId,
                        "TimerMisfireSkipped",
                        request.TimerId,
                        "SKIPPED_MISFIRE",
                        $"{occKey}:skip:{request.MisfirePolicy}",
                        $"{{\"policy\":\"{request.MisfirePolicy}\",\"scheduledUnix\":{tickUnix},\"wheelSlot\":{slot}}}");
                    continue;
                }

                if (_firedOccurrenceKeys.Contains(occKey))
                {
                    replayedCount++;
                    duplicateFiresPrevented++;
                    occurrences.Add(new TimerWheelOccurrence(
                        OccurrenceIndex: idx,
                        ScheduledUnixSeconds: tickUnix,
                        WheelSlot: slot,
                        WheelRound: round,
                        Outcome: TimerOutcome.ReplayedFromCheckpoint,
                        IdempotencyKey: occKey));

                    _log.Append(
                        request.WorkflowId,
                        "TimerReplayed",
                        request.TimerId,
                        "REPLAYED_FROM_CHECKPOINT",
                        $"{occKey}:replay:{evaluatedAt}",
                        $"{{\"scheduledUnix\":{tickUnix},\"wheelSlot\":{slot},\"duplicatePrevented\":true}}");
                }
                else
                {
                    _firedOccurrenceKeys.Add(occKey);
                    firedCount++;
                    occurrences.Add(new TimerWheelOccurrence(
                        OccurrenceIndex: idx,
                        ScheduledUnixSeconds: tickUnix,
                        WheelSlot: slot,
                        WheelRound: round,
                        Outcome: TimerOutcome.Fired,
                        IdempotencyKey: occKey));

                    _log.Append(
                        request.WorkflowId,
                        "TimerFired",
                        request.TimerId,
                        "FIRED",
                        occKey,
                        $"{{\"policy\":\"{request.MisfirePolicy}\",\"scheduledUnix\":{tickUnix},\"wheelSlot\":{slot},\"wheelRound\":{round}}}");
                }
            }

            if (firedCount > 0)
            {
                _checkpoints[checkpointKey] = activeCheckpoint with
                {
                    Fired = true,
                    FiredAtUnixSeconds = evaluatedAt
                };
            }

            var nextFire = FindNextCronOccurrence(cron, evaluatedAt);
            return new TimerScheduleReplayResult(
                WorkflowId: request.WorkflowId,
                TimerId: request.TimerId,
                CronExpression: cron.Expression,
                MisfirePolicy: request.MisfirePolicy,
                WheelSlots: request.WheelSlots,
                EvaluatedAtUnixSeconds: evaluatedAt,
                CheckpointPreservedAcrossSigkill: checkpointPreserved,
                DueOccurrencesCount: dueTicks.Count,
                FiredCount: firedCount,
                SkippedCount: skippedCount,
                ReplayedFromCheckpointCount: replayedCount,
                DuplicateFiresPrevented: duplicateFiresPrevented,
                RemainingSleepSeconds: dueTicks.Count == 0 ? Math.Max(0L, nextFire - evaluatedAt) : 0L,
                NextFireUnixSeconds: nextFire,
                Occurrences: occurrences,
                HashChainValid: _log.VerifyHashChain(),
                Events: _log.GetWorkflowEvents(request.WorkflowId));
        }
    }

    private static HashSet<int> ParseCronField(
        string token,
        int min,
        int max,
        string fieldName,
        bool allowSevenAsSunday = false)
    {
        var values = new HashSet<int>();
        var parts = token.Split(',', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length == 0)
        {
            throw new ArgumentException($"Empty cron field '{fieldName}'.");
        }

        foreach (var rawPart in parts)
        {
            var stepSplit = rawPart.Split('/');
            if (stepSplit.Length > 2)
            {
                throw new ArgumentException($"Invalid step syntax '{rawPart}' in cron field '{fieldName}'.");
            }

            var step = 1;
            if (stepSplit.Length == 2)
            {
                if (!int.TryParse(stepSplit[1], NumberStyles.None, CultureInfo.InvariantCulture, out step) || step <= 0)
                {
                    throw new ArgumentException($"Invalid step value '{stepSplit[1]}' in cron field '{fieldName}'.");
                }
            }

            var rangePart = stepSplit[0];
            int rangeStart;
            int rangeEnd;

            if (rangePart == "*")
            {
                rangeStart = min;
                rangeEnd = max;
            }
            else if (rangePart.Contains('-', StringComparison.Ordinal))
            {
                var bounds = rangePart.Split('-');
                if (bounds.Length != 2
                    || !int.TryParse(bounds[0], NumberStyles.None, CultureInfo.InvariantCulture, out rangeStart)
                    || !int.TryParse(bounds[1], NumberStyles.None, CultureInfo.InvariantCulture, out rangeEnd))
                {
                    throw new ArgumentException($"Invalid range '{rangePart}' in cron field '{fieldName}'.");
                }

                if (allowSevenAsSunday && rangeEnd == 7) rangeEnd = 6;
                if (rangeStart < min || rangeEnd > max || rangeStart > rangeEnd)
                {
                    throw new ArgumentException($"Range '{rangePart}' out of bounds [{min}..{max}] in '{fieldName}'.");
                }
            }
            else
            {
                if (!int.TryParse(rangePart, NumberStyles.None, CultureInfo.InvariantCulture, out var single))
                {
                    throw new ArgumentException($"Invalid number '{rangePart}' in cron field '{fieldName}'.");
                }
                if (allowSevenAsSunday && single == 7) single = 0;
                if (single < min || single > max)
                {
                    throw new ArgumentException($"Value {single} out of bounds [{min}..{max}] in '{fieldName}'.");
                }
                rangeStart = single;
                rangeEnd = stepSplit.Length == 2 ? max : single;
            }

            for (var v = rangeStart; v <= rangeEnd; v += step)
            {
                values.Add(v);
            }
        }

        if (values.Count == 0)
        {
            throw new ArgumentException($"Cron field '{fieldName}' produced no valid values.");
        }

        return values;
    }
}
