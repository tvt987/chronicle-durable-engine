# 01 // TỔNG QUAN DỰ ÁN / PROJECT OVERVIEW

> **CHRONICLE v3.0** — Nền tảng thực thi bền vững đẳng cấp Temporal (Temporal-Class Durable Execution), chuỗi sự kiện băm SHA-256, bù trừ Saga LIFO, bánh xe Timer băm O(1), rào chắn Epoch đơn điệu (`409 STALE_FENCING_TOKEN`) và bàn kỹ thuật PostgreSQL 17 (`PGlite` WASM) chạy trực tiếp trên trình duyệt.

---

## 1. Bài Toán Doanh Nghiệp Thực Tế / Real-World Domain Problem

### Tiếng Việt
Trong các hệ thống thanh toán bán lẻ và tài chính chịu tải cao (mô phỏng theo quy mô kho bạc chuỗi 700+ siêu thị `ACC-CONCUNG-01` và tài khoản ký quỹ B2B `ACC-US-ESCROW-02`), mỗi giao dịch quyết toán phải điều phối nhiều ranh giới dịch vụ độc lập: tạm giữ thanh khoản, chấm điểm gian lận, ghi nợ sổ cái, khóa tồn kho đa kho, phát sự kiện Kafka/ServiceBus và xuất biên nhận mật mã. Các kiến trúc microservice thông thường dễ sụp đổ ở 5 điểm gãy cốt lõi:

1. **Trừ Tiền Kép Khi Worker Bị `SIGKILL` Giữa Chừng**: Khi pod bị giết đột ngột tại Bước 3 (`DebitLedger`), việc chạy lại quy trình từ đầu mà không có bộ máy phát lại sự kiện xác định (deterministic replay) sẽ thực thi lại tác dụng phụ và làm sai lệch số dư khách hàng.
2. **Lệch Dữ Liệu Dual-Write (CSDL vs Message Broker)**: Ghi PostgreSQL thành công nhưng đứt kết nối trước khi gửi Kafka khiến hạ nguồn mất sự kiện vĩnh viễn; giải pháp hai pha phân tán (2PC) lại làm sụp đổ thông lượng hệ thống.
3. **Trạng Thái Dở Dang Khi Gặp Lỗi Độc (Poison Fault)**: Khi một lỗi nghiệp vụ không thể thử lại xảy ra tại Bước 5 (`PublishOutbox`), mọi thay đổi trước đó bắt buộc phải hoàn tác theo đúng thứ tự ngược LIFO (`ReleaseInventory -> RefundLedger -> ReleaseFunds`).
4. **Mất Hẹn Giờ Ngủ Khi Sập Node & Bão Misfire Cron**: Dùng `Task.Delay` trong RAM làm mất hoặc đặt lại mốc hẹn giờ sau `SIGKILL`; khi cụm hồi phục sau sự cố mạng 25 phút, việc bắn dồn hàng trăm tick bị lỡ gây nghẽn cổ chai CSDL.
5. **Ghi Đè Split-Brain Từ Zombie Worker & Cache Stampede**: Khóa phân tán thuần túy không ngăn được worker cũ bị treo GC pause (15 giây) tỉnh dậy ghi đè lên giao dịch của leader mới (bài toán fencing của Martin Kleppmann); đồng thời hàng trăm yêu cầu hụt cache đồng thời sẽ đánh sập PostgreSQL gốc.

### English
In high-throughput retail settlement and fintech pipelines (modeled on a 700+ store enterprise treasury `ACC-CONCUNG-01` and global B2B escrow `ACC-US-ESCROW-02`), every settlement spans six independent boundaries: fund reservation, risk scoring, ledger debit, inventory locking, broker publication, and cryptographic receipt issuance. Conventional orchestrators break under five classic distributed failure modes:

