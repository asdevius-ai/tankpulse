-- Phase 11: roles, reports, cases, sanctions, appeals and the log of decisions (ADR-032, ADR-033).
-- Rights, conflicts of interest and terms are checked here as well, in the transaction of the write:
-- a role taken away meanwhile, or a mistake in a route, stops the whole batch.
--
-- Recovery: back the database up first. worker/rollback/0011_down.sql removes the new objects.

-- When this session last proved itself with the Google identity written in `staff`. Staff routes accept no other proof.
ALTER TABLE sessions ADD COLUMN staff_at INTEGER;

-- --- roles -------------------------------------------------------------------------------------
-- One row per term of office. An administrator is granted from the D1 console only: granted_by is empty.
-- identity_id is the only Google identity that opens the panel: one linked later, with a stolen password, does not.
CREATE TABLE staff (
  id INTEGER PRIMARY KEY AUTOINCREMENT CHECK (id > 0),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role TEXT NOT NULL CHECK (role IN ('moderator','admin')),
  identity_id TEXT NOT NULL,
  granted_by TEXT REFERENCES users(id) ON DELETE RESTRICT,
  granted_at INTEGER NOT NULL,
  revoked_by TEXT REFERENCES users(id) ON DELETE RESTRICT,
  revoked_at INTEGER CHECK (revoked_at >= granted_at),
  CHECK ((role = 'admin') = (granted_by IS NULL)),
  CHECK (revoked_by IS NULL OR (revoked_at IS NOT NULL AND role = 'moderator'))
) STRICT;
CREATE UNIQUE INDEX staff_live ON staff(user_id) WHERE revoked_at IS NULL;

-- --- cases and reports -------------------------------------------------------------------------
-- One open case per person. `version` grows with every report and with a new name or description, so
-- nobody decides on a stale page.
CREATE TABLE moderation_cases (
  id INTEGER PRIMARY KEY AUTOINCREMENT CHECK (id > 0),
  -- What staff see. The row number would show how many cases are hidden from them.
  code TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(5)))) CHECK (length(code) = 10),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  level TEXT NOT NULL DEFAULT 'moderator' CHECK (level IN ('moderator','admin')),
  version INTEGER NOT NULL DEFAULT 1,
  opened_at INTEGER NOT NULL,
  escalated_at INTEGER,
  escalated_by TEXT REFERENCES users(id) ON DELETE RESTRICT,
  decided_at INTEGER,
  decided_by TEXT REFERENCES users(id) ON DELETE RESTRICT,
  outcome TEXT CHECK (outcome IN ('dismissed','actioned')),
  note TEXT CHECK (length(note) BETWEEN 1 AND 500),
  CHECK ((escalated_at IS NULL) = (escalated_by IS NULL) AND (escalated_at IS NULL OR level = 'admin')),
  CHECK ((decided_at IS NULL) = (decided_by IS NULL) AND (decided_at IS NULL) = (outcome IS NULL))
) STRICT;
CREATE UNIQUE INDEX case_open ON moderation_cases(user_id) WHERE decided_at IS NULL;
CREATE INDEX case_queue ON moderation_cases(level, opened_at) WHERE decided_at IS NULL;
CREATE INDEX case_person ON moderation_cases(user_id, id);
CREATE INDEX case_decided ON moderation_cases(decided_at) WHERE decided_at IS NOT NULL;
CREATE INDEX case_escalated ON moderation_cases(escalated_at) WHERE escalated_at IS NOT NULL;
CREATE INDEX case_note ON moderation_cases(decided_at) WHERE note IS NOT NULL;

-- `n` is all that staff see of the reporter. Texts and snapshots become NULL 90 days after the decision.
CREATE TABLE reports (
  case_id INTEGER NOT NULL REFERENCES moderation_cases(id) ON DELETE CASCADE,
  reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  n INTEGER NOT NULL,
  -- Number of the broken rule (project-docs/MODERATION_RULES.md); 0 is "something else".
  rule INTEGER NOT NULL CHECK (rule BETWEEN 0 AND 7),
  relation TEXT NOT NULL CHECK (relation IN ('friend','incoming','outgoing','declined','blocked','none')),
  text TEXT CHECK (length(text) BETWEEN 1 AND 500),
  name_seen TEXT,
  bio_seen TEXT,
  created_at INTEGER NOT NULL,
  false_at INTEGER,
  false_by TEXT REFERENCES users(id) ON DELETE RESTRICT,
  PRIMARY KEY (case_id, reporter_id),
  UNIQUE (case_id, n)
) STRICT, WITHOUT ROWID;
CREATE INDEX reports_reporter ON reports(reporter_id, created_at);
CREATE INDEX reports_false ON reports(reporter_id, false_at) WHERE false_at IS NOT NULL;
CREATE INDEX reports_full ON reports(created_at) WHERE text IS NOT NULL OR name_seen IS NOT NULL OR bio_seen IS NOT NULL;

