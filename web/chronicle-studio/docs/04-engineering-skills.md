# 04 // KỸ NĂNG KỸ THUẬT ĐÃ DÙNG / ENGINEERING SKILLS MATRIX

> Bản đồ năng lực **Solution Architect & Principal/Senior Full-Stack Engineer** được chứng minh trực tiếp qua mã nguồn, kiến trúc và bộ kiểm chứng tự động trong kho lưu trữ `chronicle-durable-engine`.

---

## 1. Ma Trận Năng Lực Cốt Lõi / Core Engineering Competencies

### 1.1 Kiến Trúc Hệ Thống Phân Tán & Độ Tin Cậy Tài Chính (Distributed Systems & Financial Reliability)
- **Thực thi bền vững & Event Sourcing bất biến**: Thiết kế động cơ phát lại xác định sau sự cố `SIGKILL`, bảo đảm bất biến **0 trừ tiền kép (0 duplicate debits)** thông qua chuỗi sự kiện băm `SHA-256` chỉ-ghi có khóa `idempotencyKey`.
- **Mẫu Saga bù trừ LIFO & Transactional Outbox**: Loại bỏ hoàn toàn bài toán dual-write giữa CSDL quan hệ và Kafka/ServiceBus, thiết kế hàng đợi thử lại kèm cách ly Dead-Letter Queue (`DEAD_LETTERED` sau 3 lần lỗi).
- **Lập lịch thời gian chịu lỗi (Fault-Tolerant Scheduling)**: Cài đặt bánh xe thời gian băm 64 rãnh độ phức tạp `O(1)` (`wheelSlot`, `wheelRound`), bộ phân tích cron 5 trường UTC, điểm lưu giấc ngủ chống `SIGKILL` và 3 chính sách kiểm soát bão misfire (`SKIP`, `FIRE_ONCE`, `CATCH_UP`).
- **Chống ghi đè Split-Brain theo chuẩn Kleppmann**: Cài đặt cơ chế cấp phát lease có token kỷ nguyên tăng đơn điệu (`Monotonic Epoch Fencing`), đồng bộ đa số `>= 2/3` trên 3 vùng active-active (`ap-southeast-1`, `us-east-1`, `eu-central-1`) và chặn zombie commit bằng `HTTP 409 STALE_FENCING_TOKEN`.
- **Kiểm soát tiến hóa workflow & chống bão thử lại**: Thiết kế bộ phát hiện bất xác định (`GetVersion` patch auditing), bộ lọc chống trùng theo payload SHA-256 + TTL (`201`/`200`/`422`), và lịch thử lại `Decorrelated Jitter` tái lập hoàn toàn bằng hạt giống xác định.

### 1.2 Kỹ Thuật Hệ Thống `.NET 10` & Native AOT (`.NET 10` High-Performance Engineering)
- **Kỷ luật biên dịch 0 cảnh báo & sẵn sàng Native AOT**: Cấu hình nhất quán `<IsAotCompatible>true</IsAotCompatible>`, `<EnableTrimAnalyzer>true</EnableTrimAnalyzer>`, `<EnableRequestDelegateGenerator>true</EnableRequestDelegateGenerator>` và `<TreatWarningsAsErrors>true</TreatWarningsAsErrors>` trên cả `Chronicle.Core` và `Chronicle.Api`.
- **Tối ưu bộ nhớ & tránh Cache Stampede**: Sử dụng `WebApplication.CreateSlimBuilder`, DTO bất biến `[ImmutableObject(true)]`, `System.Text.Json` Source Generation (`ChronicleJsonContext`), `ArrayBufferWriter<byte>` zero-copy và cơ chế gom yêu cầu single-flight `.NET 10 HybridCache`.
- **Thiết kế API theo hợp đồng & Container hóa an toàn**: Mô tả đầy đủ các điểm cuối qua OpenAPI `3.1.0` (`openapi/openapi.yaml`), đóng gói Docker đa tầng (`sdk:10.0` -> `aspnet:10.0`), chạy quyền không phải root (`USER $APP_UID`), tắt kênh chẩn đoán thừa (`DOTNET_EnableDiagnostics=0`) và gắn `HEALTHCHECK` chuẩn sản xuất.