1. **Duplicate Debits Across Mid-Flight `SIGKILL`**: Restarting a killed worker at Step 3 (`DebitLedger`) without deterministic log replay re-executes external side effects and corrupts ledger balances.
2. **Dual-Write Drift Between Database and Broker**: Committing to PostgreSQL and publishing to Kafka/ServiceBus in separate operations causes silent message loss or phantom events; distributed 2PC destroys throughput.
3. **Partial State Corruption on Poison Faults**: When a non-retryable invariant breach strikes at Step 5 (`PublishOutbox`), committed steps must unwind strictly in reverse LIFO order (`ReleaseInventory -> RefundLedger -> ReleaseFunds`).
4. **Volatile Sleep Timers & Cron Misfire Storms**: In-memory sleep timers reset or disappear on crashes, while naive cron catch-up unleashes thundering herds after multi-minute cluster outages.
5. **Split-Brain Zombie Writes & Cache Stampedes**: Distributed locks alone cannot block a GC-paused zombie worker from mutating storage after lease expiration, and concurrent cache misses can saturate the origin database.

---

## 2. Mục Tiêu Hệ Thống & Kiến Trúc Polyglot Monorepo / System Goals & Monorepo Scope

Chronicle là một **monorepo tham chiếu đa ngôn ngữ (polyglot reference monorepo)** kết hợp giữa nhân thực thi backend `.NET 10 Native-AOT` và bàn điều khiển tương tác `Chronicle Studio v3.0` chạy độc lập trên trình duyệt (zero external backend required for live audit):

| Thành Phần / Component | Đường Dẫn / Path | Vai Trò Cốt Lõi / Core Responsibility |
| :--- | :--- | :--- |
| **`.NET 10` Durable Kernel** | `services/chronicle-kernel-dotnet/` | Minimal API Native-AOT (`Chronicle.Api`), lõi `DurableSagaEngine`, `ImmutableEventLog`, `DurableTimerEngine`, `FencingTokenEngine`, `HybridCacheStampedeShield`, `DurableParityEngine`. |
| **OpenAPI 3.1.0 & ADRs** | `openapi/openapi.yaml`, `docs/ADR-001..003.md` | Hợp đồng REST chính thức phiên bản `3.0.0` cùng 3 tài liệu quyết định kiến trúc (ADR). |
| **Cross-Language Golden Vectors** | `tests/golden_vectors.json` | Bộ vector chuẩn dùng chung giữa xUnit (`.NET 10`) và Vitest (`TypeScript`), bảo chứng tương đương từng bit (bit-exact parity). |
| **Chronicle Studio Web UI** | `web/chronicle-studio/` | Ứng dụng React 19 + Three.js WebGL2 3D Vault Hall + PostgreSQL 17 WASM (`@electric-sql/pglite`) + 6 tab kiểm chứng kỹ thuật chuyên sâu. |

---

## 3. Các Năng Lực Chủ Lực / Flagship Capabilities

### 3.1 Thực Thi Bền Vững & Chuỗi Băm SHA-256 (`DurableSagaEngine` + `ChronicleRuntime`)
- Quy trình quyết toán 6 bước xác định: `ReserveFunds -> FraudScore -> DebitLedger -> LockInventory -> PublishOutbox -> EmitReceipt`.
- Mỗi ranh giới hoạt động ghi một sự kiện bất biến vào nhật ký chỉ-ghi (append-only) nối chuỗi bằng hàm băm `SHA-256` khởi đầu từ `GENESIS_HASH` (64 ký tự `0`). Mọi sửa đổi lén lút trên payload đều làm gãy chuỗi băm và bật cảnh báo đỏ `TAMPER #seq`.
- Khi tiêm lỗi `SIGKILL` tại Bước 3, phiên khôi phục (`Reboot & Replay Log`) đọc lại Bước 1–2 từ nhật ký với **0 tác dụng phụ trùng lặp (0 duplicate debits)** và thực thi tiếp Bước 3–6.

