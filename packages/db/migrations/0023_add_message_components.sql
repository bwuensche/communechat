-- GenUI: Add components column to messages table
-- Stores structured interactive UI blocks (buttons, selects, tables, code, etc.)
-- NULL = no components (default for all existing messages)
ALTER TABLE messages ADD COLUMN components jsonb;