### 1.3 Kỹ Thuật Dữ Liệu & CSDL Local-First Trên Trình Duyệt (Data Engineering & PGlite PG17)
- **Vận hành PostgreSQL 17 WASM thực thụ**: Tích hợp `@electric-sql/pglite` theo cơ chế lazy-boot có dự phòng mượt (`FALLBACK_MEMORY`), đồng bộ toàn bộ 5 bảng (`ledger_accounts`, `workflow_events`, `outbox_messages`, `durable_timers`, `fencing_audit_log`) trong một giao dịch ACID `BEGIN / COMMIT / ROLLBACK`.
- **Thiết kế lược đồ & tối ưu truy vấn SQL**: Áp dụng kiểu dữ liệu `JSONB`, chỉ mục B-Tree kết hợp (`idx_wf_events_wf(workflow_id, seq_id)`), khóa lạc quan `row_version`, kiểm chứng kế hoạch thực thi thật qua `EXPLAIN ANALYZE` và truy vấn phân tích `CTE + Window Functions`.

### 1.4 Đồ Họa 3D Thời Gian Thực, GLSL Shaders & Tối Ưu Hiệu Năng (3D Graphics & Performance)
- **Tạo hình & chiếu sáng vật lý không dùng PointLight**: Dựng sân khấu kiến trúc Three.js WebGL2 dùng 3 cubemap PMREM dựng thủ tục (`0ms` chuyển đổi), 6 bộ vật liệu PBR thủ tục (24+ `DataTexture`) và 5 custom GLSL shaders (`PacketStreamBusGLSL`, `SagaRollbackWaveGLSL`, `EventTapeSpineGLSL`, `IdempotencyFenceGLSL`, `SectionCutawayGLSL`).
- **Tối ưu GPU & chống nghẽn SwiftShader**: Áp dụng `InstancedMesh` tối thiểu hóa draw calls, `StageScratchPool` triệt tiêu cấp phát rác trong `rAF`, hàng đợi đồng bộ WebGL2 `gl.fenceSync` không chặn, tự hạ tải thích ứng trên GPU tích hợp, dừng 0% GPU khi ẩn tab / ngoài khung nhìn / mở modal (`tvt:pause-bg-webgl`), kiểm tra 5 tia tầm nhìn Hero (`evaluateHeroLineOfSight`) và giải phóng tài nguyên GPU toàn phần qua `DisposableRegistry`.

### 1.5 Kiến Trúc Frontend React 19, UX & Kể Chuyện Tương Tác (Frontend & Interactive Storytelling)
- **Kiến trúc React 19 + TypeScript 5.8 + Tailwind v4**: Chia nhỏ mã nguồn có kỷ luật (`React.lazy`, `Suspense`, Vite `manualChunks`), bảo đảm lần vẽ đầu tiên `T=0` không bị chặn bởi WASM hay module phân tích nặng.
- **Đạo diễn trạng thái xác định (Finite-State Choreography)**: Thiết kế `ChronicleActivityDirector` với nội suy hàm mũ bất biến khung hình (`1 - exp(-speed * dt)`, `dt <= 0.05s`) điều khiển đồng bộ 4 pha diễn hoạt Thế Giới Sống và hệ cơ cấu đồng hồ 3D.
- **Trình đọc tài liệu thuần JSX & Song ngữ 100%**: Tự xây dựng bộ phân tích Markdown sang React JSX thuần (không dùng mã HTML thô), bảo toàn đối xứng 100% khóa dịch `EN / VI` (`110+` khóa đã kiểm thử tự động), hỗ trợ phím tắt toàn cục có bộ lọc bảo vệ ô nhập liệu và CSS chống bẫy cuộn (`overflow-x: clip`, `.scroll-contain`).

### 1.6 Bảo Mật, Kiểm Thử Đa Tầng & Kỷ Luật Chất Lượng (Security & QA Engineering)
- **Bảo mật phòng thủ chiều sâu (OWASP)**: Cấu hình CSP nghiêm ngặt (`default-src 'self'`, `'wasm-unsafe-eval'` không kèm `'unsafe-eval'` cho JS, `object-src 'none'`), chặn XSS từ cấp kiểm thử SAST tự động, và xuất hồ sơ kiểm toán JSON ký SHA-256.
- **Kiểm chứng chéo đa ngôn ngữ & QA trực quan**: Kết hợp 4 tầng kiểm thử: xUnit (`.NET 10` — 68 tests), Vitest (`TypeScript` — 111+ tests bao gồm golden vectors, SAST/CSP và Wave 9/11 smoothness guards), kiểm tra kiểu `tsc --noEmit`, và Playwright kiểm chứng không lỗi console / `0px` tràn ngang trên cả màn hình máy tính (`1440x900`) và di động (`390x844`).

