-- Dives logged before DeepLog (U7, TD-049). The logbook numbers each dive by
-- adding this count to its position, so the first dive in DeepLog after 120
-- earlier ones is number 121. NULL means none.
ALTER TABLE user_profiles
  ADD COLUMN previous_dives INTEGER,
  ADD CONSTRAINT user_profiles_previous_dives_check CHECK (
    previous_dives IS NULL OR previous_dives BETWEEN 0 AND 99999
  );