-- Ties of a moderator that have ended lately, so that nobody unfriends a person in order to judge them.
CREATE TABLE staff_ties (
  staff_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ended_at INTEGER NOT NULL,
  PRIMARY KEY (staff_id, user_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX staff_ties_time ON staff_ties(ended_at);

-- --- sanctions and appeals ---------------------------------------------------------------------
-- `rule` is the number in project-docs/MODERATION_RULES.md. Rule 8 has no rows: false reports stop by themselves.
-- `offence` joins the rows of one decision and everything that later takes their place, `step` says for the which
-- time within a year the rule was broken. `by_role` is the role of the author at that moment: what an
-- administrator has decided is final.
-- Active: closed_at IS NULL and the term is not over. A warning, and a name or a description that is only
-- taken away, are closed at once ('done'). ends_at NULL while open means without a term.
CREATE TABLE sanctions (
  id INTEGER PRIMARY KEY AUTOINCREMENT CHECK (id > 0),
  -- What leaves the server: the row number would tell how many sanctions there are.
  code TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(5)))) CHECK (length(code) = 10),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('warning','name','bio','social','suspension')),
  rule INTEGER NOT NULL CHECK (rule BETWEEN 1 AND 7),
  offence TEXT NOT NULL CHECK (length(offence) = 10),
  step INTEGER NOT NULL CHECK (step >= 1),
  by_role TEXT NOT NULL CHECK (by_role IN ('moderator','admin')),
  case_id INTEGER REFERENCES moderation_cases(id) ON DELETE RESTRICT,
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at INTEGER NOT NULL,
  ends_at INTEGER CHECK (ends_at > created_at),
  closed_at INTEGER CHECK (closed_at >= created_at),
  closed_by TEXT REFERENCES users(id) ON DELETE RESTRICT,
  outcome TEXT CHECK (outcome IN ('done','expired','lifted','replaced')),
  seen_at INTEGER,
  CHECK ((closed_at IS NULL) = (outcome IS NULL)),
  CHECK (coalesce(outcome IN ('lifted','replaced'), 0) = (closed_by IS NOT NULL)),
  CHECK (kind <> 'warning' OR closed_at IS NOT NULL)
) STRICT;
CREATE UNIQUE INDEX sanction_open ON sanctions(user_id, kind) WHERE closed_at IS NULL;
CREATE INDEX sanction_person ON sanctions(user_id, id);
CREATE INDEX sanction_author ON sanctions(created_by, created_at);
CREATE INDEX sanction_case ON sanctions(case_id) WHERE case_id IS NOT NULL;
CREATE INDEX sanction_unseen ON sanctions(user_id) WHERE seen_at IS NULL;
CREATE INDEX sanction_due ON sanctions(ends_at) WHERE closed_at IS NULL AND ends_at IS NOT NULL;
CREATE INDEX sanction_closed ON sanctions(closed_at) WHERE closed_at IS NOT NULL;

-- One appeal per sanction, and only against a moderator.
CREATE TABLE appeals (
  sanction_id INTEGER PRIMARY KEY REFERENCES sanctions(id) ON DELETE CASCADE,
  text TEXT CHECK (length(text) BETWEEN 1 AND 1000),
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  decided_by TEXT REFERENCES users(id) ON DELETE RESTRICT,
  outcome TEXT CHECK (outcome IN ('kept','lifted')),
  CHECK ((decided_at IS NULL) = (decided_by IS NULL) AND (decided_at IS NULL) = (outcome IS NULL))
) STRICT;
CREATE INDEX appeal_queue ON appeals(created_at) WHERE decided_at IS NULL;

-- A suspended person who has proved who they are gets this instead of a session: it opens only the
-- reason, the term and the appeal.
CREATE TABLE suspended_visits (
  id_hash TEXT PRIMARY KEY NOT NULL CHECK (length(id_hash) = 64),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX suspended_visits_expiry ON suspended_visits(expires_at);
CREATE INDEX suspended_visits_user ON suspended_visits(user_id, expires_at);

-- An administrator looks for a name among hidden people as well, which social_search (0007) does not hold.
CREATE INDEX staff_search ON user_social_settings(search_key) WHERE search_key IS NOT NULL;

-- --- the log -----------------------------------------------------------------------------------
-- Ids only: no names, no texts, no reporter. Rows cannot be changed, and are deleted only after two years.
-- AUTOINCREMENT: a number missing between two rows shows that something was taken out.
-- The ids of all four tables are positive: a trigger sees -1 for "not given", so a stored -1 would block every insert.
CREATE TABLE moderation_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT CHECK (id > 0),
  at INTEGER NOT NULL DEFAULT (unixepoch()),
  actor_id TEXT,
  subject_id TEXT,
  action TEXT NOT NULL CHECK (length(action) BETWEEN 1 AND 40),
  ref INTEGER,
  detail TEXT CHECK (length(detail) <= 80)
) STRICT;
CREATE INDEX log_subject ON moderation_log(subject_id, id);
CREATE INDEX log_actor ON moderation_log(actor_id, id);
CREATE INDEX log_time ON moderation_log(at);

-- OR REPLACE deletes the old row without firing delete triggers, so a taken id is refused by hand.
CREATE TRIGGER log_insert BEFORE INSERT ON moderation_log
WHEN abs(NEW.at - unixepoch()) > 60 OR EXISTS (SELECT 1 FROM moderation_log WHERE id = NEW.id)
  OR NEW.id < -1 OR NEW.id = 0 OR NEW.id > 1 + (SELECT coalesce(max(id), 0) FROM moderation_log)
BEGIN SELECT RAISE(ABORT, 'log_fixed'); END;
CREATE TRIGGER log_update BEFORE UPDATE ON moderation_log
BEGIN SELECT RAISE(ABORT, 'log_fixed'); END;
CREATE TRIGGER log_delete BEFORE DELETE ON moderation_log WHEN OLD.at > unixepoch() - 63072000
BEGIN SELECT RAISE(ABORT, 'log_fixed'); END;

-- --- rules of the roles ------------------------------------------------------------------------
CREATE TRIGGER staff_insert BEFORE INSERT ON staff BEGIN
  SELECT RAISE(ABORT, 'staff_exists') WHERE EXISTS (SELECT 1 FROM staff
    WHERE id = NEW.id OR (user_id = NEW.user_id AND revoked_at IS NULL));
  UPDATE sanctions SET closed_at = ends_at, outcome = 'expired'
    WHERE user_id = NEW.user_id AND closed_at IS NULL AND ends_at <= unixepoch();
  SELECT RAISE(ABORT, 'staff_inactive') WHERE NEW.revoked_at IS NOT NULL
    OR NEW.id > 1 + (SELECT coalesce(max(id), 0) FROM staff)
    OR NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND status = 'active')
    OR EXISTS (SELECT 1 FROM sanctions WHERE user_id = NEW.user_id AND closed_at IS NULL);
  SELECT RAISE(ABORT, 'staff_inactive') WHERE abs(NEW.granted_at - unixepoch()) > 60;
  -- Exactly one Google identity: with two nobody can say which of them is the person's own.
  SELECT RAISE(ABORT, 'staff_identity') WHERE (SELECT count(*) FROM auth_identities
      WHERE user_id = NEW.user_id AND provider = 'google' AND disabled_at IS NULL) <> 1
    OR NOT EXISTS (SELECT 1 FROM auth_identities WHERE id = NEW.identity_id AND user_id = NEW.user_id
      AND provider = 'google' AND disabled_at IS NULL
      -- A thief of a password could swap the identity just before the role is given.
      AND (NEW.granted_by IS NULL OR created_at <= unixepoch() - 604800));
  SELECT RAISE(ABORT, 'staff_forbidden') WHERE NEW.granted_by IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM staff WHERE user_id = NEW.granted_by AND role = 'admin' AND revoked_at IS NULL);
