# 02 // HƯỚNG DẪN SỬ DỤNG / USER GUIDE

> Hướng dẫn thao tác chi tiết trên **Chronicle Studio v3.0** — từ điều khiển sân khấu 3D Durable Vault, thanh diễn hoạt Thế Giới Sống 4 pha, tiêm lỗi `SIGKILL` / `Poison Fault` / `Split-Brain 409`, đến chạy truy vấn SQL PostgreSQL 17 thật ngay trên trình duyệt.

---

## 1. Khởi Động Nhanh & Thanh Tiêu Đề / Quick Orientation & Top Masthead

Ngay khi mở ứng dụng, Chronicle Studio tự động chạy vết khởi động xác định (`WF-BOOT-DEMO`): hệ thống mô phỏng sự cố `SIGKILL` tại Bước 3 (`DebitLedger`), sau đó phục hồi bằng cách phát lại 2 bước đã lưu trong nhật ký (`ReserveFunds`, `FraudScore`) và chạy mới 4 bước còn lại với **0 lần trừ tiền kép**. Đồng thời, `DurableTimerRuntime` và `FencingTokenRuntime` nạp sẵn trạng thái mẫu để sân khấu 3D hiển thị đầy đủ dữ liệu ngay tại `T=0` mà không bị trễ bởi WASM hay mạng.

Thanh tiêu đề phía trên (Top Masthead) cung cấp các nút tác vụ nhanh:

| Nút / Chỉ Báo | Chức Năng (VI) | Function (EN) |
| :--- | :--- | :--- |
| **`PG17: READY` / `LIVE`** | Nhảy xuống Tab SQL và tự động khởi chạy PostgreSQL 17 WASM. | Jump to SQL tab and lazy-boot in-browser PostgreSQL 17 WASM. |
| **`SHA-256 (N)` / `TAMPER #seq`** | Theo dõi tính toàn vẹn mật mã trực tiếp của toàn bộ `N` sự kiện. | Live SHA-256 hash-chain integrity monitor across all `N` events. |
| **`Deep Workbench` / `Bàn Kỹ Thuật`** | Cuộn nhanh xuống 6 tab kiểm chứng kỹ thuật chuyên sâu bên dưới. | Jump to the below-the-fold 6-tab Deep Engineering Workbench. |
| **`Docs & Tech` / `Tài Liệu`** | Mở trình đọc 4 tài liệu kỹ thuật tích hợp (tự động tạm dừng WebGL nền). | Open the embedded 4-doc dossier reader (pauses background WebGL). |
| **`VI` / `EN`** | Chuyển đổi song ngữ toàn bộ giao diện (phím tắt `L`). | Toggle full English / Vietnamese UI translations (hotkey `L`). |
| **`?`** | Mở bảng tra cứu nhanh các phím tắt điều khiển. | Open the Command Deck keyboard shortcuts legend modal. |

---

## 2. Điều Khiển Sân Khấu 3D Vault Hall / 3D Stage Controls

### 2.1 Camera, Xoay, Thu Phóng & Chọn Bước Saga
- **Xoay góc nhìn (Orbit)**: Nhấn giữ chuột trái và kéo trên sân khấu 3D để xoay mượt quanh 6 buồng Saga, hầm băng sự kiện ngầm, tay khắc WAL đồng thau và giàn ray khoang sự kiện khí nén.
- **Thu phóng (Zoom)**: Giữ `Ctrl` / `Meta` / `Alt` + cuộn chuột, hoặc bấm cặp nút `+` / `-` ở góc trên phải khung 3D. Cuộn chuột thông thường (không giữ phím bổ trợ) luôn cuộn trang mượt mà, không bao giờ gây bẫy cuộn (zero scroll-trap).
- **Chọn buồng kiểm tra (Raycast & Precision Callout Pin)**: Di chuột hoặc nhấp trực tiếp vào bất kỳ buồng 3D nào (hoặc bấm 6 thẻ `01 ReserveFunds` .. `06 EmitReceipt` dưới đáy sân khấu) để ghim thẻ thông số chi tiết. Nhấp vào `03 DebitLedger` sẽ tự động chuyển camera về góc cận cảnh `Step-3`.
- **Tạm dừng / Tiếp tục 3D**: Nhấp vào nhãn thông số `60 FPS` ở góc trên phải hoặc nhấn phím `Space`.

