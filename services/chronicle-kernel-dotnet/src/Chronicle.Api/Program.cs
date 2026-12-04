using Chronicle.Core;

var builder = WebApplication.CreateSlimBuilder(args);
builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.TypeInfoResolverChain.Insert(0, ChronicleJsonContext.Default);
});

builder.Services.AddSingleton<ImmutableEventLog>();
builder.Services.AddSingleton<DurableSagaEngine>();
builder.Services.AddSingleton<HybridCacheStampedeShield>();
builder.Services.AddSingleton<DurableTimerEngine>();
builder.Services.AddSingleton<FencingTokenEngine>();

var app = builder.Build();

app.MapGet("/health", (ImmutableEventLog log) =>
{
    var pending = log.GetOutboxMessages().Count(m => m.State == OutboxState.Pending);
    return Results.Ok(new HealthStatusResponse(
        Service: "chronicle-durable-kernel",
        Runtime: ".NET 10 Native-AOT Ready",
        AotSourceGenEnabled: true,
        TotalEvents: log.GetAllEvents().Count,
        PendingOutbox: pending,
        EventChainIntact: log.VerifyHashChain(),
        Version: "3.0.0"));
});

app.MapPost("/api/v1/workflows/execute", (SettlementRequest req, DurableSagaEngine engine) =>
{
    if (string.IsNullOrWhiteSpace(req.WorkflowId) || req.AmountCents <= 0)
    {
        return Results.Problem(
            title: "Invalid settlement workflow request",
            detail: "WorkflowId must be non-empty and AmountCents must be greater than zero.",
            statusCode: StatusCodes.Status400BadRequest);
    }

    var result = engine.ExecuteOrReplay(req);
    return Results.Ok(result);
});

app.MapGet("/api/v1/workflows/{workflowId}/events", (string workflowId, ImmutableEventLog log) =>
    Results.Ok(log.GetWorkflowEvents(workflowId)));

app.MapGet("/api/v1/outbox", (ImmutableEventLog log) =>
    Results.Ok(log.GetOutboxMessages()));

app.MapPost("/api/v1/outbox/dispatch", (ImmutableEventLog log) =>
{
    var count = log.DispatchPendingOutbox();
    return Results.Ok(new OutboxDispatchResponse(count));
});

app.MapPost("/api/v1/hybrid-cache/benchmark", async (int? concurrency, HybridCacheStampedeShield shield) =>
{
    var result = await shield.RunStampedeBenchmarkAsync(concurrency ?? 128);
    return Results.Ok(result);
});

app.MapPost("/api/v1/timers/schedule-replay", (TimerScheduleReplayRequest req, DurableTimerEngine timerEngine) =>
{
    if (string.IsNullOrWhiteSpace(req.WorkflowId) || string.IsNullOrWhiteSpace(req.TimerId))
    {
        return Results.Problem(
            title: "Invalid durable timer request",
            detail: "WorkflowId and TimerId must be non-empty.",
            statusCode: StatusCodes.Status400BadRequest);
    }

    try
    {
        var result = timerEngine.ScheduleAndReplay(req);
        return Results.Ok(result);
    }
    catch (ArgumentException ex)
    {
        return Results.Problem(
            title: "Invalid cron or timer wheel parameters",
            detail: ex.Message,
            statusCode: StatusCodes.Status400BadRequest);
    }
});

app.MapGet("/api/v1/timers/{workflowId}", (string workflowId, DurableTimerEngine timerEngine) =>
    Results.Ok(timerEngine.GetCheckpoints(workflowId)));

app.MapPost("/api/v1/cluster/fencing-guard", (FencingGuardRequest req, FencingTokenEngine fencingEngine) =>
{
    if (string.IsNullOrWhiteSpace(req.PartitionKey) || string.IsNullOrWhiteSpace(req.WorkerId))
    {
        return Results.Problem(
            title: "Invalid fencing guard request",
            detail: "PartitionKey and WorkerId must be non-empty.",
            statusCode: StatusCodes.Status400BadRequest);
    }

    try
    {
        var result = fencingEngine.Execute(req);
        return result.HttpStatus == StatusCodes.Status409Conflict
            ? Results.Conflict(result)
            : Results.Ok(result);
    }
    catch (ArgumentException ex)
    {
        return Results.Problem(
            title: "Invalid fencing token parameters",
            detail: ex.Message,
            statusCode: StatusCodes.Status400BadRequest);
    }
});

app.MapGet("/api/v1/cluster/partitions/{partitionKey}", (string partitionKey, FencingTokenEngine fencingEngine) =>
{
    var state = fencingEngine.GetPartitionState(partitionKey);
    return state is null
        ? Results.Problem(
            title: "Partition not found",
            detail: $"No active fencing lease recorded for partition '{partitionKey}'.",
            statusCode: StatusCodes.Status404NotFound)
        : Results.Ok(state);
});

app.Run();

public partial class Program;