END;
-- Only the end of a term may be written, once.
CREATE TRIGGER staff_update BEFORE UPDATE ON staff BEGIN
  SELECT RAISE(ABORT, 'staff_fixed') WHERE OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL
    OR (NEW.id, NEW.user_id, NEW.role, NEW.identity_id, NEW.granted_at)
      IS NOT (OLD.id, OLD.user_id, OLD.role, OLD.identity_id, OLD.granted_at)
    OR NEW.granted_by IS NOT OLD.granted_by;
  SELECT RAISE(ABORT, 'staff_fixed') WHERE abs(NEW.revoked_at - unixepoch()) > 60;
  SELECT RAISE(ABORT, 'staff_forbidden') WHERE NEW.revoked_by IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM staff WHERE user_id = NEW.revoked_by AND role = 'admin' AND revoked_at IS NULL);
  SELECT RAISE(ABORT, 'last_admin') WHERE OLD.role = 'admin' AND NOT EXISTS (
    SELECT 1 FROM staff WHERE role = 'admin' AND revoked_at IS NULL AND id <> OLD.id);
END;
CREATE TRIGGER staff_delete BEFORE DELETE ON staff
BEGIN SELECT RAISE(ABORT, 'staff_fixed'); END;
-- A person with a role cannot be suspended or removed: the role goes first, so the last administrator stays.
CREATE TRIGGER staff_status BEFORE UPDATE OF status ON users
WHEN NEW.status <> 'active' AND EXISTS (SELECT 1 FROM staff WHERE user_id = OLD.id AND revoked_at IS NULL)
BEGIN SELECT RAISE(ABORT, 'staff_active'); END;
-- OR REPLACE would take the row away without the trigger below.
CREATE TRIGGER staff_identity_insert BEFORE INSERT ON auth_identities
WHEN EXISTS (SELECT 1 FROM auth_identities i JOIN staff s ON s.user_id = i.user_id AND s.identity_id = i.id AND s.revoked_at IS NULL
  WHERE i.id = NEW.id OR (i.provider = NEW.provider AND i.namespace = NEW.namespace AND i.subject = NEW.subject))
BEGIN SELECT RAISE(ABORT, 'staff_identity'); END;
CREATE TRIGGER staff_identity_delete BEFORE DELETE ON auth_identities
WHEN EXISTS (SELECT 1 FROM staff WHERE user_id = OLD.user_id AND identity_id = OLD.id AND revoked_at IS NULL)
BEGIN SELECT RAISE(ABORT, 'staff_identity'); END;
CREATE TRIGGER staff_identity_update BEFORE UPDATE OF id, user_id, provider, namespace, subject, disabled_at ON auth_identities
WHEN EXISTS (SELECT 1 FROM staff WHERE user_id = OLD.user_id AND identity_id = OLD.id AND revoked_at IS NULL)
BEGIN SELECT RAISE(ABORT, 'staff_identity'); END;
CREATE TRIGGER staff_granted AFTER INSERT ON staff BEGIN
  INSERT INTO moderation_log(actor_id, subject_id, action, ref, detail)
  VALUES (NEW.granted_by, NEW.user_id, 'role_granted', NEW.id, NEW.role);
  UPDATE moderation_cases SET level = 'admin', version = version + 1 WHERE user_id = NEW.user_id AND decided_at IS NULL;
  UPDATE sessions SET staff_at = NULL WHERE user_id = NEW.user_id AND staff_at IS NOT NULL;
END;
CREATE TRIGGER staff_revoked AFTER UPDATE ON staff BEGIN
  INSERT INTO moderation_log(actor_id, subject_id, action, ref, detail)
  VALUES (NEW.revoked_by, NEW.user_id, 'role_revoked', NEW.id, NEW.role);
  UPDATE sessions SET staff_at = NULL WHERE user_id = NEW.user_id AND staff_at IS NOT NULL;
END;

-- --- rules of the cases ------------------------------------------------------------------------
-- A case about staff belongs to the administrator.
CREATE TRIGGER case_insert BEFORE INSERT ON moderation_cases BEGIN
  SELECT RAISE(ABORT, 'case_exists') WHERE EXISTS (SELECT 1 FROM moderation_cases
    WHERE id = NEW.id OR code = NEW.code OR (user_id = NEW.user_id AND decided_at IS NULL));
  -- IS, not =: OR REPLACE turns a NULL level into the default only after this trigger.
  SELECT RAISE(ABORT, 'case_level') WHERE (NEW.level IS 'admin')
    <> EXISTS (SELECT 1 FROM staff WHERE user_id = NEW.user_id AND revoked_at IS NULL);
  SELECT RAISE(ABORT, 'case_fixed') WHERE abs(NEW.opened_at - unixepoch()) > 60 OR NEW.version <> 1
    OR NEW.escalated_at IS NOT NULL OR NEW.decided_at IS NOT NULL OR NEW.note IS NOT NULL
    OR NEW.id > 1 + (SELECT coalesce(max(id), 0) FROM moderation_cases);
END;
-- A decided case never changes again, only its note goes with the other texts, and not before. The note of a
-- case that nobody has decided may go once the case is a year old.
CREATE TRIGGER case_update BEFORE UPDATE ON moderation_cases
WHEN OLD.decided_at IS NULL OR NEW.note IS NOT NULL OR (NEW.id, NEW.code, NEW.user_id, NEW.level, NEW.version, NEW.opened_at,
    NEW.escalated_at, NEW.escalated_by, NEW.decided_at, NEW.decided_by, NEW.outcome)
  IS NOT (OLD.id, OLD.code, OLD.user_id, OLD.level, OLD.version, OLD.opened_at,
    OLD.escalated_at, OLD.escalated_by, OLD.decided_at, OLD.decided_by, OLD.outcome) BEGIN
  SELECT RAISE(ABORT, 'case_fixed') WHERE OLD.decided_at IS NOT NULL
    OR (NEW.id, NEW.code, NEW.user_id, NEW.opened_at) IS NOT (OLD.id, OLD.code, OLD.user_id, OLD.opened_at)
    OR (NEW.level <> OLD.level AND NEW.escalated_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM staff WHERE user_id = OLD.user_id AND revoked_at IS NULL))
    OR NEW.version IS NOT OLD.version + 1 OR (OLD.level = 'admin' AND NEW.level IS NOT 'admin')
    -- A note goes only after the decision, or once the case is a year old.
    OR (OLD.note IS NOT NULL AND NEW.note IS NULL AND OLD.opened_at > unixepoch() - 31536000)
    OR (OLD.escalated_at IS NOT NULL AND (NEW.escalated_at, NEW.escalated_by) IS NOT (OLD.escalated_at, OLD.escalated_by));
