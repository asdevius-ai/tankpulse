// The statements of the Phase 11 routes that the checks of 0011 need, until the Worker modules exist.
// They work on a D1 (or the node:sqlite stand-in); `me`, `to` and `p…` are user ids, public ids being equal.
const DAY = 86400;
const YEAR = 365 * DAY;

export const report = (DB, { me, to, rule = 4, text = 'text', at }) => {
  const target = `FROM users u WHERE u.public_id = ?1 AND u.status = 'active' AND u.id <> ?2
    AND EXISTS (SELECT 1 FROM users m WHERE m.id = ?2 AND m.status = 'active')
    AND NOT EXISTS (SELECT 1 FROM reports r CROSS JOIN moderation_cases c ON c.id = r.case_id
      WHERE r.reporter_id = ?2 AND c.user_id = u.id AND (c.decided_at IS NULL OR r.created_at > ?3 - ${DAY}))`;
  return DB.batch([
    DB.prepare(`INSERT INTO moderation_cases(user_id, level, opened_at)
      SELECT u.id, CASE WHEN EXISTS (SELECT 1 FROM staff WHERE user_id = u.id AND revoked_at IS NULL) THEN 'admin' ELSE 'moderator' END, ?3
      ${target} AND NOT EXISTS (SELECT 1 FROM moderation_cases WHERE user_id = u.id AND decided_at IS NULL)`).bind(to, me, at),
    DB.prepare(`INSERT INTO reports(case_id, reporter_id, n, rule, relation, text, name_seen, bio_seen, created_at)
      SELECT (SELECT id FROM moderation_cases WHERE user_id = u.id AND decided_at IS NULL), ?2,
        1 + (SELECT coalesce(max(n), 0) FROM reports WHERE case_id = (SELECT id FROM moderation_cases WHERE user_id = u.id AND decided_at IS NULL)),
        ?4, coalesce((SELECT 'blocked' FROM user_blocks WHERE blocker_id = ?2 AND blocked_id = u.id),
          (SELECT CASE status WHEN 'accepted' THEN 'friend' WHEN 'declined' THEN 'declined' ELSE iif(requested_by = ?2, 'outgoing', 'incoming') END
            FROM friendships WHERE user_lo = min(?2, u.id) AND user_hi = max(?2, u.id)), 'none'),
        ?5, (SELECT display_name FROM user_profiles WHERE user_id = u.id),
        (SELECT p.bio FROM user_profiles p JOIN user_privacy x ON x.user_id = u.id AND x.category = 'profile' AND x.level = 'friends'
          WHERE p.user_id = u.id AND EXISTS (SELECT 1 FROM friendships WHERE user_lo = min(?2, u.id) AND user_hi = max(?2, u.id) AND status = 'accepted')), ?3
      ${target}`).bind(to, me, at, rule, text),
  ]);
};

// Rows of one decision: [[kind, rule, days]], days 0 = taken away once. The case names the offence.
const punishments = (DB, list, { me, id, version, at }, acted) => list.map(([kind, rule, days]) => DB.prepare(`INSERT INTO sanctions(
    user_id, kind, rule, offence, step, by_role, case_id, created_by, created_at, ends_at, closed_at, outcome)
  SELECT c.user_id, ?1, ?2, c.code,
    1 + (SELECT count(DISTINCT offence) FROM sanctions WHERE user_id = c.user_id AND rule = ?2 AND offence <> c.code
      AND created_at > ?4 - ${YEAR} AND coalesce(outcome NOT IN ('lifted','replaced'), 1) AND NOT (rule = 3 AND kind = 'warning')),
    (SELECT role FROM staff WHERE user_id = ?3 AND revoked_at IS NULL), c.id, ?3, ?4, ?5, ?6, ?7
  FROM moderation_cases c WHERE c.id = ?8 AND c.version = ?9 + 1 AND c.${acted}_by = ?3 AND c.${acted}_at = ?4`)
  .bind(kind, rule, me, at, days ? at + days * DAY : null, days === 0 ? at : null, days === 0 ? 'done' : null, id, version));

export const decide = (DB, { me, id, version, outcome, sanctions = [], at }) => DB.batch([
  DB.prepare(`UPDATE moderation_cases SET decided_at = ?1, decided_by = ?2, outcome = ?3, note = 'note', version = version + 1
    WHERE id = ?4 AND version = ?5 AND decided_at IS NULL`).bind(at, me, outcome, id, version),
  ...punishments(DB, sanctions, { me, id, version, at }, 'decided'),
]);

