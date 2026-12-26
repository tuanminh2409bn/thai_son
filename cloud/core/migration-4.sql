-- Fixed conversions to the base stock unit, e.g. {"thùng":24}. Stock and prices stay in the base unit.
ALTER TABLE products ADD COLUMN units TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(units) AND json_type(units)='object');
-- Opening balance per lot, recorded once per product and warehouse before any other movement.
-- A batch whose origin is a stockOpening event must match one of these rows.
CREATE TABLE openings(
 id TEXT NOT NULL REFERENCES events(id), warehouse TEXT NOT NULL REFERENCES warehouses, sku TEXT NOT NULL REFERENCES products,
 lot TEXT NOT NULL, expiry TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0), cost INTEGER NOT NULL CHECK(cost>=0),
 PRIMARY KEY(id,sku,lot,expiry)
) STRICT;
CREATE INDEX openings_at ON openings(warehouse,sku);
PRAGMA user_version=4;
