-- Default rows for tables introduced in schema 6. Runs after migration-6.sql
-- and when an older stored book (schema 3-5) is restored into schema 6.
INSERT INTO cashTypes(id, name, direction, pnl, system) VALUES
  ('RENT', 'Tiền thuê mặt bằng', 'out', 'operating', 0),
  ('UTILITY', 'Điện, nước, internet', 'out', 'operating', 0),
  ('FREIGHT', 'Vận chuyển, bốc xếp', 'out', 'operating', 0),
  ('REPAIR', 'Sửa chữa, bảo trì', 'out', 'operating', 0),
  ('WAGE', 'Lương, thưởng ngoài bảng lương', 'out', 'operating', 0),
  ('OUT_OTHER', 'Chi phí khác', 'out', 'operating', 0),
  ('OTHER_COST', 'Chi khác ngoài kinh doanh', 'out', 'other', 0),
  ('OWNER_OUT', 'Rút vốn chủ sở hữu', 'out', 'none', 0),
  ('MOVE_OUT', 'Chuyển tiền nội bộ', 'out', 'none', 0),
  ('SALARY', 'Trả lương theo bảng lương', 'out', 'payroll', 1),
  ('IN_OTHER', 'Thu nhập khác', 'in', 'other', 0),
  ('OWNER_IN', 'Góp vốn chủ sở hữu', 'in', 'none', 0),
  ('MOVE_IN', 'Nhận tiền nội bộ', 'in', 'none', 0);