END;
-- Who may decide a case or pass it on: a live role, never about oneself; a moderator neither in a case of the
-- administrator nor about somebody they are tied to.
CREATE TRIGGER case_act BEFORE UPDATE ON moderation_cases
WHEN OLD.decided_at IS NULL AND (NEW.decided_at IS NOT NULL OR (OLD.escalated_at IS NULL AND NEW.escalated_at IS NOT NULL)) BEGIN
  SELECT RAISE(ABORT, 'staff_forbidden') WHERE coalesce(NEW.decided_by, NEW.escalated_by) = OLD.user_id
    OR (NEW.decided_at IS NOT NULL AND NEW.escalated_at IS NOT OLD.escalated_at)
    OR NOT EXISTS (SELECT 1 FROM staff WHERE user_id = coalesce(NEW.decided_by, NEW.escalated_by) AND revoked_at IS NULL
      AND (role = 'admin' OR (OLD.level = 'moderator' AND (NEW.decided_at IS NULL OR NEW.level = 'moderator'))));
  SELECT RAISE(ABORT, 'staff_conflict') WHERE EXISTS (SELECT 1 FROM staff
      WHERE user_id = coalesce(NEW.decided_by, NEW.escalated_by) AND revoked_at IS NULL AND role = 'moderator')
    AND (EXISTS (SELECT 1 FROM reports WHERE case_id = OLD.id AND reporter_id = coalesce(NEW.decided_by, NEW.escalated_by))
      OR EXISTS (SELECT 1 FROM user_blocks WHERE blocker_id = coalesce(NEW.decided_by, NEW.escalated_by) AND blocked_id = OLD.user_id)
      OR EXISTS (SELECT 1 FROM staff_ties WHERE staff_id = coalesce(NEW.decided_by, NEW.escalated_by) AND user_id = OLD.user_id
        AND ended_at > unixepoch() - 7776000)
      OR EXISTS (SELECT 1 FROM friendships WHERE user_lo = min(coalesce(NEW.decided_by, NEW.escalated_by), OLD.user_id)
        AND user_hi = max(coalesce(NEW.decided_by, NEW.escalated_by), OLD.user_id) AND status IN ('pending','accepted')));
  -- A moderator acts only on what somebody has reported.
  SELECT RAISE(ABORT, 'staff_forbidden') WHERE NOT EXISTS (SELECT 1 FROM reports WHERE case_id = OLD.id)
    AND EXISTS (SELECT 1 FROM staff WHERE user_id = coalesce(NEW.decided_by, NEW.escalated_by) AND revoked_at IS NULL AND role = 'moderator');
  SELECT RAISE(ABORT, 'case_fixed') WHERE abs(coalesce(NEW.decided_at, NEW.escalated_at) - unixepoch()) > 60;
  SELECT RAISE(ABORT, 'staff_daily_limit') WHERE (SELECT count(*) FROM moderation_cases
      WHERE decided_at > unixepoch() - 86400 AND decided_by = coalesce(NEW.decided_by, NEW.escalated_by))
    + (SELECT count(*) FROM moderation_cases
      WHERE escalated_at > unixepoch() - 86400 AND escalated_by = coalesce(NEW.decided_by, NEW.escalated_by)) >= 60
    AND EXISTS (SELECT 1 FROM staff WHERE user_id = coalesce(NEW.decided_by, NEW.escalated_by) AND revoked_at IS NULL AND role = 'moderator');
END;
CREATE TRIGGER tie_friend_deleted AFTER DELETE ON friendships WHEN OLD.status IN ('pending','accepted') BEGIN
  INSERT OR REPLACE INTO staff_ties(staff_id, user_id, ended_at)
  SELECT user_id, iif(user_id = OLD.user_lo, OLD.user_hi, OLD.user_lo), unixepoch() FROM staff
    WHERE user_id IN (OLD.user_lo, OLD.user_hi) AND revoked_at IS NULL
      -- Not while one of the two is being deleted.
      AND 2 = (SELECT count(*) FROM users WHERE id IN (OLD.user_lo, OLD.user_hi));
END;
CREATE TRIGGER tie_friend_declined AFTER UPDATE OF status ON friendships
WHEN OLD.status IN ('pending','accepted') AND NEW.status NOT IN ('pending','accepted') BEGIN
  INSERT OR REPLACE INTO staff_ties(staff_id, user_id, ended_at)
  SELECT user_id, iif(user_id = OLD.user_lo, OLD.user_hi, OLD.user_lo), unixepoch() FROM staff
    WHERE user_id IN (OLD.user_lo, OLD.user_hi) AND revoked_at IS NULL
      -- Not while one of the two is being deleted.
      AND 2 = (SELECT count(*) FROM users WHERE id IN (OLD.user_lo, OLD.user_hi));
END;
CREATE TRIGGER tie_unblocked AFTER DELETE ON user_blocks
WHEN EXISTS (SELECT 1 FROM staff WHERE user_id = OLD.blocker_id AND revoked_at IS NULL)
  AND 2 = (SELECT count(*) FROM users WHERE id IN (OLD.blocker_id, OLD.blocked_id)) BEGIN
  INSERT OR REPLACE INTO staff_ties(staff_id, user_id, ended_at) VALUES (OLD.blocker_id, OLD.blocked_id, unixepoch());
