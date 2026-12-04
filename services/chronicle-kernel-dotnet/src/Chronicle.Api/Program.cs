using Chronicle.Core;

var builder = WebApplication.CreateSlimBuilder(args);
builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.TypeInfoResolverChain.Insert(0, ChronicleJsonContext.Default);
});

builder.Services.AddSingleton<ImmutableEventLog>();
builder.Services.AddSingleton<DurableSagaEngine>();
builder.Services.AddSingleton<HybridCacheStampedeShield>();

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
        EventChainIntact: log.VerifyHashChain()));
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
    return Results.Ok(new { dispatched = count });
});

app.MapPost("/api/v1/hybrid-cache/benchmark", async (int? concurrency, HybridCacheStampedeShield shield) =>
{
    var result = await shield.RunStampedeBenchmarkAsync(concurrency ?? 128);
    return Results.Ok(result);
});

app.Run();

public partial class Program;
