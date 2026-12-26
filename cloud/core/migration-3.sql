CREATE TABLE tickets(
 id TEXT PRIMARY KEY REFERENCES events(id),warehouse TEXT NOT NULL REFERENCES warehouses,customer TEXT NOT NULL,
 name TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('quote','reserve')),total INTEGER NOT NULL,deposit INTEGER NOT NULL,
 lines TEXT NOT NULL CHECK(json_valid(lines)), closed TEXT REFERENCES events(id), cancelled INTEGER NOT NULL DEFAULT 0
) STRICT;
ALTER TABLE transfers ADD COLUMN accepted INTEGER NOT NULL DEFAULT 0;
ALTER TABLE transfers ADD COLUMN cancelled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE transfers ADD COLUMN batches TEXT NOT NULL DEFAULT '[]';
UPDATE transfers SET accepted=qty WHERE received=1;
CREATE TABLE batches(
 id INTEGER PRIMARY KEY, warehouse TEXT NOT NULL REFERENCES warehouses, sku TEXT NOT NULL REFERENCES products,
 origin TEXT NOT NULL,lot TEXT NOT NULL,expiry TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>=0),
 cost INTEGER NOT NULL CHECK(cost>=0)
) STRICT;
CREATE INDEX batches_at ON batches(warehouse,sku,expiry);
CREATE TABLE specials(
 id TEXT PRIMARY KEY REFERENCES events(id),branch INTEGER NOT NULL,sku TEXT NOT NULL REFERENCES products,
 start TEXT NOT NULL,end TEXT NOT NULL,price INTEGER NOT NULL,closed TEXT REFERENCES events(id)
) STRICT;
CREATE TABLE shifts(
 id TEXT PRIMARY KEY REFERENCES events(id), warehouse TEXT NOT NULL REFERENCES warehouses,actor TEXT NOT NULL REFERENCES users,
 initial INTEGER NOT NULL,expected INTEGER,actual INTEGER,closed TEXT REFERENCES events(id),note TEXT
) STRICT;
CREATE UNIQUE INDEX current_shift ON shifts(actor,warehouse) WHERE closed IS NULL;
CREATE TABLE vouchers(code TEXT PRIMARY KEY,source TEXT NOT NULL REFERENCES events(id),amount INTEGER NOT NULL,
 expiry TEXT NOT NULL,used TEXT REFERENCES documents(id)) STRICT;
CREATE TABLE delivery(id TEXT PRIMARY KEY REFERENCES documents(id),address TEXT NOT NULL,stage INTEGER NOT NULL DEFAULT 0) STRICT;
CREATE TABLE rewards(id TEXT PRIMARY KEY REFERENCES documents(id),customer TEXT NOT NULL,spent INTEGER NOT NULL,step INTEGER NOT NULL) STRICT;
PRAGMA user_version=3;