END;
-- A tie is remembered for 90 days, unless one of the two is deleted.
CREATE TRIGGER tie_delete BEFORE DELETE ON staff_ties
WHEN OLD.ended_at > unixepoch() - 7776000 AND 2 = (SELECT count(*) FROM users WHERE id IN (OLD.staff_id, OLD.user_id))
BEGIN SELECT RAISE(ABORT, 'tie_fixed'); END;
CREATE TRIGGER case_logged AFTER UPDATE ON moderation_cases
WHEN OLD.decided_at IS NULL AND (NEW.decided_at IS NOT NULL OR (OLD.escalated_at IS NULL AND NEW.escalated_at IS NOT NULL)) BEGIN
  INSERT INTO moderation_log(actor_id, subject_id, action, ref, detail)
  VALUES (coalesce(NEW.decided_by, NEW.escalated_by), NEW.user_id,
    CASE WHEN NEW.decided_at IS NULL THEN 'case_escalated' ELSE 'case_decided' END, NEW.id, NEW.outcome);
END;
CREATE TRIGGER case_delete BEFORE DELETE ON moderation_cases
WHEN OLD.decided_at IS NULL OR OLD.decided_at > unixepoch() - 31536000
BEGIN SELECT RAISE(ABORT, 'case_fixed'); END;

CREATE TRIGGER report_insert BEFORE INSERT ON reports BEGIN
  SELECT RAISE(ABORT, 'report_fixed') WHERE EXISTS (SELECT 1 FROM reports WHERE case_id = NEW.case_id
      AND (reporter_id = NEW.reporter_id OR n = NEW.n))
    OR NOT EXISTS (SELECT 1 FROM moderation_cases WHERE id = NEW.case_id AND decided_at IS NULL
      AND user_id <> NEW.reporter_id);
  -- Three false reports within a year stop new ones for 30 days after the last.
  SELECT RAISE(ABORT, 'reports_restricted') WHERE (SELECT count(*) >= 3 AND max(false_at) > unixepoch() - 2592000
    FROM reports WHERE reporter_id = NEW.reporter_id AND false_at > unixepoch() - 31536000);
  SELECT RAISE(ABORT, 'report_fixed') WHERE abs(NEW.created_at - unixepoch()) > 60 OR NEW.false_at IS NOT NULL OR NEW.false_by IS NOT NULL;
END;
CREATE TRIGGER report_added AFTER INSERT ON reports BEGIN
  UPDATE moderation_cases SET version = version + 1 WHERE id = NEW.case_id;
END;
-- A decision is about the name and the description that were on the page. A save that changes neither
-- leaves the case as it is.
CREATE TRIGGER case_renamed AFTER UPDATE OF display_name, bio ON user_profiles
WHEN NEW.display_name IS NOT OLD.display_name OR NEW.bio IS NOT OLD.bio BEGIN
  UPDATE moderation_cases SET version = version + 1 WHERE user_id = NEW.user_id AND decided_at IS NULL;
END;
-- Only the texts may go, and only to NULL, after the decision or after a year without one. Only the batch that dismisses the case may call a report false, and
-- only an administrator may take that back.
CREATE TRIGGER report_update BEFORE UPDATE ON reports
WHEN (NEW.case_id, NEW.reporter_id, NEW.n, NEW.rule, NEW.relation, NEW.created_at)
    IS NOT (OLD.case_id, OLD.reporter_id, OLD.n, OLD.rule, OLD.relation, OLD.created_at)
  OR (NEW.text IS NOT NULL AND NEW.text IS NOT OLD.text) OR (NEW.name_seen IS NOT NULL AND NEW.name_seen IS NOT OLD.name_seen)
  OR (NEW.bio_seen IS NOT NULL AND NEW.bio_seen IS NOT OLD.bio_seen)
  OR (((NEW.text IS NULL AND OLD.text IS NOT NULL) OR (NEW.name_seen IS NULL AND OLD.name_seen IS NOT NULL)
      OR (NEW.bio_seen IS NULL AND OLD.bio_seen IS NOT NULL))
    AND OLD.created_at > unixepoch() - 31536000 AND EXISTS (SELECT 1 FROM moderation_cases WHERE id = OLD.case_id AND decided_at IS NULL))
  OR ((NEW.false_at, NEW.false_by) IS NOT (OLD.false_at, OLD.false_by) AND NOT CASE WHEN NEW.false_at IS NULL
    THEN EXISTS (SELECT 1 FROM staff WHERE user_id = NEW.false_by AND role = 'admin' AND revoked_at IS NULL)
    ELSE OLD.false_at IS NULL AND abs(NEW.false_at - unixepoch()) <= 60 AND EXISTS (SELECT 1 FROM moderation_cases
      WHERE id = OLD.case_id AND outcome = 'dismissed' AND decided_at = NEW.false_at AND decided_by = NEW.false_by) END)
BEGIN SELECT RAISE(ABORT, 'report_fixed'); END;
-- No subject here: the log must not lead to the reporter.
CREATE TRIGGER report_false AFTER UPDATE OF false_at ON reports WHEN NEW.false_at IS NOT OLD.false_at BEGIN
  INSERT INTO moderation_log(actor_id, action, ref, detail)
  VALUES (NEW.false_by, iif(NEW.false_at IS NULL, 'report_cleared', 'report_false'), NEW.case_id, NEW.n);
END;
-- The case itself is gone already when a deletion comes from it.
CREATE TRIGGER report_delete BEFORE DELETE ON reports WHEN EXISTS (SELECT 1 FROM moderation_cases WHERE id = OLD.case_id)
BEGIN SELECT RAISE(ABORT, 'report_fixed'); END;

