using Chronicle.Core;
using Xunit;

namespace Chronicle.Tests;

public sealed class DurableTimerEngineTests
{
    // 2025-12-04 00:00:00 UTC (Thursday, exact minute boundary)
    private const long BaseUnix = 1764806400L;

    [Fact]
    public void ParseCronExpression_ParsesStepListsRangesAndSundaySeven()
    {
        var s1 = DurableTimerEngine.ParseCronExpression("*/5 * * * *");
        Assert.Equal(12, s1.Minutes.Count);
        Assert.Contains(0, s1.Minutes);
        Assert.Contains(55, s1.Minutes);

        var s2 = DurableTimerEngine.ParseCronExpression("0,15,30,45 9-17 * * 1-5");
        Assert.Equal([0, 15, 30, 45], s2.Minutes.Order().ToArray());
        Assert.Equal(9, s2.Hours.Count);
        Assert.DoesNotContain(0, s2.DaysOfWeek);

        var s3 = DurableTimerEngine.ParseCronExpression("0 0 1 1 7");
        Assert.Contains(0, s3.DaysOfWeek);
    }

    [Theory]
    [InlineData("")]
    [InlineData("*/5 * * *")]
    [InlineData("60 * * * *")]
    [InlineData("*/0 * * * *")]
    [InlineData("10-5 * * * *")]
    [InlineData("abc * * * *")]
    public void ParseCronExpression_RejectsMalformedCronSyntax(string badExpr)
    {
        Assert.Throws<ArgumentException>(() => DurableTimerEngine.ParseCronExpression(badExpr));
    }

    [Theory]
    [InlineData(0, 64, 0, 0)]
    [InlineData(300, 64, 5, 0)]
    [InlineData(3840, 64, 0, 1)]
    [InlineData(4140, 64, 5, 1)]
    [InlineData(7740, 64, 1, 2)]
    public void ComputeWheelPosition_MapsSlotAndRoundDeterministically(
        long offsetSeconds,
        int wheelSlots,
        int expectedSlot,
        int expectedRound)
    {
        var (slot, round) = DurableTimerEngine.ComputeWheelPosition(BaseUnix + offsetSeconds, BaseUnix, wheelSlots);
        Assert.Equal(expectedSlot, slot);
        Assert.Equal(expectedRound, round);
    }

    [Fact]
    public void MisfirePolicy_Skip_DiscardsStaleMissedTicksOutsideGraceWindow()
    {
        var log = new ImmutableEventLog();
        var engine = new DurableTimerEngine(log);

        // 22-minute outage on */5 cron -> ticks at +5m, +10m, +15m, +20m are all >5s stale
        var res = engine.ScheduleAndReplay(new TimerScheduleReplayRequest(
            WorkflowId: "WF-CRON-SKIP",
            TimerId: "TMR-SKIP",
            CronExpression: "*/5 * * * *",
            MisfirePolicy: MisfirePolicy.SKIP,
            ScheduledAtUnixSeconds: BaseUnix,
            SleepDurationSeconds: 300,
            OutageDurationSeconds: 1020,
            CurrentTimeUnixSeconds: BaseUnix + 1320,
            SimulateSigkillDuringSleep: true));

        Assert.Equal(4, res.DueOccurrencesCount);
        Assert.Equal(0, res.FiredCount);
        Assert.Equal(4, res.SkippedCount);
        Assert.True(res.CheckpointPreservedAcrossSigkill);
        Assert.True(res.HashChainValid);
        Assert.Equal(BaseUnix + 1500, res.NextFireUnixSeconds);
        Assert.All(res.Occurrences, o => Assert.Equal(TimerOutcome.SkippedMisfire, o.Outcome));
    }

    [Fact]
    public void MisfirePolicy_Skip_FiresLatestTickWhenInsideGraceWindow()
    {
        var log = new ImmutableEventLog();
        var engine = new DurableTimerEngine(log);

        // Evaluate at exactly +20m + 2s (within 5s grace window for +20m tick; +5m/+10m/+15m skipped)
        var res = engine.ScheduleAndReplay(new TimerScheduleReplayRequest(
            WorkflowId: "WF-CRON-SKIP-GRACE",
            TimerId: "TMR-GRACE",
            CronExpression: "*/5 * * * *",
            MisfirePolicy: MisfirePolicy.SKIP,
            ScheduledAtUnixSeconds: BaseUnix,
            SleepDurationSeconds: 300,
            OutageDurationSeconds: 902,
            CurrentTimeUnixSeconds: BaseUnix + 1202));

        Assert.Equal(4, res.DueOccurrencesCount);
        Assert.Equal(1, res.FiredCount);
        Assert.Equal(3, res.SkippedCount);
        Assert.Equal(TimerOutcome.Fired, res.Occurrences[^1].Outcome);
    }

