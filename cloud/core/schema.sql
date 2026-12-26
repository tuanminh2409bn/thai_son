CREATE TABLE meta (epoch TEXT PRIMARY KEY) STRICT;
CREATE TABLE warehouses (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, branch INTEGER NOT NULL CHECK(branch IN(1,2)),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)), rev INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE TABLE users (
  login TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','manager','keeper','cashier','finance')),
  hash TEXT NOT NULL, active INTEGER NOT NULL CHECK(active IN (0,1)), rev INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE TABLE grants (
  login TEXT REFERENCES users, warehouse TEXT REFERENCES warehouses, PRIMARY KEY(login, warehouse)
) STRICT;
CREATE TABLE sessions (
  digest TEXT PRIMARY KEY, login TEXT NOT NULL REFERENCES users, expires INTEGER NOT NULL
) STRICT;
CREATE INDEX sessions_by_user ON sessions(login);
CREATE TABLE attempts (login TEXT PRIMARY KEY, until INTEGER NOT NULL, failures INTEGER NOT NULL) STRICT;
CREATE TABLE bootstrap (id INTEGER PRIMARY KEY CHECK(id=1), digest TEXT NOT NULL, expires INTEGER NOT NULL) STRICT;
CREATE TABLE products (
  sku TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, brand TEXT NOT NULL,
  unit TEXT NOT NULL, kg INTEGER NOT NULL CHECK(kg BETWEEN 0 AND 1000),
  price INTEGER NOT NULL CHECK(price>0), cost INTEGER NOT NULL CHECK(cost>=0),
  low INTEGER NOT NULL CHECK(low>=0), active INTEGER NOT NULL DEFAULT 1, rev INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE TABLE partners (
  kind TEXT NOT NULL CHECK(kind IN ('customer','supplier')), id TEXT NOT NULL, name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '', area TEXT NOT NULL DEFAULT '', owner TEXT NOT NULL DEFAULT '',
  tier TEXT NOT NULL DEFAULT 'Thường', discount INTEGER NOT NULL DEFAULT 0 CHECK(discount BETWEEN 0 AND 99),
  prices TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(prices)), active INTEGER NOT NULL DEFAULT 1,
  rev INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(kind,id)
) STRICT;
CREATE TABLE stock (
  warehouse TEXT NOT NULL REFERENCES warehouses, sku TEXT NOT NULL REFERENCES products,
  amount INTEGER NOT NULL CHECK(amount BETWEEN 0 AND 10000000000), PRIMARY KEY(warehouse,sku)
) STRICT;
CREATE TABLE events (
  seq INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, warehouse TEXT NOT NULL REFERENCES warehouses,
  actor TEXT NOT NULL REFERENCES users, role TEXT NOT NULL, time TEXT NOT NULL, type TEXT NOT NULL,
  details TEXT NOT NULL CHECK(json_valid(details)), request TEXT UNIQUE NOT NULL, fingerprint TEXT NOT NULL
) STRICT;
CREATE INDEX events_by_warehouse ON events(warehouse,seq);
CREATE TABLE documents (
  id TEXT PRIMARY KEY REFERENCES events(id), warehouse TEXT NOT NULL REFERENCES warehouses,
  kind TEXT NOT NULL, partner TEXT NOT NULL, name TEXT NOT NULL, tier TEXT NOT NULL,
  total INTEGER NOT NULL CHECK(total>0), paid INTEGER NOT NULL CHECK(paid BETWEEN 0 AND total),
  returned INTEGER NOT NULL DEFAULT 0 CHECK(returned IN (0,1)),
  fee INTEGER NOT NULL DEFAULT 0, opening INTEGER NOT NULL DEFAULT 0,
  lines TEXT NOT NULL CHECK(json_valid(lines)),
  FOREIGN KEY(kind,partner) REFERENCES partners(kind,id)
) STRICT;
CREATE INDEX docs_by_partner ON documents(warehouse,kind,partner);
CREATE TABLE transfers (
  id TEXT PRIMARY KEY REFERENCES events(id), warehouse TEXT NOT NULL REFERENCES warehouses,
  destination TEXT NOT NULL REFERENCES warehouses, sku TEXT NOT NULL REFERENCES products,
  qty INTEGER NOT NULL CHECK(qty>0), unit TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0),
  received INTEGER NOT NULL DEFAULT 0 CHECK(received IN(0,1)), CHECK(warehouse<>destination)
) STRICT;
CREATE TABLE audit (
  seq INTEGER PRIMARY KEY, actor TEXT NOT NULL, time TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL,
  details TEXT NOT NULL
) STRICT;
INSERT INTO warehouses(id,name,branch) VALUES ('A','Kho trung tâm',1);
INSERT INTO partners(kind,id,name) VALUES ('customer','retail','Khách lẻ');
PRAGMA user_version=1;
