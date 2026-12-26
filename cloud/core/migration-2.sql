ALTER TABLE documents ADD COLUMN credited INTEGER NOT NULL DEFAULT 0 CHECK(credited BETWEEN 0 AND total);
ALTER TABLE documents ADD COLUMN refunded INTEGER NOT NULL DEFAULT 0 CHECK(refunded BETWEEN 0 AND paid AND refunded<=credited);
ALTER TABLE documents ADD COLUMN settled TEXT;
UPDATE documents SET credited=total,refunded=paid WHERE returned=1;
UPDATE documents SET settled=coalesce(
 (SELECT max(time) FROM events WHERE type='collect' AND json_extract(details,'$.ref')=documents.id),
 (SELECT time FROM events WHERE id=documents.id))
 WHERE kind='customer' AND paid=total AND opening=0 AND returned=0;
CREATE INDEX settled_sales ON documents(settled,partner) WHERE kind='customer' AND returned=0 AND opening=0;
CREATE TABLE credits (
 id TEXT PRIMARY KEY REFERENCES events(id), original TEXT NOT NULL REFERENCES documents(id),
 credit INTEGER NOT NULL CHECK(credit>0), refund INTEGER NOT NULL CHECK(refund BETWEEN 0 AND credit),
 items TEXT NOT NULL CHECK(json_valid(items))
) STRICT;
CREATE INDEX credits_order ON credits(original);
CREATE TABLE policies (rev INTEGER PRIMARY KEY, event TEXT UNIQUE NOT NULL REFERENCES events(id), config TEXT NOT NULL CHECK(json_valid(config))) STRICT;
CREATE TABLE imports (id TEXT PRIMARY KEY REFERENCES events(id), fingerprint TEXT UNIQUE NOT NULL) STRICT;
PRAGMA user_version=2;
