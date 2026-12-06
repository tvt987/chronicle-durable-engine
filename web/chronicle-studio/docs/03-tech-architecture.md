# 03 // CÔNG NGHỆ BÊN TRONG / TECH STACK & ARCHITECTURE

> Giải phẫu chi tiết ngăn xếp công nghệ thực tế từ `package.json` và `.NET 10` `.csproj`, kiến trúc đa mô-đun, đường ống kết xuất WebGL2 / PMREM / 5 custom GLSL shaders với **0 PointLights**, chiến lược chống lag SwiftShader 60 FPS, và chính sách bảo mật OWASP Strict CSP.

---

## 1. Bảng Công Nghệ Chính Xác / Exact Stack Matrix

### 1.1 Frontend Control Plane (`web/chronicle-studio/package.json`)

| Thành Phần / Package | Phiên Bản / Version | Vai Trò Kỹ Thuật / Technical Role |
| :--- | :--- | :--- |
| **React & React DOM** | `19.1.0` | Kiến trúc UI phân tách chunk bằng `React.lazy`, `Suspense` và `createPortal`. |
| **TypeScript** | `5.8.3` | Kiểm tra kiểu nghiêm ngặt (`strict: true`, `target: ES2022`, `moduleResolution: bundler`). |
| **Vite** | `6.3.5` | Build ESNext + `manualChunks` tách riêng `vendor-react`, `vendor-pglite`, `graphics-aaa`, `workbench-deep`. |
| **Tailwind CSS** | `4.1.4` (`@tailwindcss/vite`) | Hệ thống styling zero-runtime với quy chuẩn chống scroll-trap (`overflow-x: clip`, `.scroll-contain`). |
| **Three.js** | `0.176.0` | Động cơ WebGL2 dựng Hầm Saga 3D, 6 bộ vật liệu PBR thủ tục, 3 PMREM IBL và 5 custom GLSL shaders. |
| **PGlite (`@electric-sql/pglite`)** | `0.3.14` | PostgreSQL 17 biên dịch WebAssembly chạy thật trong trình duyệt (lazy-boot, `exclude` khỏi `optimizeDeps`). |
| **Lucide React** | `0.511.0` | Bộ biểu tượng vector SVG tối giản (thay thế hoàn toàn UI emoji). |
| **Vitest & jsdom** | `3.1.3` / `26.1.0` | Bộ kiểm thử tự động 111+ test cases bao phủ engine, golden vectors, SAST/CSP và smoothness guards. |

### 1.2 Backend Durable Kernel (`services/chronicle-kernel-dotnet/`)

| Thành Phần / Component | Cấu Hình Thực Tế / Exact Configuration | Vai Trò Kỹ Thuật / Technical Role |
| :--- | :--- | :--- |
| **Runtime & SDK** | `.NET 10` (`net10.0`), `WebApplication.CreateSlimBuilder` | Minimal API siêu nhẹ tối ưu cold start `14ms` và kích thước ảnh container. |
| **Native AOT Contract** | `IsAotCompatible=true`, `EnableTrimAnalyzer=true`, `EnableRequestDelegateGenerator=true`, `TreatWarningsAsErrors=true` | Bắt buộc 0 cảnh báo biên dịch, không dùng reflection runtime, tương thích cắt tỉa AOT hoàn toàn. |
| **Zero-Reflection JSON** | `System.Text.Json` Source Generation (`ChronicleJsonContext`) + `ArrayBufferWriter<byte>` | Tuần tự hóa DTO `[ImmutableObject(true)]` không cấp phát rác, đo dung lượng đệm trực tiếp. |
| **REST Contract & Infra** | OpenAPI `3.1.0` (`openapi/openapi.yaml`), multi-stage `Dockerfile` (`sdk:10.0` -> `aspnet:10.0`), `docker-compose.yml` | Container chạy người dùng non-root (`$APP_UID`), `DOTNET_EnableDiagnostics=0`, healthcheck `/health` trên cổng `5090`. |

---

## 2. Kiến Trúc Tổng Thể & Luồng Dữ Liệu / Modular Architecture