-- --- rules of the sanctions --------------------------------------------------------------------
CREATE TRIGGER sanction_insert BEFORE INSERT ON sanctions BEGIN
  -- One whose term is over but that nobody has closed yet must not stand in the way.
  UPDATE sanctions SET closed_at = ends_at, outcome = 'expired'
    WHERE user_id = NEW.user_id AND closed_at IS NULL AND ends_at <= unixepoch();
  SELECT RAISE(ABORT, 'sanction_exists') WHERE EXISTS (SELECT 1 FROM sanctions
    WHERE id = NEW.id OR code = NEW.code OR (user_id = NEW.user_id AND kind = NEW.kind AND closed_at IS NULL AND NEW.closed_at IS NULL));
  SELECT RAISE(ABORT, 'sanction_term') WHERE abs(NEW.created_at - unixepoch()) > 60 OR NEW.seen_at IS NOT NULL
    OR NEW.id > 1 + (SELECT coalesce(max(id), 0) FROM sanctions)
    OR (NEW.closed_at IS NOT NULL AND (NEW.outcome <> 'done' OR NEW.closed_at <> NEW.created_at
      OR NEW.ends_at IS NOT NULL OR NEW.kind NOT IN ('warning','name','bio')));
  SELECT RAISE(ABORT, 'sanction_target') WHERE NEW.user_id = NEW.created_by
    OR NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id
      AND (status = 'active' OR (status = 'suspended' AND NEW.kind <> 'suspension')))
    OR EXISTS (SELECT 1 FROM staff WHERE user_id = NEW.user_id AND revoked_at IS NULL);
  SELECT RAISE(ABORT, 'staff_forbidden') WHERE NOT EXISTS (SELECT 1 FROM staff
      WHERE user_id = NEW.created_by AND revoked_at IS NULL AND role = NEW.by_role)
    -- The case is about this very person, and its code names the offence.
    OR (NEW.case_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM moderation_cases
      WHERE id = NEW.case_id AND user_id = NEW.user_id AND code = NEW.offence))
    OR (NEW.case_id IS NULL AND EXISTS (SELECT 1 FROM moderation_cases WHERE code = NEW.offence))
    -- A moderator acts in the batch that decides the case, or stops a dangerous person while passing it on.
    OR (NEW.by_role = 'moderator' AND NOT EXISTS (SELECT 1 FROM moderation_cases c WHERE c.id = NEW.case_id
      AND ((c.decided_by = NEW.created_by AND c.outcome = 'actioned' AND c.decided_at = NEW.created_at)
        OR (NEW.kind = 'suspension' AND c.decided_at IS NULL
          AND c.escalated_by = NEW.created_by AND c.escalated_at = NEW.created_at))))
    -- An administrator beside a case: once it is decided, or with the suspension of passing it on.
    OR (NEW.by_role = 'admin' AND NEW.case_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM moderation_cases c WHERE c.id = NEW.case_id
      AND (c.decided_at IS NOT NULL
        OR (NEW.kind = 'suspension' AND c.escalated_by = NEW.created_by AND c.escalated_at = NEW.created_at))));
  -- One row of a kind and one rule for what a moderator does about a case, also after a row was lifted.
  SELECT RAISE(ABORT, 'sanction_exists') WHERE NEW.by_role = 'moderator' AND EXISTS (SELECT 1 FROM sanctions
    WHERE user_id = NEW.user_id AND offence = NEW.offence AND by_role = 'moderator' AND (kind = NEW.kind OR rule <> NEW.rule));
  -- Offences and not rows: one decision may take a name away and warn. What was lifted or replaced does not count,
  -- and neither does a mere warning for requests, which rule 3 puts before the first time.
  SELECT RAISE(ABORT, 'sanction_step') WHERE NEW.step <> 1 + (SELECT count(DISTINCT offence) FROM sanctions
    WHERE user_id = NEW.user_id AND rule = NEW.rule AND offence <> NEW.offence AND created_at > NEW.created_at - 31536000
      AND coalesce(outcome NOT IN ('lifted','replaced'), 1) AND NOT (rule = 3 AND kind = 'warning'));
  -- The table of the rules binds a moderator: exactly what it says or milder. Every pair not named here is refused.
  SELECT RAISE(ABORT, 'sanction_scale') WHERE NEW.by_role = 'moderator' AND NOT CASE NEW.kind
    WHEN 'warning' THEN 1
    WHEN 'suspension' THEN coalesce(NEW.ends_at <= NEW.created_at + 604800, 0) AND CASE NEW.rule
      WHEN 1 THEN NEW.step >= 3
      -- From here on the table asks for more than 7 days, so the case has to go to the administrator.
      WHEN 2 THEN NEW.step >= 2 AND EXISTS (SELECT 1 FROM moderation_cases WHERE id = NEW.case_id AND decided_at IS NULL)
      WHEN 3 THEN NEW.step >= 3 AND EXISTS (SELECT 1 FROM moderation_cases WHERE id = NEW.case_id AND decided_at IS NULL)
      ELSE EXISTS (SELECT 1 FROM moderation_cases WHERE id = NEW.case_id AND decided_at IS NULL) END
    WHEN 'social' THEN CASE NEW.rule WHEN 1 THEN 0 WHEN 2 THEN 0
      WHEN 3 THEN coalesce(NEW.ends_at <= NEW.created_at + iif(NEW.step = 1, 604800, 2592000), 0)
        -- Three different people within 30 days, or somebody again after a warning or a restriction: a report
        -- made after it, in any case of the person, and not marked false.
        AND (EXISTS (SELECT 1 FROM sanctions WHERE user_id = NEW.user_id AND rule = 3 AND offence <> NEW.offence
            AND created_at > NEW.created_at - 31536000 AND coalesce(outcome NOT IN ('lifted','replaced'), 1)
            AND EXISTS (SELECT 1 FROM moderation_cases x JOIN reports f ON f.case_id = x.id WHERE x.user_id = sanctions.user_id
              AND f.rule = 3 AND f.false_at IS NULL AND f.created_at > sanctions.created_at))
          OR 3 <= (SELECT count(DISTINCT r.reporter_id) FROM moderation_cases c JOIN reports r ON r.case_id = c.id
            WHERE c.user_id = NEW.user_id AND r.rule = 3 AND r.false_at IS NULL AND r.created_at > NEW.created_at - 2592000))
      ELSE coalesce(NEW.ends_at <= NEW.created_at + 2592000, 0) END
    -- A name or a description: taken away once, or locked for up to 30 days.
    ELSE NEW.rule <> 3 AND (NEW.closed_at IS NOT NULL
      OR (coalesce(NEW.ends_at <= NEW.created_at + 2592000, 0) AND (NEW.rule > 3 OR NEW.step >= 2))) END;
  -- What an administrator has lifted on appeal, the moderator who gave it does not simply put back.
  SELECT RAISE(ABORT, 'appeal_lifted') WHERE NEW.by_role = 'moderator' AND EXISTS (SELECT 1 FROM sanctions s
    JOIN appeals a ON a.sanction_id = s.id WHERE s.user_id = NEW.user_id AND s.kind = NEW.kind
      AND s.created_by = NEW.created_by AND a.outcome = 'lifted' AND a.decided_at > unixepoch() - 2592000);
  SELECT RAISE(ABORT, 'staff_daily_limit') WHERE (SELECT count(*) FROM sanctions
      WHERE created_by = NEW.created_by AND created_at > NEW.created_at - 86400) >= 30
    AND EXISTS (SELECT 1 FROM staff WHERE user_id = NEW.created_by AND revoked_at IS NULL AND role = 'moderator');
