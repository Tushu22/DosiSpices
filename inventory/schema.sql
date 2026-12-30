CREATE TABLE IF NOT EXISTS staff (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  username text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('founder','manager','sales')),
  active boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX IF NOT EXISTS one_founder ON staff(role) WHERE role='founder';
CREATE TABLE IF NOT EXISTS sessions (
  digest text PRIMARY KEY,
  staff_id integer NOT NULL REFERENCES staff,
  expires timestamptz NOT NULL DEFAULT now()+interval '12 hours'
);
CREATE TABLE IF NOT EXISTS variants (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product text NOT NULL,
  image text NOT NULL,
  pack text NOT NULL,
  grams integer CHECK (grams>0),
  minimum integer NOT NULL DEFAULT 20 CHECK (minimum>=0),
  UNIQUE (product,pack)
);
CREATE TABLE IF NOT EXISTS movements (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id uuid NOT NULL UNIQUE,
  author integer NOT NULL REFERENCES staff,
  carrier integer REFERENCES staff,
  kind text NOT NULL CHECK (kind IN ('opening','receipt','issue','unload','sale','return','damage','gain','loss')),
  note text NOT NULL,
  amount_paise bigint CHECK (amount_paise IS NULL OR (amount_paise>=0 AND kind='sale')),
  business_day date NOT NULL,
  recorded timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS movements_day ON movements(business_day, id DESC);
CREATE TABLE IF NOT EXISTS lines (
  movement bigint REFERENCES movements,
  variant integer REFERENCES variants,
  qty integer NOT NULL CHECK (qty>0),
  PRIMARY KEY (movement,variant)
);
CREATE TABLE IF NOT EXISTS balances (
  variant integer REFERENCES variants,
  -- 0 is the warehouse. Positive IDs are individual staff holdings.
  location integer NOT NULL CHECK(location>=0),
  packets bigint NOT NULL CHECK (packets>=0),
  PRIMARY KEY(variant,location)
);
CREATE TABLE IF NOT EXISTS closures (
  business_day date PRIMARY KEY,
  author integer NOT NULL REFERENCES staff,
  recorded timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS inventory_revision (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  version bigint NOT NULL DEFAULT 0
);
INSERT INTO inventory_revision(singleton) VALUES(true) ON CONFLICT DO NOTHING;

-- Append-only corrections to the original movements. All money is in paise.
CREATE TABLE IF NOT EXISTS sheet_edits (
  revision bigint NOT NULL,
  variant integer NOT NULL REFERENCES variants,
  author integer NOT NULL REFERENCES staff,
  business_day date NOT NULL,
  recorded timestamptz NOT NULL DEFAULT clock_timestamp(),
  opening integer NOT NULL, added integer NOT NULL, sold integer NOT NULL,
  returned integer NOT NULL, adjusted integer NOT NULL,
  delta integer GENERATED ALWAYS AS (opening+added-sold+returned+adjusted) STORED,
  price integer CHECK (price>=0),
  previous_price integer,
  PRIMARY KEY(revision,variant)
);
CREATE INDEX IF NOT EXISTS sheet_day ON sheet_edits(business_day,variant);
ALTER TABLE sheet_edits ADD COLUMN IF NOT EXISTS correction_reason text;
ALTER TABLE sheet_edits ADD COLUMN IF NOT EXISTS day_only boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS client_lines (
  revision bigint NOT NULL,
  variant integer NOT NULL,
  client text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('sale','return','assign_sale','assign_return','correct_sale','correct_return')),
  qty integer NOT NULL CHECK (qty>0),
  note text NOT NULL DEFAULT '',
  PRIMARY KEY(revision,variant),
  FOREIGN KEY(revision,variant) REFERENCES sheet_edits(revision,variant)
);
-- The normalized key is also used to match pre-directory shop names in the ledger.
CREATE TABLE IF NOT EXISTS client_directory (
  client_key text PRIMARY KEY,
  name text NOT NULL,
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS client_payments (
  request_id uuid PRIMARY KEY,
  client_key text NOT NULL REFERENCES client_directory,
  author integer NOT NULL REFERENCES staff,
  business_day date NOT NULL,
  recorded timestamptz NOT NULL DEFAULT clock_timestamp(),
  amount_paise bigint NOT NULL CHECK (amount_paise>0),
  reversal_of uuid UNIQUE REFERENCES client_payments,
  note text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS payments_day ON client_payments(business_day,client_key);
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='dosi_inventory_app') THEN
    GRANT SELECT, INSERT ON sheet_edits TO dosi_inventory_app;
    GRANT SELECT, INSERT ON client_lines TO dosi_inventory_app;
    REVOKE UPDATE, DELETE ON client_directory, client_payments FROM dosi_inventory_app;
    GRANT SELECT, INSERT, UPDATE(active) ON client_directory TO dosi_inventory_app;
    GRANT SELECT, INSERT ON client_payments TO dosi_inventory_app;
    GRANT UPDATE(name,username,password_hash,role,active) ON staff TO dosi_inventory_app;
  END IF;
END $$;

-- Reconstruct any day's balance from immutable entries, including quiet days.
CREATE OR REPLACE VIEW ledger AS
SELECT l.variant, l.qty, m.*,
  CASE WHEN kind IN ('issue','unload') THEN 0
       WHEN kind IN ('sale','damage','loss') THEN -qty ELSE qty END AS delta,
  CASE WHEN kind='issue' THEN qty WHEN kind='unload' THEN -qty
       WHEN carrier IS NULL THEN 0 WHEN kind='return' THEN qty ELSE -qty END AS held_delta
FROM movements m JOIN lines l ON m.id=l.movement;