```text
+-----------------------------------------------------------------------------+
|                     CHRONICLE STUDIO v3.0 (React 19 + TS)                   |
|  [Top Masthead]  [Saga Fault & Replay Deck]  [ProjectDocsDrawer (Lazy)]     |
+--------------------+------------------------------------+-------------------+
                     |                                    |
                     v                                    v
+----------------------------------------+  +---------------------------------+
|   Pure Deterministic TS Core Engines   |  |  3D WebGL2 Vault Hall (Lazy)    |
|  - chronicleEngine.ts (Saga + SHA-256) |  |  - ChronicleVaultStage3D.tsx    |
|  - timersFencingEngine.ts (Wheel+409)  |  |  - StudioStageRuntime.ts        |
|  - durableParityEngine.ts (Jitter/Ver) |  |  - ChronicleVaultScene.ts       |
|  - chronicleActivityDirector.ts (FSM)  |  |  - LivingChronicleActors.ts     |
+--------------------+-------------------+  +---------------------------------+
                     |
     +---------------+-------------------------+
     | (Lazy-Boot ACID Sync)                   | (Bit-Exact Golden Vector Parity)
     v                                         v
+----------------------------------------+  +---------------------------------+
|  ChroniclePostgresBridge (PGlite PG17) |  |  .NET 10 Native-AOT Kernel API  |
|  Tables: ledger_accounts,              |  |  - POST /api/v1/workflows/exec  |
|   workflow_events (JSONB + B-Tree),    |  |  - POST /api/v1/outbox/dispatch |
|   outbox_messages (JSONB),             |  |  - POST /api/v1/timers/schedule |
|   durable_timers, fencing_audit_log    |  |  - POST /api/v1/cluster/fencing |
+----------------------------------------+  |  - POST /api/v1/hybrid-cache/.. |
                                            +---------------------------------+
```

---

## 3. Các Động Cơ Thực Thi Xác Định / Deterministic Core Engines

### 3.1 Chuỗi Băm SHA-256 & Saga Replay (`chronicleEngine.ts` <-> `DurableSagaEngine.cs`)
- Hàm `sha256Hex(input)` thuần TypeScript chuẩn 256-bit hoạt động đồng bộ 100% ở mọi runtime (Browser, Web Worker, Vitest jsdom) mà không cần `SubtleCrypto` bất đồng bộ.
- Mỗi sự kiện được băm theo định dạng chuẩn hóa cố định nối từ `GENESIS_HASH`:
  `seqId|workflowId|eventType|stepName|status|idempotencyKey|payloadJson|prevHash|timestampIso`.
- `ChronicleRuntime.executeOrReplay()` lập chỉ mục chống trùng theo `idempotencyKey`, tái tạo tập bước đã chốt (`ActivityCompleted`), đẩy các bước khả hoàn tác (`ReserveFunds`, `DebitLedger`, `LockInventory`) vào ngăn xếp LIFO và tự động xả bù trừ khi gặp `poisonFaultAtStep`.

### 3.2 Bánh Xe Timer O(1) & Rào Chắn Epoch (`timersFencingEngine.ts` <-> `DurableTimerEngine.cs`, `FencingTokenEngine.cs`)
- **Hashed Timing Wheel**: Tính toán địa chỉ O(1) qua `deltaTicks = max(0, floor((fireAt - base) / tickSeconds))`, `wheelSlot = deltaTicks % wheelSlots`, `wheelRound = floor(deltaTicks / wheelSlots)`. Bộ phân tích cron 5 trường UTC hỗ trợ đầy đủ danh sách `,`, khoảng `-`, bước nhảy `/` và chuẩn hóa Chủ Nhật `7 -> 0`.
- **Monotonic Epoch Fencing Guard**: Lưu trạng thái theo `partitionKey` (`LEDGER-SHARD-APAC-01`), nhân bản `CurrentEpoch` ra 3 vùng `ap-southeast-1`, `us-east-1`, `eu-central-1` (kiểm chứng `quorumSatisfied` `>= 2/3`). Bất kỳ thao tác `COMMIT_LEDGER` nào mang `fencingToken < currentEpoch` hoặc `< highestCommittedToken` đều bị từ chối tức thì bằng `HTTP 409 STALE_FENCING_TOKEN`.

