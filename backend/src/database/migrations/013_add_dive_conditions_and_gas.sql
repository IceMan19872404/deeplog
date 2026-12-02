-- Conditions and gas of a dive (TD-046). Every column is optional; the
-- constraints only check values that are present and keep related values
-- together. The cylinder pressures come from the parked branch
-- feature/consumo-aire (its migration 012, renumbered here).
ALTER TABLE dives
  ADD COLUMN entry_time TIME(0),
  ADD COLUMN water_temperature_c NUMERIC(3, 1),
  ADD COLUMN air_temperature_c NUMERIC(3, 1),
  ADD COLUMN visibility_meters NUMERIC(4, 1),
  ADD COLUMN current_strength VARCHAR(10),
  ADD COLUMN entry_type VARCHAR(10),
  ADD COLUMN start_pressure_bar SMALLINT,
  ADD COLUMN end_pressure_bar SMALLINT,
  ADD COLUMN gas_type VARCHAR(10),
  ADD COLUMN oxygen_percent SMALLINT,
  ADD COLUMN average_depth_meters NUMERIC(5, 2),
  ADD CONSTRAINT dives_water_temperature_valid CHECK (
    water_temperature_c IS NULL OR water_temperature_c BETWEEN -2 AND 40
  ),
  ADD CONSTRAINT dives_air_temperature_valid CHECK (
    air_temperature_c IS NULL OR air_temperature_c BETWEEN -40 AND 55
  ),
  ADD CONSTRAINT dives_visibility_valid CHECK (
    visibility_meters IS NULL OR visibility_meters BETWEEN 0 AND 100
  ),
  ADD CONSTRAINT dives_current_strength_valid CHECK (
    current_strength IS NULL OR current_strength IN ('none', 'light', 'moderate', 'strong')
  ),
  ADD CONSTRAINT dives_entry_type_valid CHECK (
    entry_type IS NULL OR entry_type IN ('shore', 'boat', 'other')
  ),
  -- Both pressures or neither, and the cylinder must end with less than it
  -- started with.
  ADD CONSTRAINT dives_pressures_together CHECK (
    (start_pressure_bar IS NULL) = (end_pressure_bar IS NULL)
  ),
  ADD CONSTRAINT dives_pressures_valid CHECK (
    start_pressure_bar IS NULL OR (
      start_pressure_bar BETWEEN 50 AND 350
      AND end_pressure_bar BETWEEN 0 AND 350
      AND end_pressure_bar < start_pressure_bar
    )
  ),
  -- Nitrox always carries its oxygen percentage; air and no gas never do.
  -- (Written so that no branch can evaluate to NULL, which CHECK accepts.)
  ADD CONSTRAINT dives_gas_valid CHECK (
    CASE
      WHEN gas_type IS NULL OR gas_type = 'air' THEN oxygen_percent IS NULL
      WHEN gas_type = 'nitrox' THEN COALESCE(oxygen_percent BETWEEN 21 AND 40, FALSE)
      ELSE FALSE
    END
  ),
  ADD CONSTRAINT dives_average_depth_valid CHECK (
    average_depth_meters IS NULL OR (
      average_depth_meters > 0 AND average_depth_meters <= max_depth_meters
    )
  );
