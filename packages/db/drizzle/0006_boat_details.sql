ALTER TABLE boat_schedules ADD COLUMN details text CHECK (details IS NULL OR (json_valid(details) AND json_type(details) = 'object'));
