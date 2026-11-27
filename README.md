# Org Chart Slides

Công cụ web tĩnh (HTML + JavaScript thuần, không cần build) để:

1. **Sơ đồ slide** — nhập file PowerPoint sơ đồ tổ chức, tách nền ảnh từng người, chỉnh tên/chức danh/thứ tự, xuất lại `.pptx` đồng nhất.
2. **Tạo slide mới** — dựng bộ slide nhiều trang từ đầu: thiết kế chung (8 theme màu, kiểu ảnh tròn / bo góc / vuông, nền ảnh) và danh sách trang với nút “+ Thêm trang”; mỗi trang có tiêu đề, 1 trong 5 kiểu cây phân cấp, số người, hàng lãnh đạo và theme / kiểu ảnh riêng. Mặc định là theme hiện tại (nâu đồng, nền ảnh xám).
3. **Ảnh chân dung** — tạo avatar với 27 mẫu nền (Trang nhã, Sang trọng, Quý phái, Tươi vui, Doanh nghiệp, nền gốc làm mờ, trong suốt, tự chọn màu); kéo để dịch ảnh, cuộn/chụm để phóng to; chỉnh sáng, tương phản, độ tươi màu, viền mềm, bóng đổ, tối góc; xuất PNG/JPG 512–2048 px.

Chạy trên desktop và điện thoại (Chrome/Safari trên iPhone, Chrome trên Android). Mỗi tab có link riêng để chia sẻ: `…/#slides`, `…/#new`, `…/#avatar` (nút 🔗 Sao chép link).

## 🔒 Quyền riêng tư

- **100% chạy trên máy cá nhân.** Ảnh không được upload; không có máy chủ xử lý, không lưu trữ đám mây, không theo dõi.
- Tách nền & nhận diện khuôn mặt dùng MediaPipe (WebAssembly) **đóng gói sẵn trong `vendor/`** — trang không gọi CDN hay dịch vụ nào bên ngoài.
- Mã của công cụ không gửi dữ liệu đi đâu. Ngoài ra `Content-Security-Policy` trong `index.html` chặn trang tải hoặc gửi dữ liệu tới máy chủ khác (fetch/XHR/WebSocket/ảnh/font/form). CSP không chặn được điều hướng trang hay WebRTC — công cụ không dùng hai thứ này. Nút **Tự kiểm tra** trong app xác minh điều này ngay trên trình duyệt; e2e test ghi lại toàn bộ request và khẳng định không có request ra ngoài, không request nào mang dữ liệu.
- GitHub Pages chỉ phục vụ các file tĩnh của công cụ; dữ liệu ảnh không bao giờ được gửi lên đó.

> Đừng commit ảnh / file PPTX thật của nhân sự vào repo công khai. Test trong repo chỉ dùng ảnh và tên hư cấu; test với bộ slide thật chạy qua biến môi trường `REAL_PPTX`, `REAL_MANIFEST` trỏ tới file nằm ngoài repo.
>
> GitHub Pages dùng chung một origin `https://<tài-khoản>.github.io` cho mọi repo của tài khoản đó. Để cách ly tốt nhất, đặt công cụ ở một tài khoản/tổ chức riêng hoặc tên miền riêng.

## Cấu trúc

| File | Vai trò |
|---|---|
| `index.html` | Giao diện 3 tab + CSS + CSP |
| `app.js` | Tab “Sơ đồ slide”, chuyển tab, self-test |
| `newdeck.js` | Tab “Tạo slide mới” |
| `avatar.js` | Tab “Ảnh chân dung” |
| `imaging.js` | Pipeline ảnh trên trình duyệt (tách nền, ghép nền, hiệu ứng) |
| `stage.js` | Xem trước slide (cùng hình học với file PPTX xuất ra) |
| `core.js` | Logic thuần, không DOM: đọc PPTX, 5 kiểu bố cục, theme, mẫu nền, căn khung ảnh, xuất PPTX |
| `ui.js` | Thanh trạng thái, tải file / chia sẻ |
| `vendor/` | JSZip, PptxGenJS, MediaPipe WASM + 2 model, font Caladea/Carlito — danh sách và toàn văn giấy phép ở `vendor/LICENSES.md`, `vendor/licenses/` |
| `tests/` | Unit (node:test), e2e (Playwright), server tĩnh, fixtures tổng hợp |

## Chạy trên máy

```bash
npm install
```

```bash
npm run serve
```

Mở http://127.0.0.1:5173/ . (Không mở trực tiếp `file://` — trình duyệt chặn module JS và WASM.)

## Kiểm thử