END;
-- A sanction is closed once: by its term, or by an administrator. One already 'done' or 'expired' may still be
-- lifted, so that it no longer counts against the person. While an appeal waits, only its answer closes it,
-- so that no appeal is left without one.
CREATE TRIGGER sanction_update BEFORE UPDATE ON sanctions BEGIN
  SELECT RAISE(ABORT, 'sanction_fixed') WHERE
    (NEW.id, NEW.code, NEW.user_id, NEW.kind, NEW.rule, NEW.offence, NEW.step, NEW.by_role, NEW.created_by, NEW.created_at)
      IS NOT (OLD.id, OLD.code, OLD.user_id, OLD.kind, OLD.rule, OLD.offence, OLD.step, OLD.by_role, OLD.created_by, OLD.created_at)
    OR NEW.case_id IS NOT OLD.case_id OR NEW.ends_at IS NOT OLD.ends_at
    OR (OLD.seen_at IS NOT NULL AND NEW.seen_at IS NOT OLD.seen_at)
    OR (OLD.outcome IS NOT NULL AND NEW.outcome IS NOT OLD.outcome AND (OLD.outcome NOT IN ('done','expired') OR NEW.outcome IS NOT 'lifted'))
    OR (OLD.outcome IS NOT NULL AND NEW.outcome IS OLD.outcome
      AND (NEW.closed_at, NEW.closed_by) IS NOT (OLD.closed_at, OLD.closed_by))
    OR (NEW.outcome = 'done' AND OLD.outcome IS NULL)
    OR (NEW.outcome = 'expired' AND OLD.outcome IS NULL AND coalesce(OLD.ends_at > unixepoch(), 1));
  SELECT RAISE(ABORT, 'staff_forbidden') WHERE NEW.closed_by IS NOT NULL AND OLD.closed_by IS NULL
    AND (NEW.closed_by = OLD.user_id OR NOT EXISTS (SELECT 1 FROM staff
      WHERE user_id = NEW.closed_by AND role = 'admin' AND revoked_at IS NULL));
  SELECT RAISE(ABORT, 'sanction_fixed') WHERE NEW.outcome = 'lifted' AND NEW.closed_at IS NOT OLD.closed_at
    AND abs(NEW.closed_at - unixepoch()) > 60;
  SELECT RAISE(ABORT, 'appeal_open') WHERE NEW.closed_by IS NOT NULL AND OLD.closed_by IS NULL
    AND EXISTS (SELECT 1 FROM appeals WHERE sanction_id = OLD.id AND decided_at IS NULL);
END;
CREATE TRIGGER sanction_delete BEFORE DELETE ON sanctions
WHEN OLD.closed_at IS NULL OR OLD.closed_at > unixepoch() - 31536000
  OR EXISTS (SELECT 1 FROM appeals WHERE sanction_id = OLD.id AND decided_at IS NULL)
BEGIN SELECT RAISE(ABORT, 'sanction_fixed'); END;

CREATE TRIGGER sanction_applied AFTER INSERT ON sanctions BEGIN
  INSERT INTO moderation_log(actor_id, subject_id, action, ref, detail)
  VALUES (NEW.created_by, NEW.user_id, 'sanction_' || NEW.kind, NEW.id,
    'rule ' || NEW.rule || ' step ' || NEW.step || CASE WHEN NEW.closed_at IS NOT NULL THEN '' WHEN NEW.ends_at IS NULL THEN ' forever'
      ELSE ' ' || (NEW.ends_at - NEW.created_at) || 's' END);
  UPDATE users SET status = 'suspended', updated_at = unixepoch() WHERE id = NEW.user_id AND NEW.kind = 'suspension';
  UPDATE user_profiles SET display_name = NULL, updated_at = unixepoch() WHERE user_id = NEW.user_id AND NEW.kind = 'name';
  UPDATE user_privacy SET level = 'private', updated_at = unixepoch()
    WHERE user_id = NEW.user_id AND category = 'leaderboard' AND NEW.kind = 'name';
  UPDATE user_profiles SET bio = '', updated_at = unixepoch() WHERE user_id = NEW.user_id AND NEW.kind = 'bio';
  DELETE FROM invite_links WHERE user_id = NEW.user_id AND NEW.kind = 'social';
  DELETE FROM friendships WHERE NEW.kind = 'social' AND (user_lo = NEW.user_id OR user_hi = NEW.user_id)
    AND status = 'pending' AND requested_by = NEW.user_id;
END;
CREATE TRIGGER sanction_ended AFTER UPDATE OF closed_at, outcome ON sanctions
WHEN NEW.outcome IS NOT OLD.outcome BEGIN
  INSERT INTO moderation_log(actor_id, subject_id, action, ref, detail)
  VALUES (NEW.closed_by, NEW.user_id, 'sanction_' || NEW.outcome, NEW.id, NEW.kind);
  -- Only what this suspension did: not a profile that is being deleted, and not a later suspension.
  UPDATE users SET status = 'active', updated_at = unixepoch()
    WHERE id = NEW.user_id AND status = 'suspended' AND NEW.kind = 'suspension' AND OLD.closed_at IS NULL;
END;

-- What an administrator has decided, or put in the place of a moderator's decision, takes no appeal. That
-- also holds for the moderator's row of an offence the administrator has decided again (moderation.js asks the same).
CREATE TRIGGER appeal_insert BEFORE INSERT ON appeals
WHEN EXISTS (SELECT 1 FROM appeals WHERE sanction_id = NEW.sanction_id) OR NEW.decided_at IS NOT NULL
  OR abs(NEW.created_at - unixepoch()) > 60
  OR NOT EXISTS (SELECT 1 FROM sanctions WHERE id = NEW.sanction_id AND by_role = 'moderator' AND coalesce(outcome, 'open') IN ('open','done','expired')
    AND ((closed_at IS NULL AND coalesce(ends_at > unixepoch(), 1)) OR created_at > unixepoch() - 2592000)
    AND NOT EXISTS (SELECT 1 FROM sanctions a WHERE a.user_id = sanctions.user_id AND a.offence = sanctions.offence
      AND a.by_role = 'admin' AND coalesce(a.outcome <> 'lifted', 1)
      AND (sanctions.closed_at IS NOT NULL OR coalesce(sanctions.ends_at <= unixepoch(), 0) OR a.kind = sanctions.kind)))
