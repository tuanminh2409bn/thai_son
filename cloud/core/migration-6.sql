-- Schema 6. Retire the manager role completely. Keep column order and rowid
-- order so restored pages and the founding administrator stay unchanged.
CREATE TABLE users_v6 (
  login TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','keeper','cashier','finance')),
  hash TEXT NOT NULL, active INTEGER NOT NULL CHECK(active IN (0,1)), rev INTEGER NOT NULL DEFAULT 1
) STRICT;
INSERT INTO users_v6(rowid, login, name, role, hash, active, rev)
  SELECT rowid, login, name, role, hash, active, rev FROM users ORDER BY rowid;
DROP TABLE users;
ALTER TABLE users_v6 RENAME TO users;

-- Cash categories for the profit and loss report.
-- pnl: operating = operating expense, other = other income or expense,
-- none = outside profit and loss (capital, internal transfers),
-- payroll = system category written only by salary payments (accrued once in payroll).
CREATE TABLE cashTypes (
  id TEXT PRIMARY KEY, name TEXT NOT NULL,
  direction TEXT NOT NULL CHECK(direction IN ('in','out')),
  pnl TEXT NOT NULL CHECK(pnl IN ('operating','other','none','payroll')),
  system INTEGER NOT NULL DEFAULT 0 CHECK(system IN (0,1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  rev INTEGER NOT NULL DEFAULT 1,
  CHECK(direction='out' OR pnl IN ('other','none')),
  CHECK((pnl='payroll')=(system=1))
) STRICT;
-- Staff profiles are separate from login accounts. Commission rates are in
-- basis points (100 = 1%) by product group, with a default rate.
CREATE TABLE staff (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
  branch INTEGER NOT NULL REFERENCES branches(id), login TEXT UNIQUE REFERENCES users(login),
  pay TEXT NOT NULL CHECK(pay IN ('month','day','hour')),
  rate INTEGER NOT NULL CHECK(rate BETWEEN 0 AND 1000000000),
  standard INTEGER NOT NULL DEFAULT 26 CHECK(standard BETWEEN 1 AND 31),
  allowance INTEGER NOT NULL DEFAULT 0 CHECK(allowance BETWEEN 0 AND 1000000000),
  commission TEXT NOT NULL DEFAULT '{"rate":0,"groups":{}}' CHECK(json_valid(commission)),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), rev INTEGER NOT NULL DEFAULT 1
) STRICT;
-- One row per work session. credit is in half days (0, 1 or 2).
CREATE TABLE attendance (
  id TEXT PRIMARY KEY REFERENCES events(id), staff TEXT NOT NULL REFERENCES staff(id),
  warehouse TEXT NOT NULL REFERENCES warehouses, day TEXT NOT NULL,
  start TEXT NOT NULL, end TEXT, minutes INTEGER CHECK(minutes BETWEEN 0 AND 1440),
  credit INTEGER NOT NULL DEFAULT 0 CHECK(credit IN (0,1,2)),
  source TEXT NOT NULL CHECK(source IN ('self','manual')),
  approved TEXT REFERENCES events(id), removed TEXT REFERENCES events(id),
  note TEXT NOT NULL DEFAULT '', rev INTEGER NOT NULL DEFAULT 1,
  CHECK((end IS NULL)=(minutes IS NULL))
) STRICT;
CREATE UNIQUE INDEX open_attendance ON attendance(staff) WHERE end IS NULL AND removed IS NULL;
CREATE INDEX attendance_by_day ON attendance(day,staff);
-- Monthly payroll. A final month is frozen; payments add to payslips.paid.
CREATE TABLE payPeriods (
  month TEXT PRIMARY KEY CHECK(month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  created TEXT NOT NULL REFERENCES events(id), final TEXT REFERENCES events(id),
  rev INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE TABLE payslips (
  month TEXT NOT NULL REFERENCES payPeriods(month), staff TEXT NOT NULL REFERENCES staff(id),
  branch INTEGER NOT NULL REFERENCES branches(id),
  base INTEGER NOT NULL CHECK(base>=0), allowance INTEGER NOT NULL CHECK(allowance>=0),
  commission INTEGER NOT NULL, bonus INTEGER NOT NULL DEFAULT 0 CHECK(bonus>=0),
  penalty INTEGER NOT NULL DEFAULT 0 CHECK(penalty>=0), paid INTEGER NOT NULL DEFAULT 0 CHECK(paid>=0),
  details TEXT NOT NULL CHECK(json_valid(details)), note TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(month,staff)
) STRICT;
-- Shop details, transfer accounts and print layouts. Keys: 'shop',
-- 'bank:<branch id or 0>', 'print:<document kind>:<paper>'. Missing keys use defaults.
CREATE TABLE settings (
  key TEXT PRIMARY KEY, value TEXT NOT NULL CHECK(json_valid(value)), rev INTEGER NOT NULL DEFAULT 1
) STRICT;
-- Monthly period closing: one row per closed month, holding the read-only
-- summary of archived rows for multi-month reports and customer tier ranking.
CREATE TABLE periods (
  month TEXT PRIMARY KEY CHECK(month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  closed TEXT NOT NULL REFERENCES events(id),
  summary TEXT NOT NULL CHECK(json_valid(summary)),
  archiveHash TEXT NOT NULL
) STRICT;
-- Carry-forward checkpoints written when closing a month so stock, lot, point
-- and opening-debt invariants continue from the closed boundary.
CREATE TABLE carry (
  kind TEXT NOT NULL CHECK(kind IN ('lot','count','recordedLot','points','partner')),
  key TEXT NOT NULL,
  value TEXT NOT NULL CHECK(json_valid(value)),
  PRIMARY KEY(kind, key)
) STRICT;
PRAGMA user_version=6;