### 3.2 Bù Trừ Saga LIFO & Transactional Outbox + DLQ
- Lỗi độc (Poison Fault) tại Bước 5 tự động kích hoạt hoàn tác ngược LIFO: `ReleaseInventory -> RefundLedger -> ReleaseFunds`, trả lại nguyên vẹn số dư và tăng `rowVersion` lạc quan.
- Bản ghi `OutboxMessage` được lưu nguyên tử trong cùng giao dịch sự kiện (triệt tiêu 100% dual-write), hỗ trợ phát sự kiện (`PENDING -> DISPATCHED`) và cách ly hàng đợi chết (`DEAD_LETTERED` sau 3 lần lỗi broker liên tiếp).

### 3.3 Bánh Xe Timer Băm O(1) & Chính Sách Misfire (`DurableTimerEngine`)
- Bánh xe thời gian 64 rãnh (`wheelSlots = 64`, `tick = 60s`) định vị điểm kích hoạt trong thời gian `O(1)` theo `(wheelSlot, wheelRound)`.
- Hỗ trợ biểu thức cron 5 trường UTC đầy đủ và 3 chính sách misfire tường minh: `SKIP` (bỏ qua ngoài cửa sổ ân hạn `5s`), `FIRE_ONCE` (gộp toàn bộ tick bị lỡ thành đúng 1 lần chạy mới nhất), và `CATCH_UP` (chạy bù tuần tự có khóa idempotency theo từng tick, bảo đảm không rơi kỳ thanh toán).

### 3.4 Rào Chắn Epoch Đơn Điệu 409 & Đồng Bộ Đa Vùng (`FencingTokenEngine`)
- Cấp phát lease gắn với token kỷ nguyên tăng nghiêm ngặt (`CurrentEpoch: 1, 2, 3...`) và đồng bộ đa số (`quorum >= 2/3`) trên 3 vùng hoạt động song song: `ap-southeast-1`, `us-east-1`, `eu-central-1`.
- Chặn đứng mọi ghi đè từ zombie worker cầm token cũ bằng mã HTTP **`409 STALE_FENCING_TOKEN`** với **0 byte biến đổi sổ cái**, đồng thời ghi vết kiểm toán vào chuỗi sự kiện SHA-256.

### 3.5 PostgreSQL 17 Thật Trên Trình Duyệt & Phòng Thủ Stampede `.NET 10 HybridCache`
- Khởi chạy PostgreSQL 17 WebAssembly thực thụ (`@electric-sql/pglite`) theo yêu cầu, đồng bộ giao dịch `BEGIN/COMMIT` vào 5 bảng (`ledger_accounts`, `workflow_events`, `outbox_messages`, `durable_timers`, `fencing_audit_log`), cho phép chạy trực tiếp `EXPLAIN ANALYZE`, truy vấn `JSONB` và `CTE + Window Functions`.
- Mô phỏng `.NET 10 HybridCache` hợp nhất `N` (`16..2000`) yêu cầu hụt cache đồng thời thành đúng **1** truy vấn CSDL gốc (single-flight coalescing), kèm nút xuất `SignedAuditDossier` JSON có chữ ký SHA-256.

---

## 4. Thế Giới Sống 3D Trong Hầm Chronicle / Horological Vault Automata 3D

Sân khấu 3D `ChronicleVaultStage3D` dựng nên **Chronicle Durable Saga Vault Hall** với hệ máy đồng hồ cơ học Thụy Sĩ bằng đồng thau và đá obsidian do `ChronicleActivityDirector` cùng `LivingChronicleActors` điều khiển (**0 PointLights**, không cấp phát bộ nhớ trong vòng lặp `rAF`):

