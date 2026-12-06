export type Lang = "EN" | "VI";

export interface TranslationPack {
  brandTitle: string;
  brandBadge: string;
  brandSubtitle: string;
  pgBooting: string;
  pgLive: string;
  pgMemory: string;
  hashValidPrefix: string;
  hashTamperPrefix: string;
  tabs: {
    SAGA: string;
    PGLITE: string;
    HYBRIDCACHE: string;
    ADR: string;
    TIMERS_FENCING: string;
  };
  kpi: {
    activeLedgerBalance: string;
    reservedPrefix: string;
    replayedLiveSteps: string;
    logLabel: string;
    liveLabel: string;
    sideEffectsExecuted: string;
    lifoCompensations: string;
    zeroOrphanedLocks: string;
    transactionalOutbox: string;
    pendingLabel: string;
    sentLabel: string;
    dlqQuarantined: string;
    eventIntegrity: string;
    sha256Verified: string;
    chainBroken: string;
    immutableLogFrames: string;
  };
  console: {
    resetCluster: string;
    exportAuditJson: string;
    exportedAuditJson: string;
    bootStatus: string;
    resetStatus: string;
  };
  saga: {
    stageHeading: string;
    stageHudBadge: string;
    deckTitle: string;
    workflowIdLabel: string;
    amountUsdLabel: string;
    sourceAccountLabel: string;
    btnHappy: string;
    btnHappyTag: string;
    btnCrash: string;
    btnCrashTag: string;
    btnReplay: string;
    btnReplayTag: string;
    btnPoison: string;
    btnPoisonTag: string;
    btnRelayOutbox: string;
    btnFailBroker: string;
    btnTamper: string;
    eventHistoryHeading: string;
    eventsUnit: string;
    outboxHeading: string;
    rowsUnit: string;
    noOutboxYet: string;
    colSeq: string;
    colWorkflow: string;
    colEventType: string;
    colStep: string;
    colStatus: string;
    colSha256: string;
  };
  pglite: {
    heading: string;
    subtitle: string;
    modePrefix: string;
    tablesLabel: string;
    btnExecute: string;
    resultSetPrefix: string;
    rowsLabel: string;
    sqlErrorPrefix: string;
  };
  hybrid: {
    controlsTitle: string;
    concurrentMissesLabel: string;
    reqsUnit: string;
    originLatencyLabel: string;
    singleFlightPrefix: string;
    dbCallsEliminated: string;
    bufferPressurePrefix: string;
    gcPressureSuffix: string;
    benchmarkTitle: string;
    naiveTitle: string;
    hybridTitle: string;
    originDbHits: string;
    singleFlightTag: string;
    stampedeP99: string;
    serializerAlloc: string;
    pooledBufferAlloc: string;
    coldStartImage: string;
    barTitlePrefix: string;
    barTitleSuffix: string;
    fasterSuffix: string;
  };
  adr: {
    adr1Title: string;
    adr2Title: string;
    adr3Title: string;
    problemLabel: string;
    solutionLabel: string;
    browserProofLabel: string;
    problemText: string;
    solutionText: string;
    browserProofText: string;
    adr2Summary: string;
    adr3Summary: string;
    copyBrief: string;
    copiedBrief: string;
    exportAudit: string;
    contractTitle: string;
    ciBadge: string;
    githubRepo: string;
    portfolioHub: string;
  };
  timersFencing: {
    timerSectionTitle: string;
    timerSectionSub: string;
    cronExpressionLabel: string;
    misfirePolicyLabel: string;
    outageMinutesLabel: string;
    sigkillToggleLabel: string;
    btnRunTimerReplay: string;
    btnReplayZeroDup: string;
    wheelDiagramTitle: string;
    wheelSlotsLabel: string;
    metricDue: string;
    metricFired: string;
    metricSkipped: string;
    metricDupPrevented: string;
    colIdx: string;
    colScheduledUtc: string;
    colSlotRound: string;
    colOutcome: string;
    colIdemKey: string;
    fencingSectionTitle: string;
    fencingSectionSub: string;
    partitionLabel: string;
    currentEpochLabel: string;
    activeLeaderLabel: string;
    zombiesBlockedLabel: string;
    quorumStatusLabel: string;
    quorumVerified: string;
    quorumPending: string;
    btnAcquireApac: string;
    btnFailoverUs: string;
    btnZombieAttack: string;
    btnValidCommit: string;
    btnResetFencing: string;
    timelineTitle: string;
    regionMatrixTitle: string;
    auditExportTitle: string;
    auditExportSub: string;
    btnExportDossier: string;
    exportedDossier: string;
    httpRejectedBanner: string;
    httpAcceptedBanner: string;
  };
  shortcuts: {
    title: string;
    tabsLabel: string;
    playPauseLabel: string;
    resetCamLabel: string;
    langLabel: string;
    legendLabel: string;
    closeBtn: string;
  };
  livingWorld: {
    directorTag: string;
    autoCycleOn: string;
    autoCycleOff: string;
    autoToggleTitle: string;
  };
}