    [Fact]
    public void MisfirePolicy_FireOnce_CoalescesAllMissedTicksIntoSingleExecution()
    {
        var log = new ImmutableEventLog();
        var engine = new DurableTimerEngine(log);

        // 25 minutes elapsed -> 5 due ticks (+5, +10, +15, +20, +25), FIRE_ONCE skips 4 and fires 1
        var res = engine.ScheduleAndReplay(new TimerScheduleReplayRequest(
            WorkflowId: "WF-CRON-ONCE",
            TimerId: "TMR-ONCE",
            CronExpression: "*/5 * * * *",
            MisfirePolicy: MisfirePolicy.FIRE_ONCE,
            ScheduledAtUnixSeconds: BaseUnix,
            SleepDurationSeconds: 300,
            OutageDurationSeconds: 1200,
            CurrentTimeUnixSeconds: BaseUnix + 1500));

        Assert.Equal(5, res.DueOccurrencesCount);
        Assert.Equal(1, res.FiredCount);
        Assert.Equal(4, res.SkippedCount);
        Assert.Equal(TimerOutcome.Fired, res.Occurrences[^1].Outcome);
        Assert.Equal(BaseUnix + 1500, res.Occurrences[^1].ScheduledUnixSeconds);
        Assert.True(res.HashChainValid);
    }

    [Fact]
    public void MisfirePolicy_CatchUp_FiresEveryMissedOccurrenceInStrictChronologicalOrder()
    {
        var log = new ImmutableEventLog();
        var engine = new DurableTimerEngine(log);

        var res = engine.ScheduleAndReplay(new TimerScheduleReplayRequest(
            WorkflowId: "WF-CRON-CATCHUP",
            TimerId: "TMR-CATCHUP",
            CronExpression: "*/5 * * * *",
            MisfirePolicy: MisfirePolicy.CATCH_UP,
            ScheduledAtUnixSeconds: BaseUnix,
            SleepDurationSeconds: 300,
            OutageDurationSeconds: 900,
            CurrentTimeUnixSeconds: BaseUnix + 1200));

        Assert.Equal(4, res.DueOccurrencesCount);
        Assert.Equal(4, res.FiredCount);
        Assert.Equal(0, res.SkippedCount);
        Assert.Equal(
            [BaseUnix + 300, BaseUnix + 600, BaseUnix + 900, BaseUnix + 1200],
            res.Occurrences.Select(o => o.ScheduledUnixSeconds).ToArray());
        Assert.All(res.Occurrences, o => Assert.Equal(TimerOutcome.Fired, o.Outcome));
        Assert.True(res.HashChainValid);
    }

    [Fact]
    public void ReplayingSameCronWindow_PreventsAllDuplicateFiresFromCheckpoint()
    {
        var log = new ImmutableEventLog();
        var engine = new DurableTimerEngine(log);

        var req = new TimerScheduleReplayRequest(
            WorkflowId: "WF-CRON-IDEM",
            TimerId: "TMR-IDEM",
            CronExpression: "*/5 * * * *",
            MisfirePolicy: MisfirePolicy.CATCH_UP,
            ScheduledAtUnixSeconds: BaseUnix,
            SleepDurationSeconds: 300,
            OutageDurationSeconds: 900,
            CurrentTimeUnixSeconds: BaseUnix + 1200);

        var first = engine.ScheduleAndReplay(req);
        Assert.Equal(4, first.FiredCount);
        Assert.Equal(0, first.DuplicateFiresPrevented);

        // Worker restarts again and replays same schedule window -> 0 duplicate fires!
        var second = engine.ScheduleAndReplay(req);
        Assert.Equal(0, second.FiredCount);
        Assert.Equal(4, second.ReplayedFromCheckpointCount);
        Assert.Equal(4, second.DuplicateFiresPrevented);
        Assert.All(second.Occurrences, o => Assert.Equal(TimerOutcome.ReplayedFromCheckpoint, o.Outcome));
        Assert.True(second.HashChainValid);
    }