BEGIN SELECT RAISE(ABORT, 'appeal_closed'); END;
-- A case that was passed on is another one once its suspension is appealed: nobody decides it on a page without
-- the appeal.
CREATE TRIGGER appeal_filed AFTER INSERT ON appeals BEGIN
  UPDATE moderation_cases SET version = version + 1
    WHERE decided_at IS NULL AND id = (SELECT case_id FROM sanctions WHERE id = NEW.sanction_id);
END;
-- An administrator answers, once and finally.
CREATE TRIGGER appeal_update BEFORE UPDATE ON appeals BEGIN
  SELECT RAISE(ABORT, 'appeal_fixed') WHERE NEW.sanction_id <> OLD.sanction_id OR NEW.created_at <> OLD.created_at
    OR (NEW.text IS NOT OLD.text AND (NEW.text IS NOT NULL OR OLD.decided_at IS NULL))
    OR (OLD.decided_at IS NOT NULL
      AND (NEW.decided_at, NEW.decided_by, NEW.outcome) IS NOT (OLD.decided_at, OLD.decided_by, OLD.outcome));
  SELECT RAISE(ABORT, 'staff_forbidden') WHERE OLD.decided_at IS NULL AND NEW.decided_at IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM staff WHERE user_id = NEW.decided_by AND role = 'admin' AND revoked_at IS NULL
      AND user_id <> (SELECT user_id FROM sanctions WHERE id = OLD.sanction_id));
  SELECT RAISE(ABORT, 'appeal_fixed') WHERE OLD.decided_at IS NULL AND abs(NEW.decided_at - unixepoch()) > 60;
END;
CREATE TRIGGER appeal_decided AFTER UPDATE ON appeals WHEN OLD.decided_at IS NULL AND NEW.decided_at IS NOT NULL BEGIN
  INSERT INTO moderation_log(actor_id, subject_id, action, ref, detail)
    SELECT NEW.decided_by, user_id, 'appeal_decided', id, NEW.outcome FROM sanctions WHERE id = NEW.sanction_id;
  UPDATE sanctions SET closed_at = coalesce(closed_at, max(NEW.decided_at, created_at)), closed_by = NEW.decided_by, outcome = 'lifted'
    WHERE id = NEW.sanction_id AND NEW.outcome = 'lifted' AND (outcome IS NULL OR outcome IN ('done','expired'));
END;
CREATE TRIGGER appeal_delete BEFORE DELETE ON appeals WHEN EXISTS (SELECT 1 FROM sanctions WHERE id = OLD.sanction_id)
BEGIN SELECT RAISE(ABORT, 'appeal_fixed'); END;

-- --- what a sanction stops in the older tables ---------------------------------------------------
-- IGNORE and not ABORT: linking a game sets the first name in the same batch and must still go through.
-- The Worker sees that no row changed and answers 409.
CREATE TRIGGER sanction_name_lock BEFORE UPDATE OF display_name ON user_profiles
WHEN NEW.display_name IS NOT NULL AND NEW.display_name IS NOT OLD.display_name
  AND EXISTS (SELECT 1 FROM sanctions WHERE user_id = OLD.user_id AND kind = 'name' AND closed_at IS NULL
    AND coalesce(ends_at > unixepoch(), 1))
BEGIN SELECT RAISE(IGNORE); END;
-- An upsert or OR REPLACE with a name. A locked person has none, so a row without a name passes.
CREATE TRIGGER sanction_name_lock_insert BEFORE INSERT ON user_profiles
WHEN NEW.display_name IS NOT NULL AND EXISTS (SELECT 1 FROM sanctions WHERE user_id = NEW.user_id AND kind = 'name' AND closed_at IS NULL
    AND coalesce(ends_at > unixepoch(), 1))
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER sanction_search_lock BEFORE UPDATE OF search_key ON user_social_settings
WHEN NEW.search_key IS NOT NULL AND EXISTS (SELECT 1 FROM sanctions WHERE user_id = OLD.user_id AND kind = 'name'
    AND closed_at IS NULL AND coalesce(ends_at > unixepoch(), 1))
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER sanction_bio_lock BEFORE UPDATE OF bio ON user_profiles
WHEN NEW.bio <> '' AND NEW.bio <> OLD.bio AND EXISTS (SELECT 1 FROM sanctions WHERE user_id = OLD.user_id AND kind = 'bio'
    AND closed_at IS NULL AND coalesce(ends_at > unixepoch(), 1))
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER sanction_social_insert BEFORE INSERT ON friendships
WHEN NEW.status = 'pending' AND EXISTS (SELECT 1 FROM sanctions WHERE user_id = NEW.requested_by AND kind = 'social'
    AND closed_at IS NULL AND coalesce(ends_at > unixepoch(), 1))
BEGIN SELECT RAISE(ABORT, 'social_restricted'); END;
CREATE TRIGGER sanction_social_update BEFORE UPDATE ON friendships
WHEN NEW.status = 'pending' AND (OLD.status <> 'pending' OR NEW.requested_by IS NOT OLD.requested_by) AND EXISTS (SELECT 1 FROM sanctions
    WHERE user_id = NEW.requested_by AND kind = 'social' AND closed_at IS NULL AND coalesce(ends_at > unixepoch(), 1))
BEGIN SELECT RAISE(ABORT, 'social_restricted'); END;
CREATE TRIGGER sanction_social_invite BEFORE INSERT ON invite_links
WHEN EXISTS (SELECT 1 FROM sanctions WHERE user_id = NEW.user_id AND kind = 'social' AND closed_at IS NULL
    AND coalesce(ends_at > unixepoch(), 1))
BEGIN SELECT RAISE(ABORT, 'social_restricted'); END;

-- It made the end of a suspension fail when a friend had filled the free place meanwhile. Such a list may
-- now stand above its limit; the guards of friendships and user_blocks still refuse every addition to it.
DROP TRIGGER social_reactivation_guard;
