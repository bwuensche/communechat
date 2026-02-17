-- Persist privacy visibility for presence status sharing
ALTER TABLE users
  ADD COLUMN show_activity_status varchar(10) NOT NULL DEFAULT 'everyone';

ALTER TABLE users
  ADD CONSTRAINT users_show_activity_status_check
  CHECK (show_activity_status IN ('everyone', 'friends', 'nobody'));
