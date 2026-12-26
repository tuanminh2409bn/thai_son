# Thái Sơn

Bản lưu mã nguồn công khai ngày 26/12/2026. Ứng dụng Flutter 1.0.10+11, API Node.js 24, lược đồ sổ phiên bản 6.

| Thư mục | Nội dung |
| --- | --- |
| public | Giao diện Web |
| cloud | API, nghiệp vụ, lược đồ và chuyển đổi dữ liệu |
| mobile | Ứng dụng Android và iOS cùng các bài kiểm thử |
| proof, preview, model.mjs | Kiểm thử nghiệp vụ, trình duyệt và mô hình sổ |
| ops | Mã công cụ vận hành cho người quản trị được cấp quyền |

## Phạm vi bản lưu

Bảng liên kết ảnh trong `cloud/photo-index.json` chỉ có dữ liệu giả để kiểm thử. Không triển khai từ bản sao này. Một số địa chỉ trong mã trỏ đến hệ thống thật. Chỉ thử giao dịch trong môi trường cách ly.

Kho không chứa sổ, bản sao lưu, danh mục và ảnh hàng thật, hồ sơ khách hàng, tài liệu nội bộ, thông tin đăng nhập, khóa ký hoặc gói phát hành. Công cụ vận hành và một số bài tích hợp cần tài nguyên riêng bên ngoài kho. Mã kiểm thử trình duyệt dùng Playwright từ môi trường cục bộ. Tên dịch vụ Keychain lấy từ biến THAISON_KEYCHAIN_SERVICE.

## Kiểm tra bản lưu

Chạy từ thư mục gốc trên macOS với Node.js 24.

```sh
shasum -a 256 -c SHA256-source
node --test proof/r2.test.mjs
```

Bảng kiểm SHA256 áp dụng riêng cho bản công khai tại thời điểm lưu.
