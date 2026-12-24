-- Run only against an explicitly selected database after backing it up.
-- Roll the Worker back to a version before Phase 08 FIRST: its routes and the summary read these
-- tables. Friendships are untouched. Notifications, settings, invitation links and refusals of
-- invitations are lost: keep INVITE_MAIL off until invite_addresses is restored from the backup.
DROP TRIGGER notification_mail_off;
DROP TRIGGER notification_bounds;
DROP TRIGGER notify_answer;
DROP TRIGGER notify_request_update;
DROP TRIGGER notify_request_insert;
DROP TABLE invite_addresses;
DROP TABLE invite_joins;
DROP TABLE invite_links;
DROP TABLE notification_settings;
DROP TABLE notifications;