### 2.2 Bộ Ánh Sáng PMREM & Góc Máy / Lighting & Camera Presets
- **3 Chế Độ Ánh Sáng PMREM (Chuyển đổi 0ms, không tải HDRI ngoài)**:
  1. `Atelier` (`Xưởng`): Ánh sáng softbox đồng ấm đặc trưng xưởng chế tác.
  2. `Noon` (`Ngày`): Ánh sáng ban ngày độ tương phản cao (đồng bộ chuyển toàn bộ giao diện sang nền sáng dễ đọc khi trình chiếu).
  3. `Obsidian` (`Hầm`): Phòng lab tối sâu với đèn viền hổ phách nổi bật.
- **4 Góc Máy Thiết Lập Sẵn**:
  1. `Hero` (`Cầu`): Toàn cảnh 3/4 bao quát 6 buồng Saga, cổng rào chắn, hầm Outbox, bánh xe Timer và bảng hiệu kiến trúc không bị che khuất.
  2. `Tape` (`Băng`): Cận cảnh dải băng sự kiện SHA-256 dưới sàn kính và hầm PGlite Outbox.
  3. `Step-3` (`Bước 3`): Tập trung vào buồng `DebitLedger` nơi tiêm lỗi `SIGKILL`.
  4. `Top` (`Trên`): Góc nhìn mặt bằng tổng thể từ trên cao.
- **Mặt Cắt Kỹ Thuật (`Cutaway` / `Mặt Cắt`)**: Kích hoạt shader `SectionCutawayGLSL` cắt ngang vỏ giáp của Buồng 2, 3, 4 xuống cao độ `y = 0.94`, phơi bày lõi checkpoint phát sáng và cuộn dây đồng xoắn ốc bên trong.

---

## 3. Thanh Diễn Hoạt Thế Giới Sống 4 Pha / Living World Choreography Bar

Phía trên dải 6 chip Saga là thanh **`LIVING REPLAY` / `TÁI CHẠY SỐNG`** điều khiển 4 pha diễn hoạt đồng bộ giữa Tay Khắc WAL Đồng Thau, Giàn Ray Khoang Sự Kiện Khí Nén, Cần Cẩu Dự Phòng, Worker Pod và vương miện xác thực:

| Pha / Phase | Thời Lượng | Màu Chủ Đạo | Diễn Biến Trực Quan 3D / 3D Choreography |
| :--- | :--- | :--- | :--- |
| **1. `Log Append` (`Ghi Nhật Ký Bền Vững`)** | `6.5s` | Vàng đồng (`#d8b268`) | Các gói sự kiện vàng chảy đều vào vòng sổ cái SHA-256; tay khắc đồng thau WAL quét đầu bút quang học lục bảo/vàng và 3 khoang sự kiện khí nén trượt đều qua 6 trống. |
| **2. `Worker Crash` (`Mô Phỏng Sập Node`)** | `6.0s` | Đỏ thẫm (`#ef4444`) | Worker Pod nghiêng lệch, rung giật và phát vòng cảnh báo đỏ; tay khắc WAL bật cung tua hổ phách, bộ bánh răng chronometer đảo chiều và cần cẩu dự phòng khóa chặt Bước 3 (`DebitLedger`). |
| **3. `Event Replay` (`Tái Chạy Từ Snapshot`)** | `6.5s` | Lam sáng (`#22d3ee`) | Sóng tái chạy lam-vàng tốc độ cao quét dọc 6 buồng; bánh răng chronometer tua tốc độ cao và khoang khí nén xác thực phục hồi trạng thái với 0 lệnh trùng. |
| **4. `Zero-Loss OK` (`Khôi Phục Toàn Vẹn`)** | `6.0s` | Lục bảo (`#10b981`) | 3 vương miện xác thực lục bảo tỏa sáng trên Bước 3, Worker Pod và Console; bộ thoát đồng hồ đồng thau chốt toàn vẹn 100%. |

- Nhấp trực tiếp vào bất kỳ pha nào để nhảy tức thì tới pha đó và chuyển sang chế độ thủ công (`Auto: OFF`).
- Nhấp nút **`Auto: ON` / `Tự Động: BẬT`** để bật lại chu kỳ diễn hoạt tự động liên tục.