### 3.3 Động Cơ Tương Đương Đa Ngôn Ngữ (`durableParityEngine.ts` <-> `DurableParityEngine.cs`)
Được kiểm chứng chéo qua `tests/golden_vectors.json` (48 test Vitest + suite `GoldenVectorsParityTests.cs` trong xUnit):
- `computeReplayStateProjection`: Tính dấu vân tay SHA-256 của toàn bộ trạng thái sau phát lại.
- `computeDecorrelatedJitterSchedule`: Sử dụng bộ trộn 32-bit kiểu Murmur3 finalizer (`mixUint32` với hằng số `0x9e3779b9`, `0x85ebca6b`, `0xc2b2ae35`) để sinh lịch thử lại giống hệt nhau giữa C# và TypeScript.
- `evaluateWorkflowDeterminism`: Kiểm định phiên bản vá kiểu Temporal `GetVersion` (`DETERMINISTIC_OK`, `COMPATIBLE_LEGACY_BRANCH`, `COMPATIBLE_PATCHED_BRANCH`, `NON_DETERMINISM_ERROR`, `HISTORY_TRUNCATION_ERROR`, `UNSUPPORTED_VERSION_ERROR`).
- `evaluateIdempotencyFenceSequence`: Kiểm định khóa chống trùng theo cặp `(tenantId, idempotencyKey)`, hàm băm payload và TTL (`201`, `200`, `422`).

---

## 4. Đường Ống Đồ Họa 3D WebGL2 & Chống Lag 60 FPS / 3D Rendering & Performance Strategy

### 4.1 Ánh Sáng & Vật Liệu (0 PointLights + 3 Pre-Baked PMREM + 6 PBR Stacks)
- **Tuyệt đối 0 `THREE.PointLight`**: Toàn bộ Hầm Chronicle được chiếu sáng bởi 3 môi trường PMREM IBL dựng thủ tục một lần duy nhất lúc khởi tạo (`AtelierSoftboxPMREM`, `ClinicalDaylightPMREM`, `ObsidianLabPMREM` — chi phí chuyển đổi `0ms`, không tải HDRI ngoài) kết hợp 1 `DirectionalLight` chính đổ bóng, 1 `HemisphereLight` phủ môi trường và 1 `DirectionalLight` tạo viền rim.
- **6 Bộ Vật Liệu PBR Thủ Tục (`proceduralPbrFoundry.ts`)**: Sinh 24+ `THREE.DataTexture` độc lập (`normalStrength <= 0.65`) cho Đá Travertine Ý, Bê Tông Kiến Trúc, Đồng Xước Fluted Bronze, Đồng Thau Champagne Gold, Titan Xước và Bo Mạch Đồng PCB — toàn bộ đăng ký trong `DisposableRegistry`.
- **5 Custom GLSL Shaders Hoạt Động Song Song**:
  1. `PacketStreamBusGLSL` (`chronicleShaders.ts`): Dòng gói tin quang học 4 chế độ màu + Fresnel trên đường ray bus và vòm replay.
  2. `SagaRollbackWaveGLSL` (`chronicleShaders.ts`): Màn sóng thể tích gợn hình sin đảo chiều khi bù trừ LIFO.
  3. `EventTapeSpineGLSL` (`chronicleShaders.ts`): Băng từ sự kiện SHA-256 dưới sàn kính, đổi đỏ ngay tại điểm `uTamperPos` khi bị sửa lén.
  4. `IdempotencyFenceGLSL` (`chronicleShaders.ts`): Trường lực rào chắn tại cổng đầu cầu kèm xung sốc `uShockProgress` khi đẩy lùi zombie probe.
  5. `SectionCutawayGLSL` (`glslShaderLibrary.ts`): Mặt cắt động `SectionPlaneController` xẻ gọn vỏ giáp Buồng 2, 3, 4 xuống cao độ `y = 0.94`.

