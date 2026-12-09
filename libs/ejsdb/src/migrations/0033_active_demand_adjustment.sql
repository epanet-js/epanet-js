ALTER TABLE project ADD COLUMN active_demand_adjustment_id TEXT DEFAULT NULL;

ALTER TABLE scenarios ADD COLUMN active_demand_adjustment_id TEXT DEFAULT NULL;
