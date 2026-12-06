# Kho Mật Khẩu — Hướng dẫn cài lên iPhone

App chạy hoàn toàn trên iPhone. Mật khẩu được mã hoá **AES-256-GCM** và chỉ lưu trong bộ nhớ của máy.
GitHub chỉ dùng để **phát mã nguồn của app** qua HTTPS (Apple bắt buộc HTTPS để cài web app và dùng Face ID).
**Không có mật khẩu nào được gửi lên GitHub hay bất kỳ đâu.**

---

## Bước 1 — Đưa app lên GitHub Pages (làm 1 lần, trên máy tính)

1. Vào <https://github.com>, tạo tài khoản (nếu chưa có). **Bật xác thực 2 lớp cho GitHub**
   (Settings → Password and authentication) để không ai sửa được code app của anh.
2. Bấm **+ → New repository**:
   - Repository name: `kho-mk` (tên tuỳ ý)
   - Chọn **Public** (GitHub Pages miễn phí cần Public; code công khai không làm lộ mật khẩu)
   - Bấm **Create repository**.
3. Trong repo mới, bấm **uploading an existing file**, kéo thả **toàn bộ nội dung** thư mục
   `D:\AI\APP_QL_Passcode` vào (gồm `index.html`, `styles.css`, `sw.js`, `manifest.webmanifest`,
   thư mục `js`, `icons`). Thư mục `tests` và file này không bắt buộc. Bấm **Commit changes**.
4. Vào **Settings → Pages** → Source: **Deploy from a branch** → Branch: `main` / `(root)` → **Save**.
5. Đợi 1–2 phút, trang sẽ hiện link dạng: `https://<tên-github>.github.io/kho-mk/`

## Bước 2 — Cài lên iPhone 17 Pro Max

1. Mở link trên bằng **Safari** (bắt buộc Safari).
2. Bấm nút **Chia sẻ** (ô vuông có mũi tên) → **Thêm vào MH chính** → **Thêm**.
3. Mở app **Kho MK** từ màn hình chính (từ giờ luôn mở từ đây, không mở qua Safari).
4. Đặt **mật khẩu chủ** (≥ 12 ký tự). Ghi ra giấy, cất nơi an toàn — quên là mất dữ liệu.
5. Bấm **Bật Face ID** khi được hỏi.
6. Kiểm tra: bật **Chế độ máy bay** → mở app → vẫn chạy bình thường.

## Bước 3 — Sao lưu (rất quan trọng)

Dữ liệu chỉ nằm trên máy, nên **mất/hỏng/reset máy hoặc xoá app là mất hết** nếu không có sao lưu.

- **Cài đặt → Xuất file sao lưu** → đặt mật khẩu sao lưu → chọn **Lưu vào Tệp**.
- Chép file `.vault` sang máy tính / USB. File đã mã hoá, không đọc được nếu không có mật khẩu sao lưu.
- Nên làm **mỗi tháng** và sau khi đổi nhiều mật khẩu. App sẽ nhắc khi quá 30 ngày.
- Khôi phục trên máy mới: mở app → **Khôi phục từ file sao lưu**.

---

## Cách dùng hằng ngày

| Việc | Cách làm |
|---|---|
| Tạo tài khoản mới | Bấm **+**, điền thông tin, bấm **Tạo mật khẩu mạnh** → Lưu |
| Đổi mật khẩu | Mở tài khoản → **Sửa / Đổi mật khẩu** → Lưu. Mật khẩu cũ tự vào **Lịch sử** |
| Đăng nhập app khác | Bấm nút copy → dán. Clipboard tự xoá sau 30 giây (*) |
| Mã 2FA | Khi bật 2FA ở dịch vụ, chọn “nhập mã thủ công/không quét được”, dán mã bí mật vào ô **Mã 2FA** |
| Khoá ngay | Bấm biểu tượng ổ khoá góc phải trên |

(*) Safari chỉ cho xoá clipboard khi app đang mở; nếu anh rời app trước 30 giây, clipboard sẽ được xoá ở lần chạm kế tiếp trong app.

## Các lớp bảo mật

- Mật khẩu chủ → PBKDF2-SHA256 **1.000.000 vòng** → khoá bọc khoá dữ liệu (AES-256-GCM).
- Face ID dùng passkey + PRF: bí mật mở khoá chỉ sinh ra khi Face ID thành công, không lưu ở đâu.
- Bắt nhập lại mật khẩu chủ **14 ngày/lần** để không quên.
- Sai mật khẩu: chờ tăng dần (30 giây → 1 giờ). Tuỳ chọn **xoá sạch kho sau 10 lần sai**.
- Tự khoá khi không thao tác / khi rời app; che màn hình trong trình chuyển app.
- Chặn mọi kết nối mạng (Content-Security-Policy `connect-src 'none'`), không dùng thư viện ngoài.
- Cảnh báo mật khẩu yếu, dùng trùng, hơn 1 năm chưa đổi.

## Giới hạn cần biết

- Không tự điền mật khẩu vào app/web khác (chỉ app iOS gốc làm được) → dùng nút copy.
- Không quét QR 2FA bằng camera → dùng mã bí mật hoặc link `otpauth://`.
- Không xoá app khỏi màn hình chính và không “Xoá lịch sử và dữ liệu trang web” trong Cài đặt Safari
  nếu chưa có file sao lưu mới nhất.

## Cập nhật app sau này

Khi sửa code: tăng số `VERSION` trong `sw.js`, tải lại các file lên GitHub. Mở app trên iPhone,
đóng hẳn rồi mở lại để nhận bản mới. Dữ liệu không bị ảnh hưởng.

## Kiểm thử (dành cho lập trình)

Mở `tests/index.html` qua một máy chủ localhost hoặc tại `https://<tên-github>.github.io/kho-mk/tests/`
— trang sẽ chạy 24 bài kiểm thử (mã hoá, TOTP theo RFC 6238, sao lưu, khoá sai mật khẩu…).
Trang kiểm thử tự dừng nếu máy đang có kho thật (vì nó cần xoá dữ liệu để thử). Dù vậy, tốt nhất là
không tải thư mục `tests` lên GitHub.