### 4.2 Tối Ưu Draw Calls & Bộ Đệm Không Cấp Phát (Zero-Alloc rAF)
- Mọi chi tiết lặp lại đều dùng `THREE.InstancedMesh`: 36 khối băm SHA-256, 64 răng bánh xe Timer, 18 gói sự kiện đang chảy, trụ đỡ, bệ đồng, vòng vương miện và vỏ thạch anh.
- `StageScratchPool` cấp phát trước toàn bộ `Vector2`, `Vector3`, `Matrix4`, `Quaternion`, `Color`, `Raycaster`, `Box3`, `Frustum` để vòng lặp hoạt ảnh chạy **0 cấp phát bộ nhớ tạm** (không kích hoạt GC pause).
- Thẻ ghim `calloutCardRef` cập nhật trực tiếp qua `style.transform = translate3d(...)` thay vì gọi `React.setState` trong `rAF`.

### 4.3 Chiến Lược Chống Lag Hai Tầng GPU & SwiftShader (`StudioStageRuntime.ts`)
- **Nhận diện phần cứng tự động (`detectRenderTier`)**: Phân biệt `high-gpu` (`maxDpr <= 2.0`, shadow `2048px` `PCFSoftShadowMap`, `shadowAutoUpdate: true`) và `balanced-swiftshader` (`maxDpr: 1.0`, shadow `512px` tĩnh, `shadowAutoUpdate: false`).
- **Đồng bộ không chặn WebGL2 `fenceSync`**: Trên SwiftShader, mỗi khung gọi `gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)` + `gl.flush()`, kiểm tra trạng thái `gl.SIGNALED` ở nhịp sau và nhường trình kết hợp bằng bộ đệm nghỉ `170ms` (`preserveDrawingBuffer: false`) giúp khung hình và ảnh chụp trình duyệt luôn phản hồi tức thì.
- **Tự hạ tải thích ứng trên GPU tích hợp**: Theo dõi chuỗi khung chậm (`_w15Dt > 24ms`) để tự động chuyển shadow map sang tĩnh và hạ tỷ lệ `hwDprScale` (`0.85 -> 0.72`).
- **Tạm dừng 0% GPU khi không cần thiết**: Tự động dừng `rAF` qua `document.visibilitychange`, `IntersectionObserver` (`threshold: 0.05`), `wheel/scroll` burst deferral (`220ms`), và sự kiện `tvt:pause-bg-webgl` khi người dùng mở `ProjectDocsDrawer`.
- **Dọn dẹp GPU triệt để**: `dispose()` duyệt `scene.traverse()` giải phóng toàn bộ geometry, material, 9 khe PBR texture, `WebGLSync`, observer và listener.

---

## 5. Phân Tách Bundle & Bảo Mật OWASP Strict CSP / Chunking & Security

- **Khởi tải T=0 siêu gọn**: `ChronicleVaultStage3D`, `DeepWorkbench` (trì hoãn `+200ms`), và `ProjectDocsDrawer` (chỉ tải khi bấm mở) đều dùng `React.lazy` + `Suspense`; PGlite WASM (`vendor-pglite`) chỉ tải khi người dùng yêu cầu truy vấn SQL.
- **OWASP Strict CSP (`index.html`)**:
  ```text
  default-src 'self';
  script-src 'self' 'wasm-unsafe-eval';
  style-src 'self' 'unsafe-inline';
  font-src 'self' data:;
  img-src 'self' data: blob:;
  connect-src 'self' data: blob:;
  worker-src 'self' blob:;
  object-src 'none';
  base-uri 'self';
  form-action 'self';
  ```
- **Chống XSS & SAST tuyệt đối**: 0 lời gọi `innerHTML`, `eval`, `new Function`, `document.write`; canvas gắn vào DOM qua `container.replaceChildren(canvas)`; trình đọc tài liệu render Markdown 100% bằng cây React JSX thuần và chỉ chấp nhận liên kết `http://` / `https://`; **0 `backdrop-filter`** và **0 UI emoji** trên toàn bộ mã nguồn.