// Passing a case on, with the suspension that holds until the administrator decides.
export const escalate = (DB, { me, id, version, sanctions = [], at }) => DB.batch([
  DB.prepare(`UPDATE moderation_cases SET level = 'admin', escalated_at = ?1, escalated_by = ?2, version = version + 1
    WHERE id = ?3 AND version = ?4 AND decided_at IS NULL AND escalated_at IS NULL`).bind(at, me, id, version),
  ...punishments(DB, sanctions, { me, id, version, at }, 'escalated'),
]);

export const appeal = (DB, { id, at }) => DB.prepare('INSERT INTO appeals(sanction_id, text, created_at) VALUES (?, ?, ?)').bind(id, 'why', at).run();
export const lift = (DB, { me, id, at }) => DB.prepare(`UPDATE sanctions SET closed_at = ?1, closed_by = ?2, outcome = 'lifted'
  WHERE id = ?3 AND closed_at IS NULL`).bind(at, me, id).run();
// The administrator puts a new term in the place of a decision: the same offence, rule and case.
export const replace = (DB, { me, id, days, at }) => DB.batch([
  DB.prepare(`UPDATE sanctions SET closed_at = ?1, closed_by = ?2, outcome = 'replaced' WHERE id = ?3 AND closed_at IS NULL`).bind(at, me, id),
  DB.prepare(`INSERT INTO sanctions(user_id, kind, rule, offence, step, by_role, case_id, created_by, created_at, ends_at)
    SELECT user_id, kind, rule, offence, step, 'admin', case_id, ?2, ?1, ?4 FROM sanctions WHERE id = ?3 AND closed_by = ?2 AND outcome = 'replaced'`)
    .bind(at, me, id, days ? at + days * DAY : null),
]);

const FREE = `NOT EXISTS (SELECT 1 FROM reports r WHERE r.case_id = c.id AND r.reporter_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM user_blocks WHERE blocker_id = ?1 AND blocked_id = c.user_id)
  AND NOT EXISTS (SELECT 1 FROM staff_ties WHERE staff_id = ?1 AND user_id = c.user_id AND ended_at > unixepoch() - 7776000)
  AND NOT EXISTS (SELECT 1 FROM friendships WHERE user_lo = min(?1, c.user_id) AND user_hi = max(?1, c.user_id) AND status IN ('pending','accepted'))`;
export const queue = (DB, { me }) => DB.prepare(`SELECT c.id, c.opened_at, p.display_name, (SELECT count(*) FROM reports WHERE case_id = c.id) AS people,
    (SELECT group_concat(DISTINCT rule) FROM reports WHERE case_id = c.id) AS rules
  FROM moderation_cases c JOIN user_profiles p ON p.user_id = c.user_id
  WHERE c.decided_at IS NULL AND c.level = 'moderator' AND c.user_id <> ?1 AND ${FREE} ORDER BY c.opened_at, c.id LIMIT 31`).bind(me).all();
export const openCase = (DB, { me, id }) => DB.batch([
  DB.prepare(`SELECT c.*, p.display_name, p.avatar_kind, p.avatar_id FROM moderation_cases c JOIN user_profiles p ON p.user_id = c.user_id
    WHERE c.id = ?2 AND c.level = 'moderator' AND c.user_id <> ?1 AND ${FREE}`).bind(me, id),
  DB.prepare(`SELECT r.n, r.rule, r.relation, r.text, r.name_seen, r.bio_seen, r.created_at,
      (SELECT count(*) FROM reports o JOIN moderation_cases x ON x.id = o.case_id WHERE o.reporter_id = r.reporter_id AND x.outcome = 'actioned') AS confirmed,
      (SELECT count(*) FROM reports o JOIN moderation_cases x ON x.id = o.case_id WHERE o.reporter_id = r.reporter_id AND x.outcome = 'dismissed') AS dismissed
    FROM reports r WHERE r.case_id = ?1 ORDER BY r.n LIMIT 50`).bind(id),
  DB.prepare(`SELECT s.kind, s.rule, s.step, s.created_at, s.ends_at, s.outcome FROM sanctions s WHERE s.user_id = (SELECT user_id FROM moderation_cases WHERE id = ?1)
    AND s.outcome IS NOT 'lifted' ORDER BY s.id DESC LIMIT 20`).bind(id),
]);
export const log = (DB, me) => DB.prepare(`SELECT l.*, a.display_name actor, b.display_name subject FROM (SELECT * FROM moderation_log m
    WHERE NOT (action IN ('case_viewed','case_decided','case_escalated','report_false','report_cleared')
      AND EXISTS (SELECT 1 FROM moderation_cases c WHERE c.id = m.ref AND c.user_id = ?)) ORDER BY id DESC LIMIT 51) l
  LEFT JOIN user_profiles a ON a.user_id = l.actor_id LEFT JOIN user_profiles b ON b.user_id = l.subject_id ORDER BY l.id DESC`).bind(me).all();
