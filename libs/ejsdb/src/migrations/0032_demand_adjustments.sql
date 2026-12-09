CREATE TABLE demand_adjustments (
  id   INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL
);

ALTER TABLE scenarios ADD COLUMN demand_adjustments TEXT;
