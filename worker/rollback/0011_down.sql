-- Run only against an explicitly selected database after backing it up.
-- Roll the Worker back to a version before Phase 11 FIRST: later ones read these tables. All roles, reports,
-- decisions and the log are lost, so export the database before that. Suspended people stay suspended,
-- and nothing of the older Worker lifts that: end the suspensions first if they should not stay.
DROP INDEX staff_search;
DROP TRIGGER case_renamed;
DROP TRIGGER staff_status;
DROP TRIGGER staff_identity_insert;
DROP TRIGGER staff_identity_delete;
DROP TRIGGER staff_identity_update;
DROP TRIGGER tie_friend_deleted;
DROP TRIGGER tie_friend_declined;
DROP TRIGGER tie_unblocked;
DROP TRIGGER sanction_social_invite;
DROP TRIGGER sanction_name_lock;
DROP TRIGGER sanction_name_lock_insert;
DROP TRIGGER sanction_search_lock;
DROP TRIGGER sanction_bio_lock;
DROP TRIGGER sanction_social_insert;
DROP TRIGGER sanction_social_update;
DROP TRIGGER appeal_delete;
DROP TABLE appeals;
DROP TRIGGER report_delete;
DROP TABLE reports;
DROP TRIGGER tie_delete;
DROP TABLE staff_ties;
DROP TRIGGER sanction_delete;
DROP TABLE sanctions;
DROP TRIGGER case_delete;
DROP TABLE moderation_cases;
DROP TRIGGER staff_delete;
DROP TABLE staff;
DROP TABLE suspended_visits;
DROP TRIGGER log_delete;
DROP TABLE moderation_log;
ALTER TABLE sessions DROP COLUMN staff_at;
-- The guard of 0007, word for word.
CREATE TRIGGER social_reactivation_guard
AFTER UPDATE OF status ON users
WHEN OLD.status <> 'active' AND NEW.status = 'active'
BEGIN
  SELECT RAISE(ABORT, 'social_friend_limit')
  WHERE EXISTS (
    SELECT 1 FROM social_active_friendships
    WHERE user_id IN (
      SELECT peer_id FROM social_active_friendships WHERE user_id = NEW.id AND status = 'accepted'
      UNION ALL SELECT NEW.id
    ) AND status = 'accepted'
    GROUP BY user_id HAVING count(*) > 200
  );

  SELECT RAISE(ABORT, 'social_outgoing_limit')
  WHERE EXISTS (
    SELECT 1 FROM social_active_friendships
    WHERE user_id IN (
      SELECT peer_id FROM social_active_friendships WHERE user_id = NEW.id AND status = 'pending' AND requested_by = peer_id
      UNION ALL SELECT NEW.id
    ) AND status = 'pending' AND requested_by = user_id
    GROUP BY user_id HAVING count(*) > 30
  );

  SELECT RAISE(ABORT, 'social_incoming_limit')
  WHERE EXISTS (
    SELECT 1 FROM social_active_friendships
    WHERE user_id IN (
      SELECT peer_id FROM social_active_friendships WHERE user_id = NEW.id AND status = 'pending' AND requested_by = NEW.id
      UNION ALL SELECT NEW.id
    ) AND status = 'pending' AND requested_by = peer_id
    GROUP BY user_id HAVING count(*) > 100
  );

  SELECT RAISE(ABORT, 'social_block_limit')
  WHERE EXISTS (
    SELECT 1 FROM user_blocks b JOIN users u ON u.id = b.blocked_id AND u.status = 'active'
    WHERE b.blocker_id IN (
      SELECT b2.blocker_id FROM user_blocks b2 JOIN users u2 ON u2.id = b2.blocker_id AND u2.status = 'active'
      WHERE b2.blocked_id = NEW.id
      UNION ALL SELECT NEW.id
    )
    GROUP BY b.blocker_id HAVING count(*) > 200
  );
END;
