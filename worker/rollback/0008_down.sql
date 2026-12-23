-- Run only against an explicitly selected database after backing it up.
-- Roll the Worker back to a version before Phase 07 FIRST: later ones read game_ratings.
-- Battle history is untouched. Privacy levels stay as they are: the reset of 0008 is not undone.
DROP TRIGGER rating_stale;
DROP INDEX privacy_board;
DROP TABLE game_ratings;
-- As in 0005.
DROP TRIGGER user_defaults;
CREATE TRIGGER user_defaults AFTER INSERT ON users BEGIN
  INSERT INTO user_profiles(user_id, created_at, updated_at) VALUES (NEW.id, NEW.created_at, NEW.created_at);
  INSERT INTO user_privacy(user_id, category, level, updated_at)
    SELECT NEW.id, column1, column2, NEW.created_at FROM (VALUES
      ('profile','private'),('games','private'),('stats','private'),('battles','private'),
      ('battle_details','private'),('friends','friends'),('achievements','private'),
      ('leaderboard','private'));
END;
