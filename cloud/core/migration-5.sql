-- Dynamic branches replacing the fixed CHECK(branch IN (1,2)) constraint.
CREATE TABLE branches (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  rev INTEGER NOT NULL DEFAULT 1
) STRICT;
INSERT INTO branches(id, name, active, rev) VALUES (1, 'Chi nhánh 1', 1, 1), (2, 'Chi nhánh 2', 1, 1);
CREATE TABLE warehouses_v5 (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  branch INTEGER NOT NULL REFERENCES branches(id),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  rev INTEGER NOT NULL DEFAULT 1
) STRICT;
INSERT INTO warehouses_v5(id, name, branch, active, rev)
  SELECT id, name, branch, active, rev FROM warehouses;
DROP TABLE warehouses;
ALTER TABLE warehouses_v5 RENAME TO warehouses;
CREATE TABLE specials_v5 (
  id TEXT PRIMARY KEY REFERENCES events(id),
  branch INTEGER NOT NULL REFERENCES branches(id),
  sku TEXT NOT NULL REFERENCES products,
  start TEXT NOT NULL,
  end TEXT NOT NULL,
  price INTEGER NOT NULL,
  closed TEXT REFERENCES events(id)
) STRICT;
INSERT INTO specials_v5(id, branch, sku, start, end, price, closed)
  SELECT id, branch, sku, start, end, price, closed FROM specials;
DROP TABLE specials;
ALTER TABLE specials_v5 RENAME TO specials;
PRAGMA user_version=5;