export const role = (DB, me) => DB.prepare('SELECT role FROM staff WHERE user_id = ? AND revoked_at IS NULL').bind(me).all();
export const unseen = (DB, me) => DB.prepare('SELECT count(*) n FROM sanctions WHERE user_id = ? AND seen_at IS NULL').bind(me).all();
export const mine = (DB, me) => DB.prepare(`SELECT s.code, s.kind, s.rule, s.created_at, s.ends_at, s.outcome, s.seen_at, a.created_at asked, a.outcome answer
  FROM sanctions s LEFT JOIN appeals a ON a.sanction_id = s.id WHERE s.user_id = ? ORDER BY s.id DESC LIMIT 20`).bind(me).all();

export const cleanup = (DB, at) => DB.batch([
  DB.prepare(`UPDATE sanctions SET closed_at = ends_at, outcome = 'expired' WHERE id IN (SELECT id FROM sanctions WHERE closed_at IS NULL AND ends_at IS NOT NULL AND ends_at <= min(?, unixepoch()) LIMIT 20)`).bind(at),
  DB.prepare(`UPDATE reports SET text = NULL, name_seen = NULL, bio_seen = NULL WHERE (case_id, reporter_id) IN (SELECT r.case_id, r.reporter_id
    FROM reports r CROSS JOIN moderation_cases c ON c.id = r.case_id WHERE (r.text IS NOT NULL OR r.name_seen IS NOT NULL OR r.bio_seen IS NOT NULL)
    AND r.created_at < ?1 AND (c.decided_at < ?1 OR (c.decided_at IS NULL AND r.created_at < ?2)) AND NOT EXISTS (SELECT 1 FROM sanctions s JOIN appeals a ON a.sanction_id = s.id
      WHERE s.case_id = c.id AND a.decided_at IS NULL) LIMIT 50)`).bind(at - 90 * DAY, at - YEAR),
  DB.prepare(`UPDATE moderation_cases SET note = NULL WHERE id IN (SELECT id FROM moderation_cases WHERE note IS NOT NULL AND decided_at < ? LIMIT 20)`).bind(at - 90 * DAY),
  DB.prepare(`DELETE FROM staff_ties WHERE (staff_id, user_id) IN (SELECT staff_id, user_id FROM staff_ties WHERE ended_at < ? LIMIT 20)`).bind(at - 90 * DAY),
  DB.prepare(`UPDATE appeals SET text = NULL WHERE sanction_id IN (SELECT sanction_id FROM appeals WHERE text IS NOT NULL AND decided_at < ? LIMIT 20)`).bind(at - 90 * DAY),
  DB.prepare(`DELETE FROM sanctions WHERE id IN (SELECT id FROM sanctions WHERE closed_at IS NOT NULL AND closed_at < ? LIMIT 20)`).bind(at - 366 * DAY),
  DB.prepare(`DELETE FROM moderation_cases WHERE id IN (SELECT id FROM moderation_cases c WHERE decided_at IS NOT NULL AND decided_at < ?
    AND NOT EXISTS (SELECT 1 FROM sanctions WHERE case_id = c.id) LIMIT 20)`).bind(at - 366 * DAY),
  DB.prepare(`DELETE FROM moderation_log WHERE id IN (SELECT id FROM moderation_log WHERE at < ? LIMIT 50)`).bind(at - 731 * DAY),
  DB.prepare(`DELETE FROM suspended_visits WHERE id_hash IN (SELECT id_hash FROM suspended_visits WHERE expires_at < ? LIMIT 50)`).bind(at),
]);
