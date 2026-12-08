-- Run once in the D1 console. Adds delete mode.
ALTER TABLE codes ADD COLUMN deleted_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rooms ADD COLUMN delete_until INTEGER NOT NULL DEFAULT 0;