| Loại | Lệnh | Nội dung |
|---|---|---|
| Unit | `npm run test:unit` | 102 test (+3 với bộ slide thật qua biến môi trường): chuẩn hoá tên, 5 bố cục (không chồng / không sát mép / chữ vừa thẻ ở mọi cấu hình không có cảnh báo, 0–16 người), đường nối Cây/Nhánh, theme đạt tương phản WCAG AA cho chữ và ≥ 3:1 cho đường nối, màu từng theme được ghim, 27 mẫu nền, căn khung ảnh (2000 ca ngẫu nhiên), làm mềm biên, đọc PPTX (nhóm lồng nhau, chữ rác ẩn), xuất ↔ đọc lại giữ đúng thứ tự / bố cục / cấp (5 tổ hợp bố cục × kiểu ảnh × theme đại diện, không phải toàn bộ 120), kiểm tra XML file xuất (hình ảnh, viền, màu chữ, nền, đủ dòng chức danh), validator OOXML (không cảnh báo; `REQUIRE_VALIDATOR=1` để bắt buộc thay vì bỏ qua khi máy không có), chữ tự co vừa thẻ, file dự án độc hại, PPTX “billion laughs”, khôi phục người chưa có ảnh/tên |
| Self-test | nút **Tự kiểm tra** hoặc `?selftest=1` | 9 kiểm tra ngay trên thiết bị đang dùng: thư viện, 5 kiểu sơ đồ × 1–9 người, AI, tách nền, ghép nền, mẫu nền/khung, xuất & đọc lại PPTX, CSP đúng từng chỉ thị + không tải từ máy chủ khác, lưu file |
| E2E | `npm run test:e2e` | 45 test (+1 với bộ slide thật). Chrome thật trên server local, 3 cấu hình: desktop 1366px, Android (Pixel 7), iPhone 13 (WebKit — nhân của Chrome/Safari trên iOS). 15 kịch bản × 3 cấu hình: nhập PPTX, sửa, xuất, zip, lưu/mở dự án, link từng tab + Back/Forward, tạo bộ slide theo từng trang, studio ảnh (kéo, cuộn, chụm 2 ngón, so sánh, xuất PNG 1080px), bàn phím & hộp thoại, điền ảnh hàng loạt, file độc hại, giới hạn phóng to/dịch ảnh, và kiểm tra quyền riêng tư theo toàn bộ request mạng + sự kiện vi phạm CSP |

Cần Google Chrome đã cài. WebKit cho cấu hình iPhone: `node node_modules/playwright-core/cli.js install webkit` (thiếu thì cấu hình đó được bỏ qua, có ghi lý do). Chỉ chạy một cấu hình: `E2E_PROFILE=desktop-chrome npm run test:e2e`.

Tuỳ chọn: `REAL_PPTX=/đường/dẫn/file.pptx REAL_MANIFEST=/đường/dẫn/expected.json npm test` để chạy thêm kiểm thử trên một bộ slide thật (không commit các file đó).

## Đưa lên GitHub Pages

1. Tạo repo mới, chép **nội dung thư mục này** vào gốc repo (có thể bỏ `tests/`, `package*.json` nếu chỉ muốn deploy; `node_modules/` đã có trong `.gitignore`).
2. Commit và push lên `main`.
3. GitHub → **Settings → Pages → Build and deployment → Deploy from a branch** → `main` / `/ (root)` → **Save**.
4. Sau 1–2 phút trang có tại `https://<tài-khoản>.github.io/<tên-repo>/`. Mở trang, bấm **Tự kiểm tra** để xác nhận mọi thứ đạt trên thiết bị của bạn.

Lần đầu mở, trình duyệt tải khoảng 36 MB (model AI + WASM) từ chính trang; các lần sau dùng bộ nhớ đệm.

## Giới hạn đã biết

- Chất lượng tách nền phụ thuộc ảnh gốc; ảnh nhỏ (≤ 200 px) sẽ mờ khi phóng to; ảnh thẻ chụp sát thì thân được làm mờ dần vào nền.
- Tách nền trên ảnh đã cắt tròn sẵn / nền tối có thể còn vệt; chưa có công cụ sửa mặt nạ bằng tay.
- Khi nhập PPTX, vùng cắt (crop) của ảnh gốc bị bỏ qua — ảnh được căn lại theo khuôn mặt.
- PowerPoint không bo góc ảnh được, nên kiểu ảnh “Bo góc” được xuất dưới dạng PNG đã cắt góc sẵn.
- Font: PPTX dùng Cambria / Calibri; bản xem trước dùng Caladea / Carlito (cùng số đo chữ Latin). Caladea không có các ký tự tiếng Việt có dấu (U+1EA0–1EF1) nên các ký tự đó hiển thị bằng font dự phòng — chỗ ngắt dòng ở bản xem trước có thể lệch nhẹ so với PowerPoint. Cỡ chữ tự co được tính bằng số đo ước lượng (thiên về an toàn), giống nhau cho bản xem trước và file xuất.
- Thẻ thành viên kiểu “Cây nhiều nhánh” gộp chức danh thành 1 dòng và cắt bằng “…” nếu quá dài.