---

## 2. Bảng Truy Vết Kỹ Năng <-> Tệp Nguồn Thực Tế / Skills-to-Code Traceability Matrix

| Nhóm Kỹ Năng / Skill Domain | Tệp Nguồn Minh Chứng / Concrete Files in Repo | Kiểm Chứng Tự Động / Automated Verification |
| :--- | :--- | :--- |
| **Durable Execution & SHA-256 Chain** | `src/engines/chronicleEngine.ts`, `Chronicle.Core/DurableSagaEngine.cs`, `ImmutableEventLog.cs` | `chronicleEngine.test.ts`, `ChronicleKernelTests.cs` |
| **O(1) Timer Wheel & 409 Fencing** | `src/engines/timersFencingEngine.ts`, `Chronicle.Core/DurableTimerEngine.cs`, `FencingTokenEngine.cs` | `timersFencingEngine.test.ts`, `DurableTimerEngineTests.cs`, `FencingTokenEngineTests.cs` |
| **Cross-Language Bit-Exact Parity** | `src/engines/durableParityEngine.ts`, `Chronicle.Core/DurableParityEngine.cs`, `tests/golden_vectors.json` | `goldenVectors.test.ts` (48 tests), `GoldenVectorsParityTests.cs` |
| **Real In-Browser PostgreSQL 17** | `src/engines/pgliteEngine.ts`, `src/components/tabs/PgliteWorkbenchTab.tsx` | `chronicleEngine.test.ts` (PGlite sync & 6 SQL presets) |
| **WebGL2 PBR, PMREM & 5 GLSL Shaders** | `src/graphics/chronicleVaultScene.ts`, `chronicleShaders.ts`, `proceduralPbrFoundry.ts`, `proceduralPmrem.ts` | `wave9Smoothness.test.ts` (0 PointLights, 5 GLSL, 3 PMREM) |
| **Living World 3D Choreography** | `src/engines/chronicleActivityDirector.ts`, `src/graphics/livingChronicleActors.ts` | `chronicleActivityDirector.test.ts` (7 tests) |
| **60 FPS SwiftShader & GPU Lifecycle** | `src/graphics/studioStageRuntime.ts`, `src/components/ChronicleVaultStage3D.tsx` | `wave9Smoothness.test.ts` (`fenceSync`, `dispose()`, scroll guard) |
| **OWASP CSP, SAST, i18n & Docs UX** | `index.html`, `src/i18n/translations.ts`, `src/components/ProjectDocsDrawer.tsx` | `securityAndContract.test.ts`, `projectDocs.test.ts`, Playwright `qa_docs.py` |
| **`.NET 10` AOT, OpenAPI & Docker** | `Chronicle.Api/Program.cs`, `Chronicle.Api.csproj`, `openapi/openapi.yaml`, `Dockerfile` | `securityAndContract.test.ts`, `ChronicleApiIntegrationTests.cs` |

---

## 3. Vai Trò & Định Vị Kỹ Sư / Engineering Role Fit

Dự án `chronicle-durable-engine` phản ánh trực tiếp năng lực triển khai ở cấp độ **Solution Architect / Principal Full-Stack .NET + TypeScript Engineer** cho các hệ thống:
- Thanh toán, ví điện tử, sổ cái tài chính và chuỗi cung ứng bán lẻ yêu cầu **độ chính xác tài chính tuyệt đối (zero double-spending, zero dual-write drift)**.
- Nền tảng điều phối quy trình dài hạn (durable workflow orchestration), xử lý sự kiện theo lịch cron chịu lỗi và triển khai đa vùng active-active.
- Bàn điều khiển kỹ thuật số (digital twin control planes) kết hợp trực quan hóa 3D thời gian thực đạt chuẩn hiệu năng 60 FPS với khả năng truy vấn và kiểm toán trực tiếp ngay trên trình duyệt.