---

## 4. Quy Trình Thực Hành Tiêm Lỗi & Replay / Saga Fault & Replay Deck

Sử dụng bảng điều khiển bên phải (**`SAGA FAULT & REPLAY DECK`**) theo 4 bước chuẩn để kiểm chứng trực tiếp các bất biến của Chronicle:

1. **Thiết lập tham số**: Chỉnh sửa `WORKFLOW ID` (mặc định `WF-SETTLE-2026-01`), số tiền `AMOUNT (USD)` (`10`–`200000`) và tài khoản kho bạc `TREASURY ACCOUNT` (`ACC-CONCUNG-01` hoặc `ACC-US-ESCROW-02`).
2. **Kịch bản 1 — `1. 6-Step Happy Path`**: Chạy nguyên tử cả 6 bước; số dư trừ đúng 1 lần, `RowVer` tăng và tạo 1 bản ghi `PENDING` trong Transactional Outbox.
3. **Kịch bản 2 — `2. SIGKILL @ Step 3`**: Đổi sang `WORKFLOW ID` mới (hoặc bấm `Reset`), rồi bấm nút này. Tiến trình bị giết tại Bước 3 (`DebitLedger`), tự động bật `Cutaway` và đưa camera vào `Step-3`. Bước 1–2 đã được chốt an toàn trong nhật ký.
4. **Kịch bản 3 — `3. Reboot & Replay Log`**: Giữ nguyên `WORKFLOW ID` vừa sập và bấm nút này. Quan sát thẻ `REPLAY / LIVE`: hệ thống phát lại `2` bước từ nhật ký (vàng, 0 side-effect mới) và chạy sống `4` bước còn lại với **0 lần trừ tiền kép**.
5. **Kịch bản 4 — `4. Poison @ Step 5`**: Dùng một `WORKFLOW ID` mới và bấm nút này. Lỗi độc tại Bước 5 kích hoạt sóng hoàn tác màu hổ phách chạy ngược từ phải sang trái (`LIFO: 3`: `ReleaseInventory -> RefundLedger -> ReleaseFunds`), hoàn trả chính xác số dư.
6. **Tấn công Split-Brain & Sửa Lén SHA-256**:
   - Bấm **`Split-Brain 409`** để quan sát đầu dò zombie màu đỏ lao vào Cổng Rào Chắn Idempotency và bị chặn đứng bởi `409 STALE_FENCING_TOKEN`.
   - Bấm **`Tamper SHA-256`** để mô phỏng hành vi sửa lén payload trực tiếp trong DB (`amountCents: 999999999`). Dải băng sự kiện dưới sàn kính cùng nhãn header lập tức báo động đỏ đúng số `Seq` bị sửa. Bấm **`Reset`** để đưa cụm về trạng thái sạch.

---

## 5. Sử Dụng 6 Tab Phân Tích Chuyên Sâu / Deep Engineering Workbench

Cuộn xuống bên dưới sân khấu 3D hoặc bấm phím `1`–`6` để chuyển đổi 6 module kiểm chứng:

1. **Tab `1` — Event Log & Outbox (`Nhật Ký & Outbox`)**:
   - Xem 24 sự kiện mới nhất kèm mã băm `SHA-256` 14 ký tự đầu và trạng thái từng bước.
   - Bấm **`Relay Outbox`** để đẩy bản ghi `PENDING` sang `DISPATCHED`, hoặc bấm **`DLQ`** 3 lần liên tiếp để mô phỏng lỗi broker và xem bản ghi bị cách ly sang `DEAD_LETTERED`.
2. **Tab `2` — PGlite PG17 SQL**:
   - Bấm **`Boot PG17 WASM`** (hoặc chọn 1 trong 6 nút truy vấn mẫu) để khởi chạy PostgreSQL 17 thật ngay trên trình duyệt.
   - Chạy **`EXPLAIN ANALYZE`** để đọc kế hoạch thực thi thật từ bộ tối ưu PostgreSQL 17, **`Transactional Outbox (JSONB)`**, **`CTE + Window Analytics`**, hoặc **`Fencing Guard & Timer Audit (v3.0)`**. Bạn có thể tự soạn thảo câu lệnh SQL tùy ý.