export const TRANSLATIONS: Record<Lang, TranslationPack> = {
  EN: {
    brandTitle: "CHRONICLE v3.0 // DURABLE EXECUTION ENGINE",
    brandBadge: ".NET 10 AOT + PGLITE PG17 + FENCING",
    brandSubtitle: "Event Sourcing · Crash-Replay · LIFO Saga · Timer Wheel · Monotonic Fencing Guard",
    pgBooting: "PG WASM: BOOTING...",
    pgLive: "PGLITE POSTGRES 17: LIVE",
    pgMemory: "SQL ENGINE: MEMORY",
    hashValidPrefix: "HASH CHAIN: VALID",
    hashTamperPrefix: "TAMPER @ SEQ #",
    tabs: {
      SAGA: "01 // SAGA & CRASH REPLAY",
      PGLITE: "02 // PGLITE WASM POSTGRES",
      HYBRIDCACHE: "03 // HYBRIDCACHE & AOT LAB",
      ADR: "04 // ARCHITECTURE & CTO BRIEF",
      TIMERS_FENCING: "05 // DURABLE TIMERS & FENCING GUARD",
    },
    kpi: {
      activeLedgerBalance: "ACTIVE LEDGER BALANCE",
      reservedPrefix: "Reserved",
      replayedLiveSteps: "REPLAYED / LIVE STEPS",
      logLabel: "log",
      liveLabel: "live",
      sideEffectsExecuted: "Side Effects Executed",
      lifoCompensations: "LIFO COMPENSATIONS",
      zeroOrphanedLocks: "Zero Orphaned Locks / Double-Debits",
      transactionalOutbox: "TRANSACTIONAL OUTBOX",
      pendingLabel: "pending",
      sentLabel: "sent",
      dlqQuarantined: "DLQ Quarantined",
      eventIntegrity: "EVENT INTEGRITY",
      sha256Verified: "SHA-256 VERIFIED",
      chainBroken: "CHAIN BROKEN",
      immutableLogFrames: "Immutable Log Frames",
    },
    console: {
      resetCluster: "RESET CLUSTER",
      exportAuditJson: "EXPORT AUDIT JSON",
      exportedAuditJson: "AUDIT JSON EXPORTED",
      bootStatus:
        "Boot trace verified: WF-BOOT-DEMO crashed at Step 3 (DebitLedger), rebooted, replayed Steps 1-2 from Immutable Log (0 duplicate debits), and committed atomically.",
      resetStatus: "Cluster reset. Ledger accounts re-seeded and immutable event log cleared.",
    },
    saga: {
      stageHeading: "LIVE 3D DURABLE WORKFLOW TOPOLOGY",
      stageHudBadge: "3D DURABLE DAG // 6 STAGES + PGLITE OUTBOX VAULT",
      deckTitle: "FAULT INJECTION & DETERMINISTIC REPLAY DECK",
      workflowIdLabel: "WORKFLOW ID (IDEMPOTENCY KEY)",
      amountUsdLabel: "SETTLEMENT AMOUNT (USD)",
      sourceAccountLabel: "SOURCE TREASURY ACCOUNT",
      btnHappy: "1. EXECUTE 6-STEP HAPPY PATH",
      btnHappyTag: "ATOMIC",
      btnCrash: "2. KILL WORKER @ STEP 3 (SIGKILL)",
      btnCrashTag: "CRASH",
      btnReplay: "3. REBOOT WORKER & REPLAY LOG",
      btnReplayTag: "0 DOUBLE DEBIT",
      btnPoison: "4. POISON FAULT @ STEP 5 (LIFO UNWIND)",
      btnPoisonTag: "SAGA ROLLBACK",
      btnRelayOutbox: "RELAY OUTBOX",
      btnFailBroker: "FAIL BROKER (DLQ)",
      btnTamper: "SIMULATE DB PAYLOAD TAMPER (BREAK SHA-256 CHAIN)",
      eventHistoryHeading: "IMMUTABLE APPEND-ONLY EVENT HISTORY (SHA-256 CHAINED)",
      eventsUnit: "EVENTS",
      outboxHeading: "TRANSACTIONAL OUTBOX TABLE",
      rowsUnit: "ROWS",
      noOutboxYet: "No outbox records committed yet.",
      colSeq: "SEQ",
      colWorkflow: "WORKFLOW",
      colEventType: "EVENT TYPE",
      colStep: "STEP",
      colStatus: "STATUS",
      colSha256: "SHA-256",
    },
    pglite: {
      heading: "REAL POSTGRESQL 17 IN WEBASSEMBLY (@electric-sql/pglite) — LIVE SQL WORKBENCH",
      subtitle:
        "Every Saga commit, crash-replay, outbox row, durable timer, and fencing rejection is persisted via real SQL transactions directly inside your browser.",
      modePrefix: "MODE",
      tablesLabel: "Tables",
      btnExecute: "EXECUTE SQL",
      resultSetPrefix: "RESULT SET",
      rowsLabel: "rows",
      sqlErrorPrefix: "SQL ERROR",
    },
    hybrid: {
      controlsTitle: "STAMPEDE STORM CONTROLS (.NET 10 HYBRIDCACHE)",
      concurrentMissesLabel: "CONCURRENT CACHE MISSES (BURST)",
      reqsUnit: "reqs",
      originLatencyLabel: "POSTGRES ORIGIN QUERY LATENCY",
      singleFlightPrefix: "Single-Flight Request Coalescing:",
      dbCallsEliminated: "DB calls eliminated",
      bufferPressurePrefix: "IBufferDistributedCache + [ImmutableObject(true)]:",
      gcPressureSuffix: "GC byte[] pressure",
      benchmarkTitle: "HEAD-TO-HEAD BENCHMARK: NAIVE REDIS vs .NET 10 HYBRIDCACHE + NATIVE AOT",
      naiveTitle: "NAIVE CACHE-ASIDE + JIT",
      hybridTitle: ".NET 10 HYBRIDCACHE + NATIVE AOT",
      originDbHits: "Origin DB Hits:",
      singleFlightTag: "(Single-Flight)",
      stampedeP99: "Stampede P99:",
      serializerAlloc: "Serializer Alloc:",
      pooledBufferAlloc: "Pooled Buffer Alloc:",
      coldStartImage: "Cold Start / Image:",
      barTitlePrefix: "P99 LATENCY UNDER",
      barTitleSuffix: "-REQ STAMPEDE",
      fasterSuffix: "x FASTER",
    },
    adr: {
      adr1Title: "ADR-001 // DURABLE EXECUTION + OUTBOX + .NET 10 AOT SOURCE-GEN",
      adr2Title: "ADR-002 // HASHED TIMING WHEEL & CRON MISFIRE POLICIES",
      adr3Title: "ADR-003 // CROSS-REGION ACTIVE-ACTIVE EPOCH FENCING TOKENS",
      problemLabel: "Problem:",
      solutionLabel: "Solution in Chronicle (.NET 10):",
      browserProofLabel: "Browser Proof-of-Execution:",
      problemText:
        "Classic microservices suffer from dual-write drift (DB commit succeeds while Kafka/RabbitMQ publish fails), duplicate debits when workers crash mid-flight, and cache stampedes hammering PostgreSQL during flash-sale traffic bursts.",
      solutionText:
        "Every settlement workflow writes append-only SHA-256 hash-chained activity events keyed by deterministic idempotency tokens. On SIGKILL, restarted workers replay committed steps in O(1) from the event log without re-invoking side effects. Non-retryable poison faults unwind committed steps in strict LIFO order and write compensating events to the Transactional Outbox in the same ACID transaction.",
      browserProofText:
        "Rather than faking SQL in JS arrays, this workbench boots real @electric-sql/pglite (PostgreSQL 17 compiled to WebAssembly) so engineering leaders can inspect live tables and run real EXPLAIN ANALYZE plans directly in the browser.",
      adr2Summary:
        "O(1) 64-slot hashed timing wheel with crash-proof sleep checkpoints persisted in ImmutableEventLog and explicit SKIP / FIRE_ONCE / CATCH_UP cron misfire catch-up policies guaranteeing 0 duplicate firings across SIGKILL replays.",
      adr3Summary:
        "Strictly monotonic 64-bit epoch fencing tokens replicated across ap-southeast-1, us-east-1, and eu-central-1 (majority quorum >= 2/3). Any paused zombie worker attempting a late write with a stale epoch is hard-rejected with HTTP 409 STALE_FENCING_TOKEN.",
      copyBrief: "COPY CTO BRIEF",
      copiedBrief: "COPIED BRIEF",
      exportAudit: "EXPORT SIGNED AUDIT JSON",
      contractTitle: ".NET 10 NATIVE AOT SOURCE-GEN & REQUEST DELEGATE CONTRACT",
      ciBadge: ".NET 10 xUnit + Vitest CI (105+ Tests)",
      githubRepo: "GITHUB MONOREPO",
      portfolioHub: "PORTFOLIO HUB",
    },
    timersFencing: {
      timerSectionTitle: "DURABLE TIMER WHEEL & CRON MISFIRE SCHEDULER",
      timerSectionSub:
        "Deterministic 64-slot Hashed Timing Wheel with SKIP / FIRE_ONCE / CATCH_UP misfire catch-up and SIGKILL sleep checkpoints.",
      cronExpressionLabel: "CRON SCHEDULE (5-FIELD UTC)",
      misfirePolicyLabel: "MISFIRE CATCH-UP POLICY",
      outageMinutesLabel: "WORKER OUTAGE / SIGKILL WINDOW",
      sigkillToggleLabel: "Inject SIGKILL mid-sleep & hydrate durable checkpoint",
      btnRunTimerReplay: "RUN TIMER WHEEL REPLAY",
      btnReplayZeroDup: "REPLAY WINDOW AGAIN (0 DUPLICATES)",
      wheelDiagramTitle: "64-SLOT HASHED TIMING WHEEL (SVG)",
      wheelSlotsLabel: "SLOTS",
      metricDue: "DUE TICKS",
      metricFired: "FIRED LIVE",
      metricSkipped: "MISFIRES SKIPPED",
      metricDupPrevented: "DUPS PREVENTED",
      colIdx: "#",
      colScheduledUtc: "SCHEDULED UTC",
      colSlotRound: "SLOT / RND",
      colOutcome: "OUTCOME",
      colIdemKey: "IDEMPOTENCY KEY",
      fencingSectionTitle: "CROSS-REGION ACTIVE-ACTIVE & EPOCH FENCING SPLIT-BRAIN GUARD",
      fencingSectionSub:
        "Monotonically increasing epoch fencing tokens block stale zombie workers waking from GC pauses with HTTP 409 STALE_FENCING_TOKEN.",
      partitionLabel: "LEDGER PARTITION",
      currentEpochLabel: "ACTIVE EPOCH",
      activeLeaderLabel: "ACTIVE LEADER",
      zombiesBlockedLabel: "ZOMBIES BLOCKED",
      quorumStatusLabel: "ACTIVE-ACTIVE QUORUM",
      quorumVerified: "3/3 REGIONS SYNCED",
      quorumPending: "AWAITING ELECTION",
      btnAcquireApac: "1. ACQUIRE LEASE (APAC)",
      btnFailoverUs: "2. GC PAUSE -> FAILOVER US-EAST (+1 EPOCH)",
      btnZombieAttack: "3. FIRE ZOMBIE WORKER SPLIT-BRAIN ATTACK (409 PROOF)",
      btnValidCommit: "4. VALID LEADER COMMIT (200 OK)",
      btnResetFencing: "RESET PARTITION",
      timelineTitle: "MONOTONIC EPOCH LEASE & SPLIT-BRAIN DEFENSE TIMELINE (SVG)",
      regionMatrixTitle: "ACTIVE-ACTIVE REPLICATION VECTOR",
      auditExportTitle: "SIGNED JSON AUDIT DOSSIER EXPORT",
      auditExportSub:
        "Download SHA-256 signed snapshot of event chain, ledger balances, outbox state, timer wheel replay, and fencing-token rejections.",
      btnExportDossier: "EXPORT JSON AUDIT DOSSIER",
      exportedDossier: "DOSSIER DOWNLOADED (SHA-256 SIGNED)",
      httpRejectedBanner: "HTTP 409 CONFLICT // STALE_FENCING_TOKEN — ZOMBIE MUTATION BLOCKED (0 DUPLICATE DEBITS)",
      httpAcceptedBanner: "HTTP 200 OK // MONOTONIC FENCING GUARD ACCEPTED",
    },
    shortcuts: {
      title: "STUDIO KEYBOARD SHORTCUTS",
      tabsLabel: "Switch Tabs",
      playPauseLabel: "Play / Pause 3D",
      resetCamLabel: "Reset Camera",
      langLabel: "Toggle EN / VI",
      legendLabel: "Shortcut Legend",
      closeBtn: "ESC",
    },
    livingWorld: {
      directorTag: "LIVING REPLAY",
      autoCycleOn: "Auto: ON",
      autoCycleOff: "Auto: OFF",
      autoToggleTitle: "Toggle automatic 4-phase living world choreography cycle",
    },
  },
  VI: {
    brandTitle: "CHRONICLE v3.0 // ĐỘNG CƠ THỰC THI BỀN VỮNG",
    brandBadge: ".NET 10 AOT + PGLITE PG17 + FENCING",
    brandSubtitle: "Event Sourcing · Phục hồi Crash · Bù trừ Saga LIFO · Bánh xe Timer · Chặn Split-Brain",
    pgBooting: "PG WASM: ĐANG KHỞI ĐỘNG...",
    pgLive: "PGLITE POSTGRES 17: ĐANG CHẠY",
    pgMemory: "SQL ENGINE: BỘ NHỚ TẠM",
    hashValidPrefix: "CHUỖI HASH: TOÀN VẸN",
    hashTamperPrefix: "PHÁT HIỆN GIẢ MẠO @ SEQ #",
    tabs: {
      SAGA: "01 // SAGA & PHỤC HỒI CRASH",
      PGLITE: "02 // PGLITE WASM POSTGRES",
      HYBRIDCACHE: "03 // HYBRIDCACHE & AOT LAB",
      ADR: "04 // KIẾN TRÚC & BÁO CÁO CTO",
      TIMERS_FENCING: "05 // DURABLE TIMERS & CHẶN SPLIT-BRAIN",
    },
    kpi: {
      activeLedgerBalance: "SỐ DƯ SỔ CÁI HIỆN TẠI",
      reservedPrefix: "Tạm giữ",
      replayedLiveSteps: "BƯỚC REPLAY / CHẠY MỚI",
      logLabel: "từ log",
      liveLabel: "thực thi",
      sideEffectsExecuted: "Tác vụ ngoại biên đã chạy",
      lifoCompensations: "BÙ TRỪ SAGA LIFO",
      zeroOrphanedLocks: "0 Khóa mồ côi / 0 Trừ tiền kép",
      transactionalOutbox: "BẢNG OUTBOX NGUYÊN TỬ",
      pendingLabel: "chờ gửi",
      sentLabel: "đã phát",
      dlqQuarantined: "Cách ly DLQ",
      eventIntegrity: "TOÀN VẸN SỰ KIỆN",
      sha256Verified: "CHUỖI SHA-256 CHUẨN",
      chainBroken: "CHUỖI BỊ ĐỨT",
      immutableLogFrames: "Khung Log bất biến",
    },
    console: {
      resetCluster: "ĐẶT LẠI CỤM",
      exportAuditJson: "XUẤT AUDIT JSON",
      exportedAuditJson: "ĐÃ XUẤT AUDIT JSON",
      bootStatus:
        "Đã kiểm chứng khởi động: WF-BOOT-DEMO sập tại Bước 3 (DebitLedger), khởi động lại, replay Bước 1-2 từ Log bất biến (0 trừ tiền kép) và chốt giao dịch nguyên tử.",
      resetStatus: "Đã đặt lại cụm. Khởi tạo lại số dư sổ cái và xóa sạch log sự kiện.",
    },
    saga: {
      stageHeading: "MÔ HÌNH 3D ĐƯỜNG ỐNG WORKFLOW BỀN VỮNG",
      stageHudBadge: "3D DURABLE DAG // 6 CHẶNG + HẦM OUTBOX PGLITE",
      deckTitle: "BẢNG TIÊM LỖI & PHỤC HỒI XÁC ĐỊNH",
      workflowIdLabel: "MÃ WORKFLOW (KHÓA IDEMPOTENCY)",
      amountUsdLabel: "SỐ TIỀN THANH TOÁN (USD)",
      sourceAccountLabel: "TÀI KHOẢN NGUỒN SỔ CÁI",
      btnHappy: "1. CHẠY 6 BƯỚC CHUẨN (HAPPY PATH)",
      btnHappyTag: "NGUYÊN TỬ",
      btnCrash: "2. HẠ WORKER TẠI BƯỚC 3 (SIGKILL)",
      btnCrashTag: "SẬP NGUỒN",
      btnReplay: "3. KHỞI ĐỘNG LẠI & REPLAY TỪ LOG",
      btnReplayTag: "0 TRỪ KÉP",
      btnPoison: "4. LỖI ĐỘC TẠI BƯỚC 5 (HOÀN TÁC LIFO)",
      btnPoisonTag: "ROLLBACK SAGA",
      btnRelayOutbox: "PHÁT OUTBOX",
      btnFailBroker: "GIẢ LẬP SẬP BROKER (DLQ)",
      btnTamper: "GIẢ LẬP SỬA LÉN DB (PHÁ VỠ CHUỖI SHA-256)",
      eventHistoryHeading: "LỊCH SỬ SỰ KIỆN CHỈ-GHI BẤT BIẾN (LIÊN KẾT SHA-256)",
      eventsUnit: "SỰ KIỆN",
      outboxHeading: "BẢNG TRANSACTIONAL OUTBOX",
      rowsUnit: "DÒNG",
      noOutboxYet: "Chưa có bản ghi outbox nào được chốt.",
      colSeq: "STT",
      colWorkflow: "WORKFLOW",
      colEventType: "LOẠI SỰ KIỆN",
      colStep: "BƯỚC",
      colStatus: "TRẠNG THÁI",
      colSha256: "SHA-256",
    },
    pglite: {
      heading: "POSTGRESQL 17 THẬT CHẠY TRONG WEBASSEMBLY (@electric-sql/pglite) — BÀN TRUY VẤN SQL",
      subtitle:
        "Mọi giao dịch Saga, replay sau crash, dòng Outbox, durable timer và sự kiện chặn Fencing đều ghi xuống giao dịch SQL thật ngay trong trình duyệt.",
      modePrefix: "CHẾ ĐỘ",
      tablesLabel: "Các bảng",
      btnExecute: "CHẠY TRUY VẤN SQL",
      resultSetPrefix: "KẾT QUẢ",
      rowsLabel: "dòng",
      sqlErrorPrefix: "LỖI SQL",
    },
    hybrid: {
      controlsTitle: "ĐIỀU KHIỂN BÃO CACHE STAMPEDE (.NET 10 HYBRIDCACHE)",
      concurrentMissesLabel: "SỐ REQUEST TRƯỢT CACHE ĐỒNG THỜI",
      reqsUnit: "req",
      originLatencyLabel: "ĐỘ TRỄ TRUY VẤN POSTGRES GỐC",
      singleFlightPrefix: "Gom luồng Single-Flight:",
      dbCallsEliminated: "lượt đánh DB bị triệt tiêu",
      bufferPressurePrefix: "IBufferDistributedCache + [ImmutableObject(true)]:",
      gcPressureSuffix: "áp lực cấp phát byte[] GC",
      benchmarkTitle: "SO SÁNH TRỰC DIỆN: REDIS THÔNG THƯỜNG vs .NET 10 HYBRIDCACHE + NATIVE AOT",
      naiveTitle: "CACHE-ASIDE CỔ ĐIỂN + JIT",
      hybridTitle: ".NET 10 HYBRIDCACHE + NATIVE AOT",
      originDbHits: "Số lượt đánh DB gốc:",
      singleFlightTag: "(Gom 1 luồng)",
      stampedeP99: "Độ trễ P99 khi bão:",
      serializerAlloc: "Cấp phát bộ đệm:",
      pooledBufferAlloc: "Bộ đệm tái sử dụng:",
      coldStartImage: "Khởi động lạnh / Image:",
      barTitlePrefix: "ĐỘ TRỄ P99 DƯỚI BÃO",
      barTitleSuffix: " REQUEST",
      fasterSuffix: "x NHANH HƠN",
    },
    adr: {
      adr1Title: "ADR-001 // THỰC THI BỀN VỮNG + OUTBOX + .NET 10 AOT SOURCE-GEN",
      adr2Title: "ADR-002 // BÁNH XE TIMER BĂM & CHÍNH SÁCH CRON MISFIRE",
      adr3Title: "ADR-003 // ĐỒNG BỘ ĐA VÙNG ACTIVE-ACTIVE & EPOCH FENCING TOKENS",
      problemLabel: "Bài toán thực tế:",
      solutionLabel: "Giải pháp trong Chronicle (.NET 10):",
      browserProofLabel: "Chứng minh thực thi trên trình duyệt:",
      problemText:
        "Kiến trúc microservices truyền thống hay gặp lệch ghi kép (DB commit xong nhưng Kafka/RabbitMQ sập), trừ tiền 2 lần khi worker chết giữa chừng, và bão cache stampede làm quá tải PostgreSQL vào giờ flash-sale.",
      solutionText:
        "Mọi quy trình thanh toán ghi các sự kiện chỉ-thêm nối chuỗi SHA-256 bằng khóa idempotency xác định. Khi gặp SIGKILL, worker mới replay các bước đã chốt ở độ phức tạp O(1) mà không gọi lại tác vụ ngoại biên. Lỗi không thể phục hồi sẽ hoàn tác LIFO nghiêm ngặt và ghi sự kiện bù trừ vào Transactional Outbox trong cùng giao dịch ACID.",
      browserProofText:
        "Thay vì giả lập SQL bằng mảng JS, bàn làm việc này khởi chạy @electric-sql/pglite thật (PostgreSQL 17 biên dịch sang WebAssembly) giúp CTO kiểm tra trực tiếp bảng dữ liệu và chạy kế hoạch EXPLAIN ANALYZE thật.",
      adr2Summary:
        "Bánh xe thời gian băm 64 rãnh độ phức tạp O(1) kết hợp điểm lưu ngủ bền vững trong ImmutableEventLog và chính sách xử lý lỡ nhịp SKIP / FIRE_ONCE / CATCH_UP đảm bảo 0 lần kích hoạt trùng lặp qua SIGKILL.",
      adr3Summary:
        "Thẻ rào chắn Epoch 64-bit tăng đơn điệu đồng bộ xuyên vùng ap-southeast-1, us-east-1 và eu-central-1 (quorum đa số >= 2/3). Mọi zombie worker tỉnh dậy sau GC pause cố ghi đè bằng epoch cũ đều bị chặn cứng bằng HTTP 409 STALE_FENCING_TOKEN.",
      copyBrief: "SAO CHÉP BÁO CÁO CTO",
      copiedBrief: "ĐÃ SAO CHÉP",
      exportAudit: "XUẤT HỒ SƠ AUDIT JSON",
      contractTitle: "HỢP ĐỒNG NATIVE AOT SOURCE-GEN & REQUEST DELEGATE .NET 10",
      ciBadge: ".NET 10 xUnit + Vitest CI (105+ bài kiểm thử)",
      githubRepo: "KHO MÃ GITHUB",
      portfolioHub: "TRUNG TÂM PORTFOLIO",
    },
    timersFencing: {
      timerSectionTitle: "BỘ LẬP LỊCH BÁNH XE TIMER BỀN VỮNG & CRON MISFIRE",
      timerSectionSub:
        "Bánh xe thời gian băm 64 rãnh xác định với chính sách lỡ nhịp SKIP / FIRE_ONCE / CATCH_UP và điểm lưu ngủ chống SIGKILL.",
      cronExpressionLabel: "BIỂU THỨC CRON (5 TRƯỜNG UTC)",
      misfirePolicyLabel: "CHÍNH SÁCH XỬ LÝ LỠ NHỊP (MISFIRE)",
      outageMinutesLabel: "THỜI GIAN MẤT ĐIỆN / SIGKILL",
      sigkillToggleLabel: "Tiêm SIGKILL giữa lúc ngủ & khôi phục điểm lưu bền vững",
      btnRunTimerReplay: "CHẠY REPLAY BÁNH XE TIMER",
      btnReplayZeroDup: "REPLAY LẠI CỬA SỔ (0 TRÙNG LẶP)",
      wheelDiagramTitle: "BÁNH XE THỜI GIAN BĂM 64 RÃNH (SVG)",
      wheelSlotsLabel: "RÃNH",
      metricDue: "NHỊP ĐẾN HẠN",
      metricFired: "ĐÃ KÍCH HOẠT",
      metricSkipped: "LỠ NHỊP BỎ QUA",
      metricDupPrevented: "CHẶN TRÙNG LẶP",
      colIdx: "#",
      colScheduledUtc: "GIỜ HẸN UTC",
      colSlotRound: "RÃNH / VÒNG",
      colOutcome: "KẾT QUẢ",
      colIdemKey: "KHÓA IDEMPOTENCY",
      fencingSectionTitle: "ĐỒNG BỘ ĐA VÙNG ACTIVE-ACTIVE & LÁ CHẮN CHỐNG SPLIT-BRAIN",
      fencingSectionSub:
        "Epoch Fencing Token tăng đơn điệu chặn đứng zombie worker tỉnh dậy sau GC pause bằng mã HTTP 409 STALE_FENCING_TOKEN.",
      partitionLabel: "PHÂN VÙNG SỔ CÁI",
      currentEpochLabel: "EPOCH HIỆN HÀNH",
      activeLeaderLabel: "LEADER ĐƯƠNG NHIỆM",
      zombiesBlockedLabel: "ZOMBIE BỊ CHẶN",
      quorumStatusLabel: "QUORUM ĐA VÙNG",
      quorumVerified: "ĐỒNG BỘ 3/3 VÙNG",
      quorumPending: "CHỜ BẦU CHỌN",
      btnAcquireApac: "1. CẤP QUYỀN LEADER (APAC)",
      btnFailoverUs: "2. GC PAUSE -> CHUYỂN VÙNG US-EAST (+1 EPOCH)",
      btnZombieAttack: "3. BẮN TẤN CÔNG ZOMBIE SPLIT-BRAIN (CHỨNG MINH 409)",
      btnValidCommit: "4. LEADER HỢP LỆ CHỐT SỔ (200 OK)",
      btnResetFencing: "ĐẶT LẠI PHÂN VÙNG",
      timelineTitle: "BIỂU ĐỒ DÒNG THỜI GIAN EPOCH & CHẶN SPLIT-BRAIN (SVG)",
      regionMatrixTitle: "VECTOR ĐỒNG BỘ ACTIVE-ACTIVE",
      auditExportTitle: "XUẤT HỒ SƠ KIỂM TOÁN JSON CÓ CHỮ KÝ",
      auditExportSub:
        "Tải xuống bản chụp JSON ký SHA-256 gồm chuỗi sự kiện, số dư sổ cái, outbox, replay timer và nhật ký chặn fencing.",
      btnExportDossier: "XUẤT HỒ SƠ AUDIT JSON",
      exportedDossier: "ĐÃ TẢI HỒ SƠ (KÝ SHA-256)",
      httpRejectedBanner: "HTTP 409 CONFLICT // STALE_FENCING_TOKEN — ĐÃ CHẶN GHI ĐÈ ZOMBIE (0 TRỪ TIỀN KÉP)",
      httpAcceptedBanner: "HTTP 200 OK // LÁ CHẮN FENCING CHẤP NHẬN GIAO DỊCH",
    },
    shortcuts: {
      title: "PHÍM TẮT STUDIO PRO",
      tabsLabel: "Chuyển Tab",
      playPauseLabel: "Chạy / Dừng 3D",
      resetCamLabel: "Đặt lại Camera",
      langLabel: "Đổi EN / VI",
      legendLabel: "Bảng phím tắt",
      closeBtn: "ESC",
    },
    livingWorld: {
      directorTag: "TÁI CHẠY SỐNG",
      autoCycleOn: "Tự Động: BẬT",
      autoCycleOff: "Tự Động: TẮT",
      autoToggleTitle: "Bật / tắt chu kỳ diễn hoạt 4 pha tự động",
    },
  },
};