- **Articulated Horological Brass WAL-Recorder Stylus Arm & Spinning SHA-256 Chronometer Gear (Tay Khắc WAL Đồng Thau & Bộ Bánh Răng Chronometer SHA-256)**: Lắp đặt trên bệ bát giác đá obsidian cạnh Bảng Replay, trang bị bánh răng chủ 20 răng ăn khớp bánh răng thoát 12 răng và bánh xe cân bằng dao động cơ học; cánh tay khắc 3 trục đưa đầu bút quang học lục bảo/vàng quét dấu lên trống sự kiện đang chạy, và lập tức đảo chiều tạo cung tua hổ phách khi gặp `2. SIGKILL @ Step 3` hoặc `3. Reboot & Replay Log`.
- **Automated Event-Capsule Pneumatic Rail Shuttle & Self-Healing Failover Relay Crane (Ray Khoang Sự Kiện Khí Nén & Cần Cẩu Dự Phòng Tự Phục Hồi)**: Giàn ray dẫn hướng đồng thau trên cao nối xuyên suốt cả 6 trống Saga với 3 khoang sự kiện đồng thau-lam trượt mượt trong ống chân không thạch anh khói, cùng cần cẩu dự phòng 3 ngàm tự động khóa chặt Bước 3 khi sập node và đảo chiều mượt từ phải sang trái trong pha hoàn tác LIFO Saga Compensation.
- **Illuminated WAL Recorder & Replay Console**: Bàn điều khiển 4 phím pha phát sáng (Vàng / Đỏ / Lam / Lục Bảo), màn hình canvas hiển thị dải trống checkpoint SHA-256 6 bước kèm sóng tái chạy, và vòng hologram xoay phía trên.
- **Crash-Recovery Worker Pod**: Buồng worker nổi trên bệ bát giác với vỏ trụ thạch anh, hai vòng con quay hồi chuyển, vòng cảnh báo đỏ bung rộng khi gặp `SIGKILL` và vòng quét phục hồi màu lam quét dọc thân pod khi tái chạy từ snapshot.
- **Deterministic Replay Wave Rings & Snapshot Vault Seal Crowns**: 3 vòng sóng tái chạy quét dọc cầu 6 bước, 18 gói sự kiện (`InstancedMesh`, 1 draw call) chạy dọc đường bus quang học, 2 tia bảo vệ idempotency và 3 vương miện niêm phong mật mã xác thực 0 mất mát.

---

## 5. Giá Trị Kinh Doanh & Chỉ Số Kỹ Thuật / Business & Engineering ROI

| Chỉ Số / Metric | Hệ Thống Thông Thường / Baseline | Chronicle v3.0 | Giá Trị Thực Tế / Impact |
| :--- | :--- | :--- | :--- |
| **Trừ tiền kép khi `SIGKILL`** | Có thể xảy ra (`>= 1` lần) | **0 duplicate debits** | Bảo toàn tuyệt đối tính toàn vẹn tài chính |
| **Ghi đè Split-Brain (Zombie)** | Có thể lọt qua lock hết hạn | **0 mutations (`HTTP 409`)** | Triệt tiêu sai lệch sổ cái đa vùng |
| **Truy vấn DB khi 500 cache miss** | `500` DB hits (queueing spike) | **`1` DB hit** (`499` coalesced) | Giảm mạnh độ trễ P99 và bảo vệ PostgreSQL |
| **Cold Start / Container Image** | `385ms` JIT / `184.0 MB` | **`14ms` Native AOT / `12.4 MB`** | Tăng tốc scale-out Kubernetes, giảm chi phí hạ tầng |
| **Độ phủ kiểm thử tự động** | Kiểm thử đơn lẻ từng tầng | **111+ Vitest + 68 xUnit + Golden Vectors** | Đảm bảo tương đương xác định giữa `.NET 10` và `TypeScript` |
| **Khả năng kiểm toán (Audit)** | Log rời rạc không băm chuỗi | **SHA-256 chain + Signed JSON Dossier** | Phát hiện can thiệp CSDL ngay tại chuỗi sự kiện bị sửa |