    [Fact]
    public void OneShotDurableSleep_PreservesRemainingDeadlineAcrossWorkerSigkill()
    {
        var log = new ImmutableEventLog();
        var engine = new DurableTimerEngine(log);

        // Schedule a 600s durable sleep, worker crashes at +180s and reboots at +240s -> 360s left (NOT reset to 600s!)
        var midSleep = engine.ScheduleAndReplay(new TimerScheduleReplayRequest(
            WorkflowId: "WF-SLEEP-1",
            TimerId: "SLEEP-ESCROW",
            CronExpression: null,
            MisfirePolicy: MisfirePolicy.FIRE_ONCE,
            ScheduledAtUnixSeconds: BaseUnix,
            SleepDurationSeconds: 600,
            OutageDurationSeconds: 0,
            CurrentTimeUnixSeconds: BaseUnix + 240,
            SimulateSigkillDuringSleep: true));

        Assert.True(midSleep.CheckpointPreservedAcrossSigkill);
        Assert.Equal(0, midSleep.FiredCount);
        Assert.Equal(360, midSleep.RemainingSleepSeconds);
        Assert.Equal(BaseUnix + 600, midSleep.NextFireUnixSeconds);
        Assert.Single(midSleep.Occurrences);
        Assert.Equal(TimerOutcome.Sleeping, midSleep.Occurrences[0].Outcome);

        // Time advances to +600s -> fires exactly once
        var fired = engine.ScheduleAndReplay(new TimerScheduleReplayRequest(
            WorkflowId: "WF-SLEEP-1",
            TimerId: "SLEEP-ESCROW",
            CronExpression: null,
            ScheduledAtUnixSeconds: BaseUnix,
            SleepDurationSeconds: 600,
            CurrentTimeUnixSeconds: BaseUnix + 600));

        Assert.Equal(1, fired.FiredCount);
        Assert.Equal(0, fired.RemainingSleepSeconds);
        Assert.Equal(TimerOutcome.Fired, fired.Occurrences[0].Outcome);

        // Replay after firing -> 0 duplicate fires!
        var replay = engine.ScheduleAndReplay(new TimerScheduleReplayRequest(
            WorkflowId: "WF-SLEEP-1",
            TimerId: "SLEEP-ESCROW",
            CronExpression: null,
            ScheduledAtUnixSeconds: BaseUnix,
            SleepDurationSeconds: 600,
            CurrentTimeUnixSeconds: BaseUnix + 650));

        Assert.Equal(0, replay.FiredCount);
        Assert.Equal(1, replay.ReplayedFromCheckpointCount);
        Assert.Equal(1, replay.DuplicateFiresPrevented);
        Assert.True(replay.HashChainValid);
    }

    [Fact]
    public void CatchUpPolicy_RespectsMaxCatchUpFiresSafetyCap()
    {
        var log = new ImmutableEventLog();
        var engine = new DurableTimerEngine(log);

        // 2 hours of every-minute cron (120 ticks) capped at 10
        var res = engine.ScheduleAndReplay(new TimerScheduleReplayRequest(
            WorkflowId: "WF-CAP",
            TimerId: "TMR-CAP",
            CronExpression: "* * * * *",
            MisfirePolicy: MisfirePolicy.CATCH_UP,
            ScheduledAtUnixSeconds: BaseUnix,
            SleepDurationSeconds: 60,
            OutageDurationSeconds: 7200,
            CurrentTimeUnixSeconds: BaseUnix + 7200,
            MaxCatchUpFires: 10));

        Assert.Equal(10, res.DueOccurrencesCount);
        Assert.Equal(10, res.FiredCount);
    }

    [Fact]
    public void GetCheckpoints_ReturnsPersistedCheckpointStateForWorkflow()
    {
        var log = new ImmutableEventLog();
        var engine = new DurableTimerEngine(log);

        engine.ScheduleAndReplay(new TimerScheduleReplayRequest(
            WorkflowId: "WF-CKPT-LIST",
            TimerId: "TMR-A",
            CronExpression: "*/15 * * * *",
            ScheduledAtUnixSeconds: BaseUnix,
            SleepDurationSeconds: 900,
            OutageDurationSeconds: 0,
            CurrentTimeUnixSeconds: BaseUnix + 900));

        var checkpoints = engine.GetCheckpoints("WF-CKPT-LIST");
        Assert.Single(checkpoints);
        Assert.Equal("TMR-A", checkpoints[0].TimerId);
        Assert.True(checkpoints[0].Fired);
        Assert.Equal(15, checkpoints[0].WheelSlot);
    }

    [Fact]
    public void InvalidTimerArguments_ThrowArgumentOutOfRangeException()
    {
        var log = new ImmutableEventLog();
        var engine = new DurableTimerEngine(log);

        Assert.Throws<ArgumentOutOfRangeException>(() => engine.ScheduleAndReplay(new TimerScheduleReplayRequest(
            WorkflowId: "WF-BAD",
            TimerId: "T1",
            SleepDurationSeconds: -10)));

        Assert.Throws<ArgumentOutOfRangeException>(() => engine.ScheduleAndReplay(new TimerScheduleReplayRequest(
            WorkflowId: "WF-BAD",
            TimerId: "T1",
            WheelSlots: 2)));

        Assert.Throws<ArgumentOutOfRangeException>(() => engine.ScheduleAndReplay(new TimerScheduleReplayRequest(
            WorkflowId: "WF-BAD",
            TimerId: "T1",
            ScheduledAtUnixSeconds: BaseUnix,
            CurrentTimeUnixSeconds: BaseUnix - 60)));
    }
}
