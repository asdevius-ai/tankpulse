-- After the Worker was rolled back to a version before Phase 07.3 and before 07.3 or later runs again.
-- That older version does not take the consent to the rating of all players back when somebody closes
-- the statistics or clears the profile name. Migration 0008 stays in place.
--
-- Replace ROLLED_BACK_AT with the time of the rollback in Unix seconds; the statement fails without it.
-- Whoever changed the statistics or the profile since then has to join again, because closing and
-- opening once more leaves no other trace. Run it right before 07.3 is deployed and once more right
-- after, but not later: by then it would also take back a consent that was given under 07.3.
UPDATE user_privacy SET level = 'private', updated_at = CAST(strftime('%s', 'now') AS INTEGER)
WHERE category = 'leaderboard' AND level <> 'private' AND (
  NOT EXISTS (SELECT 1 FROM user_privacy s WHERE s.user_id = user_privacy.user_id AND s.category = 'stats'
    AND s.level <> 'private' AND s.updated_at < ROLLED_BACK_AT)
  OR NOT EXISTS (SELECT 1 FROM user_profiles p WHERE p.user_id = user_privacy.user_id
    AND p.display_name IS NOT NULL AND p.updated_at < ROLLED_BACK_AT));