3. **Tab `3` — Timers & Fencing 409 (`Timer & Rào 409`)**:
   - **Bánh Xe Timer Băm 64 Rãnh**: Nhập biểu thức cron 5 trường (`*/5 * * * *`), chọn chính sách `SKIP` / `FIRE_ONCE` / `CATCH_UP`, điều chỉnh thời gian gián đoạn (`outageMinutes`) và cờ `SIGKILL` khi ngủ để xem phân bổ 64 rãnh và bộ đếm `dupsPrevented`.
   - **Rào Chắn Epoch Đa Vùng**: Thực hiện lần lượt `Acquire APAC` -> `Failover US-East` -> `Fire Zombie Attack (409)` -> `Valid Leader Commit (200)` để theo dõi dòng thời gian lease (`LeaseTimeline`) và trạng thái đồng bộ 3 vùng (`ap-southeast-1`, `us-east-1`, `eu-central-1`).
4. **Tab `4` — Determinism & Jitter (`Xác Định & Jitter`)**:
   - Điều chỉnh `BASE (MS)`, `CAP (MS)`, `SEED` để kiểm tra lịch thử lại Decorrelated Jitter xác định.
   - Chuyển 4 kịch bản `Exact Match`, `Unpatched Drift`, `GetVersion v1`, `Retired v0` để kiểm tra bộ phát hiện sai lệch xác định (`NON_DETERMINISM_ERROR`, `UNSUPPORTED_VERSION_ERROR`).
   - Quan sát chuỗi 4 bước của `Idempotency-Key Dedup Fence` (`201`, `200`, `422`, `201`).
5. **Tab `5` — HybridCache & AOT**:
   - Kéo thanh trượt `Concurrent Requests` (`16`–`2000`) và `Origin DB Latency` (`4ms`–`120ms`) để so sánh trực tiếp `Naive` vs `.NET 10 HybridCache` (số lần gọi DB, độ trễ P99, bộ nhớ cấp phát, và Native AOT vs JIT cold start).
6. **Tab `6` — ADRs & CTO Dossier (`ADR & Hồ Sơ CTO`)**:
   - Đọc tóm tắt ADR-001/002/003, sao chép **CTO Brief**, hoặc bấm **Export Signed Audit JSON** để tải về file `chronicle-audit-<sha256>.json` có chữ ký SHA-256 bao trùm toàn bộ trạng thái hệ thống.

---

## 6. Phím Tắt & Xử Lý Sự Cố / Keyboard Shortcuts & Troubleshooting

### Bảng Phím Tắt (Tự Động Vô Hiệu Khi Đang Nhập Liệu Hoặc Đọc Tài Liệu)

| Phím / Key | Hành Động / Action |
| :--- | :--- |
| `1` – `6` | Chuyển nhanh giữa 6 tab của Deep Engineering Workbench |
| `Space` | Tạm dừng hoặc tiếp tục vòng lặp kết xuất 3D WebGL |
| `R` | Đặt lại góc camera về khung hình `Hero` tiêu chuẩn |
| `L` | Chuyển đổi nhanh ngôn ngữ `EN` <-> `VI` |
| `?` | Mở hoặc đóng hộp thoại danh sách phím tắt |
| `Escape` | Đóng hộp thoại phím tắt hoặc trình đọc tài liệu (`Docs & Tech`) |

### Xử Lý Sự Cố Nhanh / Troubleshooting
- **Khung 3D hiển thị `[3D STAGE FALLBACK]`**: Trình duyệt chưa bật WebGL2; toàn bộ động cơ Saga, SQL PGlite, Timer Wheel và Fencing Guard vẫn chạy đầy đủ 100%.
- **PG17 hiển thị `FALLBACK_MEMORY`**: Môi trường hạn chế tải WASM (ví dụ jsdom); cầu nối tự động phục vụ dữ liệu đồng bộ từ bộ nhớ mà không ném ngoại lệ.
- **Cần độ tương phản sáng khi trình chiếu**: Chuyển bộ ánh sáng sang **`Noon` (`Ngày`)** — cả sân khấu 3D, bảng điều khiển và trình đọc tài liệu tự động đồng bộ sang bảng màu sáng sắc nét.
