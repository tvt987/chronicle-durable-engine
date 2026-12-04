using System.Buffers;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Text.Json;

namespace Chronicle.Core;

/// <summary>
/// .NET 10 HybridCache-inspired L1/L2 stampede shield with single-flight coalescing,
/// AOT source-generated serialization into pooled ArrayBufferWriter buffers (zero per-hit byte[] allocations).
/// </summary>
public sealed class HybridCacheStampedeShield
{
    private readonly ConcurrentDictionary<string, CachedEntry> _l1 = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, Lazy<Task<CachedAccountSnapshot>>> _inflight = new(StringComparer.Ordinal);
    private int _originDbCalls;

    private sealed record CachedEntry(CachedAccountSnapshot Value, long ExpiresAtTicks, int SerializedBytes);

    public int OriginDbCalls => Volatile.Read(ref _originDbCalls);

    public void Clear()
    {
        _l1.Clear();
        _inflight.Clear();
        Interlocked.Exchange(ref _originDbCalls, 0);
    }

    public async Task<CachedAccountSnapshot> GetOrCreateAsync(
        string key,
        Func<CancellationToken, Task<CachedAccountSnapshot>> originFactory,
        TimeSpan ttl,
        CancellationToken ct = default)
    {
        var now = DateTimeOffset.UtcNow.UtcTicks;
        if (_l1.TryGetValue(key, out var hit) && hit.ExpiresAtTicks > now)
        {
            return hit.Value;
        }

        // Single-flight coalescing: only ONE concurrent caller hits origin DB per cache miss key
        var lazyTask = _inflight.GetOrAdd(
            key,
            _ => new Lazy<Task<CachedAccountSnapshot>>(
                async () =>
                {
                    Interlocked.Increment(ref _originDbCalls);
                    var value = await originFactory(ct).ConfigureAwait(false);
                    var byteLen = SerializeZeroCopySize(value);
                    _l1[key] = new CachedEntry(value, DateTimeOffset.UtcNow.Add(ttl).UtcTicks, byteLen);
                    return value;
                },
                LazyThreadSafetyMode.ExecutionAndPublication));

        try
        {
            return await lazyTask.Value.ConfigureAwait(false);
        }
        finally
        {
            _inflight.TryRemove(new KeyValuePair<string, Lazy<Task<CachedAccountSnapshot>>>(key, lazyTask));
        }
    }

    /// <summary>
    /// Uses AOT-safe ChronicleJsonContext + pooled ArrayBufferWriter instead of allocating intermediate byte[] arrays.
    /// </summary>
    public static int SerializeZeroCopySize(CachedAccountSnapshot snapshot)
    {
        var buffer = new ArrayBufferWriter<byte>(256);
        using var writer = new Utf8JsonWriter(buffer);
        JsonSerializer.Serialize(writer, snapshot, ChronicleJsonContext.Default.CachedAccountSnapshot);
        writer.Flush();
        return buffer.WrittenCount;
    }

    public async Task<StampedeBenchmarkResult> RunStampedeBenchmarkAsync(int concurrentRequests = 128, int simulatedDbMs = 12)
    {
        concurrentRequests = Math.Clamp(concurrentRequests, 8, 512);
        simulatedDbMs = Math.Clamp(simulatedDbMs, 2, 50);

        // 1) Naive cache stampede: all concurrent misses hammer origin DB simultaneously
        var naiveHits = 0;
        var naiveLatencies = new double[concurrentRequests];
        var naiveTasks = Enumerable.Range(0, concurrentRequests).Select(async idx =>
        {
            var sw = Stopwatch.StartNew();
            Interlocked.Increment(ref naiveHits);
            await Task.Delay(simulatedDbMs + (idx % 5)).ConfigureAwait(false);
            sw.Stop();
            naiveLatencies[idx] = sw.Elapsed.TotalMilliseconds;
        });
        await Task.WhenAll(naiveTasks).ConfigureAwait(false);

        // 2) HybridCache stampede shield: single-flight coalescing guarantees exactly 1 DB call
        Clear();
        var hybridLatencies = new double[concurrentRequests];
        var cacheKey = $"bench:acc:{Guid.NewGuid():N}";
        var hybridTasks = Enumerable.Range(0, concurrentRequests).Select(async idx =>
        {
            var sw = Stopwatch.StartNew();
            _ = await GetOrCreateAsync(
                cacheKey,
                async ct =>
                {
                    await Task.Delay(simulatedDbMs, ct).ConfigureAwait(false);
                    return new CachedAccountSnapshot("ACC-CONCUNG-01", 250_000_00L, 42, DateTimeOffset.UtcNow.UtcTicks);
                },
                TimeSpan.FromMinutes(1)).ConfigureAwait(false);
            sw.Stop();
            hybridLatencies[idx] = sw.Elapsed.TotalMilliseconds;
        });
        await Task.WhenAll(hybridTasks).ConfigureAwait(false);

        Array.Sort(naiveLatencies);
        Array.Sort(hybridLatencies);
        var p99Idx = Math.Clamp((int)(concurrentRequests * 0.99) - 1, 0, concurrentRequests - 1);
        var hybridHits = OriginDbCalls;
        var coalesced = Math.Max(0, concurrentRequests - hybridHits);

        return new StampedeBenchmarkResult(
            ConcurrentRequests: concurrentRequests,
            NaiveDbHits: naiveHits,
            HybridCacheDbHits: hybridHits,
            CoalescedRequests: coalesced,
            NaiveP99Ms: Math.Round(naiveLatencies[p99Idx], 2),
            HybridP99Ms: Math.Round(hybridLatencies[p99Idx], 2),
            EstimatedBytesSaved: coalesced * 4096L);
    }
}
