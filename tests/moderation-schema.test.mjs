// Migration 0011 (roles, reports, cases, sanctions, appeals, log) on the real SQL in node:sqlite.
// MODERATION_SQL points at another copy of the migration, for tests/moderation-mutations.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeD1, migrations } from './d1-sqlite.mjs';
import { cleanupModeration } from '../worker/src/auth/guard.js';

const mutated = process.env.MODERATION_SQL;
const up = readFileSync(mutated ?? new URL('../worker/migrations/0011_moderation.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const down = readFileSync(new URL('../worker/rollback/0011_down.sql', import.meta.url), 'utf8');
const base = migrations().filter((m) => m.name < '0011');
const DAY = 86400, YEAR = 365 * DAY;
const now = () => Math.floor(Date.now() / 1000);
const rows = (raw, sql, ...a) => raw.prepare(sql).all(...a).map((r) => ({ ...r }));
const one = (raw, sql, ...a) => rows(raw, sql, ...a)[0];
const run = (raw, sql, ...a) => raw.prepare(sql).run(...a);
const schemaOf = (raw) => rows(raw, "SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name");
const refused = (code, work) => assert.throws(work, (e) => { assert.match(e.message, code); return true; });

function before() {
  const db = makeD1();
  for (const m of base) db.raw.exec(m.sql);
  return db;
}
function migrated() {
  const db = before();
  db.raw.exec(up);
  return db;
}
function addUser(raw, id, identities = 1) {
  run(raw, "INSERT INTO users(id,public_id,status,created_at,updated_at) VALUES (?1,?1,'active',1,1)", id);
  for (let i = 0; i < identities; i++) {
    run(raw, "INSERT INTO auth_identities(id,user_id,provider,namespace,subject,verified_at,created_at) VALUES (?1,?2,'google','https://accounts.google.com',?1,1,1)",
      i ? `g${i}-${id}` : `g-${id}`, id);
  }
}
const admin = (raw, u) => run(raw, "INSERT INTO staff(user_id,role,identity_id,granted_at) VALUES (?1,'admin','g-'||?1,?2)", u, now());
const moderator = (raw, u, by = 'boss') => run(raw, "INSERT INTO staff(user_id,role,identity_id,granted_by,granted_at) VALUES (?1,'moderator','g-'||?1,?2,?3)", u, by, now());
const revoke = (raw, u, by = null) => run(raw, 'UPDATE staff SET revoked_at = ?, revoked_by = ? WHERE user_id = ? AND revoked_at IS NULL', now(), by, u);

// Takes the named triggers away while old rows are written, then puts back those that were there.
function unguarded(raw, names, work) {
  const found = names.map((name) => one(raw, "SELECT name, sql FROM sqlite_schema WHERE type = 'trigger' AND name = ?", name)).filter(Boolean);
  for (const t of found) raw.exec(`DROP TRIGGER ${t.name}`);
  work();
  for (const t of found) raw.exec(t.sql);
}

// --- a small world for the single rules: administrators, moderators, a person `x` and reporters
function world() {
  const { raw } = migrated();
  for (const u of ['boss', 'boss2', 'mod', 'mod2', 'x', 'y', 'r1', 'r2', 'r3']) addUser(raw, u);
  admin(raw, 'boss');
  moderator(raw, 'mod');
  moderator(raw, 'mod2');
  return raw;
}
// Runs `work` and throws everything away again.
function sandbox(raw, work) {
  raw.exec('SAVEPOINT s');
  try {
    return work();
  } finally {
    raw.exec('ROLLBACK TO s; RELEASE s');
  }
}
const caseOf = (raw, u) => one(raw, 'SELECT * FROM moderation_cases WHERE user_id = ? ORDER BY id DESC LIMIT 1', u);
function open(raw, u, reporters = ['r1'], rule = 4) {
  run(raw, 'INSERT INTO moderation_cases(user_id,opened_at) VALUES (?,?)', u, now());
  const { id } = caseOf(raw, u);
  reporters.forEach((r, k) => run(raw, "INSERT INTO reports(case_id,reporter_id,n,rule,relation,created_at) VALUES (?,?,?,?,'none',?)", id, r, k + 1, rule, now()));
  return id;
}
function decide(raw, u, by, outcome = 'actioned', at = now()) {
  run(raw, 'UPDATE moderation_cases SET decided_at=?,decided_by=?,outcome=?,version=version+1 WHERE user_id=? AND decided_at IS NULL', at, by, outcome, u);
  return { ...caseOf(raw, u), at };
}
function escalate(raw, u, by) {
  const at = now();
  run(raw, "UPDATE moderation_cases SET level='admin',escalated_at=?,escalated_by=?,version=version+1 WHERE user_id=? AND decided_at IS NULL", at, by, u);
  return { ...caseOf(raw, u), at };
}
let offences = 0;
const fresh = () => `free${String(++offences).padStart(6, '0')}`;
// The step the rules want, so that a row is refused only for what a test is about.
const stepOf = (raw, u, rule, offence, at) => 1 + one(raw, `SELECT count(DISTINCT offence) n FROM sanctions WHERE user_id=? AND rule=? AND offence<>?
  AND created_at > ? AND coalesce(outcome NOT IN ('lifted','replaced'),1) AND NOT (rule=3 AND kind='warning')`, u, rule, offence, at - YEAR).n;
// One row. `seconds` is the term; null: without one, or taken away once where `once` says so.
function punish(raw, { u = 'x', by = 'boss', kind = 'warning', rule = 4, seconds = null, once = kind === 'warning', c, offence, step, role, at = c?.at ?? now() } = {}) {
  offence ??= c?.code ?? fresh();
  step ??= stepOf(raw, u, rule, offence, at);
  role ??= one(raw, 'SELECT role FROM staff WHERE user_id = ? AND revoked_at IS NULL', by)?.role ?? 'moderator';
  return Number(run(raw, `INSERT INTO sanctions(user_id,kind,rule,offence,step,by_role,case_id,created_by,created_at,ends_at,closed_at,outcome)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, u, kind, rule, offence, step, role, c?.id ?? null, by, at, seconds === null ? null : at + seconds,
    once ? at : null, once ? 'done' : null).lastInsertRowid);
}
const close = (raw, id, by, outcome) => run(raw, 'UPDATE sanctions SET closed_at=?,closed_by=?,outcome=? WHERE id=?', now(), by, outcome, id);
const appeal = (raw, id) => run(raw, "INSERT INTO appeals(sanction_id,text,created_at) VALUES (?,'why',?)", id, now());
const answer = (raw, id, by, outcome) => run(raw, 'UPDATE appeals SET decided_at=?,decided_by=?,outcome=? WHERE sanction_id=?', now(), by, outcome, id);

// --- up / down / up -----------------------------------------------------------------------------
// Skipped on a mutated copy: the schema comparison would notice every dropped object by itself.
test('0011 goes up, down and up again with rows in every new table', { skip: !!mutated }, () => {
  const { raw } = before();
  for (const u of ['a', 'm', 'b']) addUser(raw, u);
  run(raw, "INSERT INTO sessions(family,id_hash,user_id,issued_at,last_seen_at,expires_at) VALUES ('f',?,'a',1,1,9)", '0'.repeat(64));
  const old = schemaOf(raw), session = rows(raw, 'SELECT * FROM sessions');
  raw.exec(up);
  const first = schemaOf(raw);
  admin(raw, 'a');
  moderator(raw, 'm', 'a');
  open(raw, 'b', ['a']);
  appeal(raw, punish(raw, { u: 'b', by: 'm', kind: 'social', seconds: DAY, c: decide(raw, 'b', 'm') }));
  run(raw, "INSERT INTO staff_ties VALUES ('a','b',1)");
  run(raw, "INSERT INTO suspended_visits VALUES (?,'b',9)", '1'.repeat(64));
  for (const t of ['staff', 'moderation_cases', 'reports', 'staff_ties', 'sanctions', 'appeals', 'suspended_visits', 'moderation_log']) {
    assert.ok(one(raw, `SELECT count(*) n FROM ${t}`).n > 0, t);
  }
  raw.exec(down);
  assert.deepEqual(schemaOf(raw), old);
  assert.deepEqual(rows(raw, 'SELECT * FROM sessions'), session);
  raw.exec(up);
  assert.deepEqual(schemaOf(raw), first);
  assert.deepEqual(rows(raw, 'PRAGMA foreign_key_check'), []);
  assert.equal(one(raw, 'PRAGMA quick_check').quick_check, 'ok');
});

// --- the scale of the rules ---------------------------------------------------------------------
// Written by hand from project-docs/MODERATION_RULES.md. What a moderator may give, by rule and step:
// warning, name once, name 30 d, bio once, bio 30 d, social 7 d, social 30 d, suspension 7 d with the
// decision, suspension 7 d while passing the case on. y = allowed.
// Where the table asks for more than 7 days of suspension, only the last column may suspend.
const KINDS = ['warning', 'name once', 'name 30d', 'bio once', 'bio 30d', 'social 7d', 'social 30d', 'suspension by decision', 'suspension by escalation'];
const SCALE = {
  // rule.step:  W N1 N30 B1 B30 S7 S30 Sd Se
  '1.1': 'y y . y . . . . .', // take away and warn
  '1.2': 'y y y y y . . . .', // lock for 30 days
  '1.3': 'y y y y y . . y y', // suspension for 7 days
  '1.4': 'y y y y y . . y y',
  '2.1': 'y y . y . . . . .', // take away and warn
  '2.2': 'y y y y y . . . y', // suspension for 30 days
  '2.3': 'y y y y y . . . y', // forever
  '2.4': 'y y y y y . . . y',
  '3.1': 'y . . . . y . . .', // no requests for 7 days
  '3.2': 'y . . . . y y . .', // no requests for 30 days
  '3.3': 'y . . . . y y . y', // suspension for 30 days
  '3.4': 'y . . . . y y . y',
  ...Object.fromEntries([4, 5, 6, 7].flatMap((rule) => [1, 2, 3, 4].map((step) => [`${rule}.${step}`, 'y y y y y y y . y']))), // 30 days or forever
};
// The longest term a moderator may write, per kind.
const longest = (rule, step, kind) => kind.startsWith('suspension') ? 7 * DAY : kind.startsWith('social') && rule === 3 && step === 1 ? 7 * DAY : 30 * DAY;
const SHAPES = {
  'warning': { kind: 'warning' },
  'name once': { kind: 'name', once: true },
  'name 30d': { kind: 'name', seconds: 30 * DAY },
  'bio once': { kind: 'bio', once: true },
  'bio 30d': { kind: 'bio', seconds: 30 * DAY },
  'social 7d': { kind: 'social', seconds: 7 * DAY },
  'social 30d': { kind: 'social', seconds: 30 * DAY },
  'suspension by decision': { kind: 'suspension', seconds: 7 * DAY },
  'suspension by escalation': { kind: 'suspension', seconds: 7 * DAY },
};
// Offences of this rule that already stand, so that the next one is the `step`-th.
function history(raw, rule, step) {
  for (let k = 1; k < step; k++) {
    if (rule === 3) punish(raw, { kind: 'social', rule, seconds: 5, at: now() - 10 });
    else punish(raw, { rule });
  }
}
// The moderator's write at (rule, step); 'y' or '.', and any refusal but the scale is a failure.
function attempt(raw, rule, step, name, shape) {
  return sandbox(raw, () => {
    history(raw, rule, step);
    open(raw, 'x', ['r1', 'r2', 'r3'], rule);
    const c = name === 'suspension by escalation' ? escalate(raw, 'x', 'mod') : decide(raw, 'x', 'mod');
    try {
      punish(raw, { by: 'mod', rule, step, c, ...shape });
      return 'y';
    } catch (e) {
      assert.match(e.message, /sanction_scale/, `rule ${rule} step ${step} ${name}`);
      return '.';
    }
  });
}

test('a moderator passing a case on may only suspend', () => {
  const raw = world();
  open(raw, 'x');
  const c = escalate(raw, 'x', 'mod');
  for (const shape of [{ kind: 'warning' }, { kind: 'name', once: true }, { kind: 'social', seconds: DAY }]) {
    refused(/staff_forbidden/, () => punish(raw, { by: 'mod', c, ...shape }));
  }
});

test('an administrator is not bound by the table', () => {
  const raw = world();
  for (const rule of [1, 2, 3, 4, 5, 6, 7]) {
    for (const shape of [{ kind: 'suspension' }, { kind: 'suspension', seconds: 10 * YEAR }, { kind: 'social' }, { kind: 'name' }, { kind: 'bio', seconds: YEAR }]) {
      sandbox(raw, () => punish(raw, { rule, ...shape }));
    }
  }
});

test('the rule of a report is 0 to 7, of a sanction 1 to 7, and the offence has ten characters', () => {
  const raw = world();
  for (const rule of [0, 7]) sandbox(raw, () => open(raw, 'x', ['r1'], rule));
  for (const rule of [-1, 8]) sandbox(raw, () => refused(/CHECK/, () => open(raw, 'x', ['r1'], rule)));
  for (const rule of [0, 8]) refused(/CHECK/, () => punish(raw, { rule }));
  for (const offence of ['short', 'longer-than-ten']) refused(/CHECK/, () => punish(raw, { offence }));
});

test('a sanction has a code of its own, which stays and is not taken twice', () => {
  const raw = world();
  punish(raw);
  punish(raw);
  const codes = rows(raw, 'SELECT code FROM sanctions ORDER BY id').map((r) => r.code);
  assert.match(codes[0], /^[0-9a-f]{10}$/);
  assert.notEqual(codes[0], codes[1]);
  refused(/sanction_fixed/, () => run(raw, "UPDATE sanctions SET code = '0123456789'"));
  // Closed stays closed, also for OR IGNORE, which would skip the row of the log that fails.
  const done = punish(raw, { u: 'r1', kind: 'name', once: true });
  for (const verb of ['UPDATE', 'UPDATE OR IGNORE']) {
    refused(/sanction_fixed/, () => run(raw, `${verb} sanctions SET closed_at = NULL, outcome = NULL WHERE id = ?`, done));
  }
  const copy = (verb, code) => run(raw, `${verb} INTO sanctions(code,user_id,kind,rule,offence,step,by_role,created_by,created_at,closed_at,outcome)
    VALUES (?,'y','warning',4,'copy-00000',1,'admin','boss',?2,?2,'done')`, code, now());
  for (const verb of ['INSERT', 'INSERT OR REPLACE']) refused(/sanction_exists/, () => copy(verb, codes[0]));
  refused(/CHECK/, () => copy('INSERT', 'short'));
  assert.deepEqual(rows(raw, "SELECT code FROM sanctions WHERE user_id = 'x' ORDER BY id").map((r) => r.code), codes);
});

test('the step counts offences of the rule within a year', () => {
  const raw = world();
  const next = (want, rule = 4) => sandbox(raw, () => {
    for (const step of [want - 1, want + 1]) if (step >= 1) refused(/sanction_step/, () => punish(raw, { rule, step }));
    punish(raw, { rule, step: want });
  });
  next(1);
  sandbox(raw, () => { // two rows of one decision
    const offence = fresh();
    punish(raw, { kind: 'name', once: true, offence, step: 1 });
    punish(raw, { offence, step: 1 });
    next(2);
    punish(raw, {});
    next(3);
    next(1, 5); // another rule
  });
  for (const outcome of ['lifted', 'replaced']) {
    sandbox(raw, () => {
      close(raw, punish(raw, { kind: 'social', seconds: DAY }), 'boss', outcome);
      next(1);
    });
  }
  sandbox(raw, () => { // a replacement keeps the offence and counts once
    const offence = fresh();
    close(raw, punish(raw, { kind: 'social', seconds: DAY, offence }), 'boss', 'replaced');
    punish(raw, { kind: 'social', seconds: 2 * DAY, offence, step: 1 });
    next(2);
  });
  for (const [age, want] of [[364, 2], [366, 1]]) {
    sandbox(raw, () => {
      unguarded(raw, ['sanction_insert'], () => punish(raw, { at: now() - age * DAY }));
      next(want);
    });
  }
  sandbox(raw, () => { // a mere warning for requests stands before the first time
    punish(raw, { rule: 3 });
    next(1, 3);
    punish(raw, { rule: 3, kind: 'social', seconds: DAY });
    next(2, 3);
  });
});

test('requests are restricted only after three people or an earlier time', () => {
  const raw = world();
  const restrict = (reporters, rule = 3) => {
    open(raw, 'x', reporters, rule);
    return punish(raw, { by: 'mod', rule: 3, kind: 'social', seconds: DAY, c: decide(raw, 'x', 'mod') });
  };
  const no = (reporters, rule) => sandbox(raw, () => refused(/sanction_scale/, () => restrict(reporters, rule)));
  const yes = (reporters, rule) => sandbox(raw, () => restrict(reporters, rule));
  no(['r1', 'r2']);
  yes(['r1', 'r2', 'r3']);
  no(['r1', 'r2', 'r3'], 4); // complaints about something else
  // An earlier case, dismissed by the administrator, made `age` days ago.
  const earlier = (reporters, { marked = false, age = 0 } = {}) => {
    unguarded(raw, age ? ['report_insert', 'report_update'] : [], () => {
      open(raw, 'x', reporters, 3);
      if (age) run(raw, 'UPDATE reports SET created_at = ?', now() - age * DAY);
    });
    const c = decide(raw, 'x', 'boss', 'dismissed');
    if (marked) run(raw, "UPDATE reports SET false_at=?,false_by='boss' WHERE case_id=? AND reporter_id='r3'", c.at, c.id);
  };
  sandbox(raw, () => { // the same person in two cases is one
    earlier(['r1']);
    no(['r1', 'r2']);
    yes(['r2', 'r3']);
  });
  sandbox(raw, () => {
    earlier(['r3']);
    yes(['r1', 'r2']);
  });
  sandbox(raw, () => {
    earlier(['r3'], { marked: true });
    no(['r1', 'r2']);
  });
  for (const [age, counts] of [[29, true], [31, false]]) {
    sandbox(raw, () => {
      earlier(['r3'], { age });
      (counts ? yes : no)(['r1', 'r2']);
    });
  }
  sandbox(raw, () => { // once more after a warning; still the first time
    punish(raw, { rule: 3, at: now() - 10 });
    yes(['r1']);
    open(raw, 'x', ['r1'], 3);
    refused(/sanction_step/, () => punish(raw, { by: 'mod', rule: 3, kind: 'social', seconds: DAY, step: 2, c: decide(raw, 'x', 'mod') }));
  });
  sandbox(raw, () => { // no report since the warning
    punish(raw, { rule: 3, at: now() + 5 });
    no(['r1']);
  });
  // The report since the warning is of another case; the case at hand is about something else.
  for (const [rule, marked, again] of [[3, false, true], [3, true, false], [4, false, false]]) {
    sandbox(raw, () => {
      punish(raw, { rule: 3, at: now() - 10 });
      open(raw, 'x', ['r2'], rule);
      const c = decide(raw, 'x', 'boss', 'dismissed');
      if (marked) run(raw, "UPDATE reports SET false_at=?,false_by='boss' WHERE case_id=?", c.at, c.id);
      (again ? yes : no)(['r1'], 4);
    });
  }
  sandbox(raw, () => { // a warning of this very decision is not an earlier one
    open(raw, 'x', ['r1'], 3);
    const c = decide(raw, 'x', 'mod', 'actioned', now() - 10);
    punish(raw, { by: 'mod', rule: 3, c });
    open(raw, 'x', ['r2'], 3);
    refused(/sanction_scale/, () => punish(raw, { by: 'mod', rule: 3, kind: 'social', seconds: DAY, c }));
  });
  sandbox(raw, () => {
    close(raw, punish(raw, { rule: 3, at: now() - 10 }), 'boss', 'lifted');
    no(['r1']);
  });
  sandbox(raw, () => {
    unguarded(raw, ['sanction_insert'], () => punish(raw, { rule: 3, at: now() - 366 * DAY }));
    no(['r1']);
  });
  sandbox(raw, () => {
    punish(raw, { rule: 4, at: now() - 10 });
    no(['r1']);
  });
});

test('the role of the author is true and stays', () => {
  const raw = world();
  open(raw, 'x');
  const c = decide(raw, 'x', 'mod');
  refused(/staff_forbidden/, () => punish(raw, { by: 'mod', c, kind: 'suspension', role: 'admin' }));
  refused(/staff_forbidden/, () => punish(raw, { by: 'boss', c, role: 'moderator' }));
  refused(/staff_forbidden/, () => punish(raw, { by: 'y', c }));
  punish(raw, { by: 'mod', c });
  for (const change of ["by_role='admin'", "offence='0123456789'", 'step=2', 'rule=5', 'case_id=NULL']) {
    refused(/sanction_fixed/, () => run(raw, `UPDATE sanctions SET ${change}`));
  }
});

test('a case and the offence belong to the person', () => {
  const raw = world();
  open(raw, 'x');
  const c = decide(raw, 'x', 'mod');
  for (const by of ['mod', 'boss']) {
    refused(/staff_forbidden/, () => punish(raw, { u: 'y', by, c }));
    refused(/staff_forbidden/, () => punish(raw, { by, c, offence: '0123456789' }));
  }
  refused(/staff_forbidden/, () => punish(raw, { offence: c.code }));
  refused(/staff_forbidden/, () => punish(raw, { by: 'mod', offence: '0123456789', at: c.at })); // without a case
});

test('only what a moderator decided takes an appeal', () => {
  const raw = world();
  const social = (by, c) => punish(raw, { by, kind: 'social', seconds: DAY, c });
  const byModerator = () => {
    open(raw, 'x');
    const c = decide(raw, 'x', 'mod');
    return { c, id: social('mod', c) };
  };
  sandbox(raw, () => {
    const id = social('boss');
    refused(/appeal_closed/, () => appeal(raw, id));
  });
  sandbox(raw, () => { // the administrator has lost the role since
    const id = social('boss');
    admin(raw, 'boss2');
    revoke(raw, 'boss');
    refused(/appeal_closed/, () => appeal(raw, id));
  });
  sandbox(raw, () => { // put in the place of a moderator's decision
    const { c, id } = byModerator();
    close(raw, id, 'boss', 'replaced');
    const final = social('boss', c);
    for (const sanction of [id, final]) refused(/appeal_closed/, () => appeal(raw, sanction));
  });
  sandbox(raw, () => {
    const { id } = byModerator();
    revoke(raw, 'mod', 'boss');
    appeal(raw, id);
  });
  sandbox(raw, () => {
    const { id } = byModerator();
    revoke(raw, 'mod', 'boss');
    admin(raw, 'mod');
    appeal(raw, id);
  });
  sandbox(raw, () => { // once, before and after the answer
    const { id } = byModerator();
    appeal(raw, id);
    refused(/appeal_closed/, () => appeal(raw, id));
    for (const outcome of ['kept', 'lifted']) refused(/staff_forbidden/, () => answer(raw, id, 'mod2', outcome));
    answer(raw, id, 'boss', 'kept');
    refused(/appeal_closed/, () => appeal(raw, id));
    refused(/appeal_fixed/, () => answer(raw, id, 'boss', 'lifted'));
  });
});

test('an appeal is taken while the sanction holds, or within 30 days of its start', () => {
  const raw = world();
  const give = () => {
    open(raw, 'x');
    return punish(raw, { by: 'mod', kind: 'social', seconds: 60 * DAY / 2, c: decide(raw, 'x', 'mod') });
  };
  sandbox(raw, () => { // over, not yet and already closed as expired
    const id = give();
    unguarded(raw, ['sanction_update'], () => run(raw, "UPDATE sanctions SET closed_at = created_at, outcome = 'expired' WHERE id = ?", id));
    appeal(raw, id);
  });
  for (const [age, holds, taken] of [[29, false, true], [31, false, false], [31, true, true]]) {
    sandbox(raw, () => {
      const id = give();
      unguarded(raw, ['sanction_update'], () => run(raw, `UPDATE sanctions SET created_at = ?1, ends_at = ?2,
        closed_at = iif(?3, NULL, ?1), outcome = iif(?3, NULL, 'expired') WHERE id = ?4`, now() - age * DAY, now() + (holds ? DAY : -DAY), holds ? 1 : 0, id));
      if (taken) appeal(raw, id);
      else refused(/appeal_closed/, () => appeal(raw, id));
    });
  }
});

test('lifting on appeal also reaches a sanction that has ended', () => {
  const raw = world();
  const lifted = (id) => {
    answer(raw, id, 'boss', 'lifted');
    assert.deepEqual(one(raw, 'SELECT outcome, closed_by FROM sanctions WHERE id = ?', id), { outcome: 'lifted', closed_by: 'boss' });
    assert.equal(stepOf(raw, 'x', 4, fresh(), now()), 1, 'it does not count any more');
  };
  sandbox(raw, () => { // a name taken once
    open(raw, 'x');
    const id = punish(raw, { by: 'mod', kind: 'name', once: true, c: decide(raw, 'x', 'mod') });
    appeal(raw, id);
    lifted(id);
  });
  sandbox(raw, () => { // the term ends while the appeal waits
    open(raw, 'x');
    const id = punish(raw, { by: 'mod', kind: 'social', seconds: 10, c: decide(raw, 'x', 'mod', 'actioned', now() - 50) });
    appeal(raw, id);
    run(raw, "UPDATE sanctions SET closed_at = ends_at, outcome = 'expired' WHERE id = ?", id);
    lifted(id);
  });
});

test('an administrator does not answer an appeal of their own', () => {
  const raw = world();
  open(raw, 'x');
  const id = punish(raw, { by: 'mod', kind: 'name', once: true, c: decide(raw, 'x', 'mod') });
  appeal(raw, id);
  admin(raw, 'x');
  refused(/staff_forbidden/, () => answer(raw, id, 'x', 'kept'));
  answer(raw, id, 'boss', 'kept');
});

test('what was lifted on appeal is not simply put back by the same moderator', () => {
  const raw = world();
  const give = (by, kind = 'social') => {
    open(raw, 'x');
    return punish(raw, { by, kind, seconds: DAY, c: decide(raw, 'x', by) });
  };
  const id = give('mod');
  appeal(raw, id);
  answer(raw, id, 'boss', 'lifted');
  assert.deepEqual(one(raw, 'SELECT outcome, closed_by FROM sanctions WHERE id = ?', id), { outcome: 'lifted', closed_by: 'boss' });
  sandbox(raw, () => refused(/appeal_lifted/, () => give('mod')));
  sandbox(raw, () => give('mod', 'bio'));
  sandbox(raw, () => give('mod2'));
  sandbox(raw, () => punish(raw, { kind: 'social', seconds: DAY }));
  sandbox(raw, () => { // an administrator now
    revoke(raw, 'mod', 'boss');
    admin(raw, 'mod');
    punish(raw, { by: 'mod', kind: 'social', seconds: DAY });
  });
});

// --- the command of the plan --------------------------------------------------------------------
test('the command of the plan makes the first administrator', () => {
  const plan = readFileSync(new URL('../project-docs/PHASE11_PLAN.md', import.meta.url), 'utf8');
  const command = plan.match(/`(INSERT INTO staff[^`]*)`/)[1].replace('<ваш id>', 'pub');
  for (const [identities, made] of [[0, []], [1, [{ user_id: 'pub', role: 'admin', identity_id: 'g-pub' }]], [2, null]]) {
    const { raw } = migrated();
    addUser(raw, 'pub', identities);
    if (made === null) refused(/staff_identity/, () => raw.exec(command));
    else {
      raw.exec(command);
      assert.deepEqual(rows(raw, 'SELECT user_id, role, identity_id FROM staff'), made);
    }
  }
});

// --- terms and retention: rows are made old with the insert triggers lifted ----------------------
test('terms end and old texts, cases, ties and log rows go', async () => {
  const DB = migrated(), { raw } = DB, T = now();
  for (const p of ['boss', 'a', 'b', 'c', 'x', 'r', 'r2']) addUser(raw, p);
  admin(raw, 'boss');
  const lifted = ['log_insert', 'sanction_insert', 'case_insert', 'case_update', 'case_act', 'case_logged', 'report_insert', 'report_added', 'appeal_insert'];
  const oldCase = (id, u, days, stillOpen) => raw.exec(`INSERT INTO moderation_cases(id,user_id,opened_at${stillOpen ? '' : ',decided_at,decided_by,outcome,note'})
    VALUES(${id},'${u}',${T - days * DAY}${stillOpen ? '' : `,${T - days * DAY},'boss','actioned','quote'`});
    INSERT INTO reports(case_id,reporter_id,n,rule,relation,text,created_at) VALUES(${id},'r',1,0,'none','text',${T - days * DAY})`);
  const sanction = (id, u, kind, c, made, ends, closed) => raw.exec(`INSERT INTO sanctions(id,user_id,kind,rule,offence,step,by_role,case_id,created_by,created_at,ends_at,closed_at,outcome)
    VALUES(${id},'${u}','${kind}',4,'offence-0${id}',1,'admin',${c},'boss',${T - made * DAY},${ends === null ? 'NULL' : T - ends * DAY},
    ${closed === null ? 'NULL' : T - closed * DAY},${closed === null ? 'NULL' : "'expired'"})`);
  unguarded(raw, lifted, () => {
    oldCase(1, 'a', 95);
    oldCase(2, 'b', 85);
    oldCase(3, 'c', 95, true);
    oldCase(4, 'x', 400);
    oldCase(5, 'b', 95);
    oldCase(6, 'r2', 370, true);
    raw.exec("UPDATE moderation_cases SET note='old open' WHERE id=6");
    sanction(1, 'a', 'suspension', 1, 95, 1, null);
    sanction(2, 'x', 'social', 4, 400, 380, 380);
    sanction(3, 'b', 'name', 5, 95, null, null);
    sanction(4, 'c', 'social', null, 95, -5, null);
    raw.exec(`INSERT INTO appeals(sanction_id,text,created_at) VALUES(3,'wait',${T - 90 * DAY});
      INSERT INTO moderation_log(at,action) VALUES(${T - 800 * DAY},'old'),(${T - 700 * DAY},'newer')`);
  });
  raw.exec(`INSERT INTO staff_ties VALUES('boss','a',${T - 91 * DAY}),('boss','b',${T - 89 * DAY})`);
  raw.exec("UPDATE users SET status='suspended' WHERE id IN ('a','c')"); // c not by a sanction of this kind
  await cleanupModeration({ DB });
  await cleanupModeration({ DB });
  const column = (sql, name) => rows(raw, sql).map((r) => r[name]);
  assert.deepEqual(column("SELECT status FROM users WHERE id IN ('a','c') ORDER BY id", 'status'), ['active', 'suspended']);
  assert.deepEqual(rows(raw, 'SELECT id, outcome FROM sanctions ORDER BY id'), [{ id: 1, outcome: 'expired' }, { id: 3, outcome: null }, { id: 4, outcome: null }]);
  assert.deepEqual(rows(raw, 'SELECT case_id, text FROM reports ORDER BY case_id').map((r) => [r.case_id, r.text]), [[1, null], [2, 'text'], [3, 'text'], [5, 'text'], [6, null]]);
  assert.deepEqual(rows(raw, 'SELECT id, note FROM moderation_cases ORDER BY id').map((r) => [r.id, r.note]), [[1, null], [2, 'quote'], [3, null], [5, 'quote'], [6, null]], 'an appeal about case 5 waits');
  assert.deepEqual(column('SELECT version FROM moderation_cases WHERE id IN (1, 6) ORDER BY id', 'version'), [1, 2], 'only the open one is another case');
  assert.deepEqual(column('SELECT user_id FROM staff_ties', 'user_id'), ['b']);
  assert.deepEqual(column("SELECT action FROM moderation_log WHERE action IN ('old','newer')", 'action'), ['newer']);
  refused(/log_fixed/, () => raw.exec("DELETE FROM moderation_log WHERE action='newer'"));
  raw.exec(`UPDATE appeals SET decided_at=${T},decided_by='boss',outcome='kept'`);
  await cleanupModeration({ DB });
  assert.equal(one(raw, 'SELECT text FROM reports WHERE case_id=5').text, null);
  assert.equal(one(raw, 'SELECT note FROM moderation_cases WHERE id=5').note, null);
  assert.match(rows(raw, 'EXPLAIN QUERY PLAN SELECT id FROM sanctions WHERE closed_at IS NULL AND ends_at IS NOT NULL AND ends_at <= 1').map((r) => r.detail).join(),
    /^SEARCH sanctions USING .*sanction_due/);
});

// --- the rules as one story, through batches as the Worker would send them -----------------------
async function story(DB) {
  const T = now();
  const batch = (...list) => DB.batch(list.map(([sql, ...a]) => DB.prepare(sql).bind(...a)));
  const no = (re, ...list) => assert.rejects(batch(...list), (e) => { assert.match(String(e.message), re, list[0][0]); return true; });
  const get = (sql, ...a) => DB.prepare(sql).bind(...a).first();
  const google = (u, id = 'g-' + u) => ["INSERT INTO auth_identities(id,user_id,provider,namespace,subject,verified_at,created_at) VALUES(?1,?2,'google','https://accounts.google.com',?1,1,1)", id, u];
  const person = (u) => ["INSERT INTO users(id,public_id,status,created_at,updated_at) VALUES(?1,?1,'active',1,1)", u];
  for (const p of ['boss', 'boss2', 'mod', 'mod2', 'bad', 'bad2', 'bad3', 'ann', 'bob', 'cat', 'dee']) {
    await batch(person(p), ['UPDATE user_profiles SET display_name=?1, bio=?2 WHERE user_id=?1', p, 'bio'], google(p));
  }
  const boss = (u) => ["INSERT INTO staff(user_id,role,identity_id,granted_at) VALUES(?1,'admin','g-'||?1,?2)", u, T];
  const mod = (u, by = 'boss') => ["INSERT INTO staff(user_id,role,identity_id,granted_by,granted_at) VALUES(?1,'moderator','g-'||?1,?2,?3)", u, by, T];

  // --- roles
  await no(/staff_forbidden/, mod('mod', 'mod'));
  await batch(boss('boss'));
  await no(/CHECK/, ["INSERT INTO staff(user_id,role,identity_id,granted_by,granted_at) VALUES('bad','admin','g-bad','boss',?)", T]);
  await no(/last_admin/, ["UPDATE staff SET revoked_at=? WHERE user_id='boss'", T]);
  for (const st of ['suspended', 'deleting', 'pending']) await no(/staff_active/, ["UPDATE users SET status=? WHERE id='boss'", st]);
  await no(/FOREIGN KEY|staff_fixed|constraint/, ["DELETE FROM user_profiles WHERE user_id='boss'"], ["DELETE FROM user_privacy WHERE user_id='boss'"], ["DELETE FROM users WHERE id='boss'"]);
  await no(/staff_fixed/, ['DELETE FROM staff']);
  await no(/staff_exists/, ["INSERT OR REPLACE INTO staff(user_id,role,identity_id,granted_at) VALUES('boss','admin','g-boss',?)", T]);
  await no(/staff_exists/, ["INSERT OR REPLACE INTO staff(id,user_id,role,identity_id,granted_at) VALUES(1,'bad','admin','g-bad',?)", T]);
  await batch(mod('mod'), mod('mod2'));
  // --- the Google identity of a role: another one linked later is not it, and this one stays
  await no(/staff_identity/, ["INSERT INTO staff(user_id,role,identity_id,granted_by,granted_at) VALUES('cat','moderator','g-bob','boss',?)", T]);
  await no(/staff_identity/, google('cat', 'g-second'), mod('cat'));
  await no(/staff_identity/, google('cat', 'g-second'), ["UPDATE auth_identities SET disabled_at=2 WHERE id='g-cat'"], mod('cat'));
  await batch(google('mod', 'g-thief'));
  await no(/staff_identity/, ["DELETE FROM auth_identities WHERE id='g-mod'"]);
  await no(/staff_identity/, ["UPDATE auth_identities SET subject='thief' WHERE id='g-mod'"]);
  await no(/staff_identity/, ["UPDATE auth_identities SET disabled_at=2 WHERE id='g-mod'"]);
  await no(/staff_fixed/, ["UPDATE staff SET identity_id='g-thief', revoked_at=? WHERE user_id='mod'", T]);
  await no(/staff_identity/, ["INSERT OR REPLACE INTO auth_identities(id,user_id,provider,namespace,subject,verified_at,created_at) VALUES('g-new','cat','google','https://accounts.google.com','g-mod',1,1)"]);
  await no(/staff_identity/, ["INSERT OR REPLACE INTO auth_identities(id,user_id,provider,namespace,subject,verified_at,created_at) VALUES('g-mod','mod','google','https://accounts.google.com','new',1,1)"]);
  await batch(["DELETE FROM auth_identities WHERE id='g-thief'"]);
  // a swap just before the role
  await batch(person('new'),
    ["INSERT INTO auth_identities(id,user_id,provider,namespace,subject,verified_at,created_at) VALUES('g-new','new','google','https://accounts.google.com','new',1,?)", T - 6 * DAY]);
  await no(/staff_identity/, mod('new'));
  // the proof ends with the role and does not pass to the next one
  await batch([`INSERT INTO sessions(family,id_hash,user_id,issued_at,last_seen_at,expires_at,staff_at) VALUES('s','${'2'.repeat(64)}','dee',1,1,9,5)`], mod('dee'));
  assert.equal((await get("SELECT staff_at FROM sessions WHERE user_id='dee'")).staff_at, null);
  await batch(["UPDATE sessions SET staff_at=5 WHERE user_id='dee'"], ["UPDATE staff SET revoked_at=?,revoked_by='boss' WHERE user_id='dee'", T]);
  assert.equal((await get("SELECT staff_at FROM sessions WHERE user_id='dee'")).staff_at, null);
  // the ties do not stop the deletion of a person
  await batch(person('gone'), ["INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at) VALUES('gone','mod','pending','gone',1,1)"],
    ["INSERT INTO user_blocks VALUES('mod','gone',1)"], ...['user_profiles', 'user_privacy'].map((x) => [`DELETE FROM ${x} WHERE user_id='gone'`]), ["DELETE FROM users WHERE id='gone'"]);
  assert.equal((await get('SELECT count(*) n FROM staff_ties')).n, 0);
  const BIG = '9223372036854775807';
  await no(/staff_inactive/, [`INSERT INTO staff(id,user_id,role,identity_id,granted_by,granted_at) VALUES(${BIG},'cat','moderator','g-cat','boss',?)`, T]);
  await no(/sanction_term/, [`INSERT INTO sanctions(id,user_id,kind,rule,offence,step,by_role,created_by,created_at,ends_at) VALUES(${BIG},'cat','social',6,'0000000001',1,'admin','boss',?1,?1+9)`, T]);
  await no(/case_fixed/, [`INSERT INTO moderation_cases(id,user_id,opened_at) VALUES(${BIG},'cat',?)`, T]);
  await no(/staff_forbidden/, mod('bad', 'mod'));
  await no(/staff_fixed/, ["UPDATE staff SET role='admin', granted_by=NULL WHERE user_id='mod'"]);
  await no(/staff_fixed/, ["UPDATE OR REPLACE staff SET user_id='mod2' WHERE user_id='mod'"]);
  await no(/staff_forbidden/, ["UPDATE staff SET revoked_at=?, revoked_by='mod' WHERE user_id='mod2'", T]);
  await no(/CHECK/, boss('boss2'), ["UPDATE staff SET revoked_at=?, revoked_by='boss' WHERE user_id='boss2'", T]);

  // Not deletable for 90 days, so they are made old first.
  const untie = [['UPDATE staff_ties SET ended_at=1'], ['DELETE FROM staff_ties']];

  // --- reports and cases
  const openCase = (u, level = 'moderator') => ['INSERT INTO moderation_cases(user_id,level,opened_at) VALUES(?,?,?)', u, level, T];
  const report = (u, by) => [`INSERT INTO reports SELECT id,?2,1+(SELECT coalesce(max(n),0) FROM reports WHERE case_id=c.id),4,'incoming','text','name','bio',?3,NULL,NULL
    FROM moderation_cases c WHERE user_id=?1 AND decided_at IS NULL`, u, by, T];
  await batch(openCase('bad'), report('bad', 'ann'), report('bad', 'bob'));
  assert.equal((await get("SELECT version v FROM moderation_cases WHERE user_id='bad'")).v, 3);
  await no(/case_exists/, openCase('bad'));
  await no(/case_exists/, ["INSERT OR REPLACE INTO moderation_cases(id,user_id,opened_at) VALUES(1,'cat',?)", T]);
  await no(/case_exists/, ["INSERT OR REPLACE INTO moderation_cases(code,user_id,opened_at) SELECT code,'cat',? FROM moderation_cases", T]);
  await no(/report_fixed/, report('bad', 'ann'));
  await no(/report_fixed/, report('bad', 'bad'));
  await no(/report_fixed/, ["UPDATE reports SET reporter_id='cat' WHERE reporter_id='ann'"]);
  await no(/report_fixed/, ["UPDATE reports SET text='other' WHERE reporter_id='ann'"]);
  await no(/case_level/, openCase('mod'));
  await no(/case_level/, openCase('cat', 'admin'));
  await no(/case_fixed/, ["INSERT INTO moderation_cases(user_id,opened_at) VALUES('cat',1)"]);
  await no(/case_fixed/, ["UPDATE moderation_cases SET level='admin',version=version+1"]);
  await no(/case_fixed/, ["UPDATE moderation_cases SET code='0123456789',version=version+1"]);
  await no(/report_fixed/, ['DELETE FROM reports']);
  await no(/report_fixed/, ["UPDATE reports SET false_at=? WHERE reporter_id='ann'", T]);
  await no(/report_fixed/, ["INSERT INTO reports(case_id,reporter_id,n,rule,relation,created_at) VALUES(1,'cat',9,0,'none',1)"]);
  await no(/case_fixed/, ['DELETE FROM moderation_cases']);
  const decision = (u, by, outcome = 'actioned', at = T) => ["UPDATE moderation_cases SET decided_at=?1,decided_by=?2,outcome=?3,note='n',version=version+1 WHERE user_id=?4 AND decided_at IS NULL", at, by, outcome, u];
  // A row as a route writes it: of the person's last case unless `free`, with the step and the role of the moment.
  let made = 100;
  const give = (u, by, kind, days, rule = 4, free = false) => [`INSERT INTO sanctions(user_id,kind,rule,offence,step,by_role,case_id,created_by,created_at,ends_at,closed_at,outcome)
    WITH c AS (SELECT id, code FROM moderation_cases WHERE user_id=?1 AND ?9 IS NULL ORDER BY id DESC LIMIT 1),
      k AS (SELECT coalesce(?9, (SELECT code FROM c), 'none-00000') AS offence)
    SELECT ?1,?2,?3,k.offence,
      1+(SELECT count(DISTINCT s.offence) FROM sanctions s WHERE s.user_id=?1 AND s.rule=?3 AND s.offence<>k.offence AND s.created_at>?5-${YEAR}
        AND coalesce(s.outcome NOT IN ('lifted','replaced'),1) AND NOT (s.rule=3 AND s.kind='warning')),
      coalesce((SELECT role FROM staff WHERE user_id=?4 AND revoked_at IS NULL),'moderator'),
      (SELECT id FROM c),?4,?5,?6,?7,?8 FROM k WHERE 1`,
  u, kind, rule, by, T, days ? T + days * DAY : null, days === 0 ? T : null, days === 0 ? 'done' : null, free ? `story-0${++made}` : null];
  await no(/staff_forbidden/, decision('bad', 'cat'));
  await no(/staff_forbidden/, decision('bad', 'bad'));
  // conflicts of a moderator
  await batch(["INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at) VALUES('bad','mod','pending','mod',1,1)"]);
  await no(/staff_conflict/, decision('bad', 'mod'));
  await batch(['DELETE FROM friendships']);
  await no(/staff_conflict/, decision('bad', 'mod')); // the tie has ended a moment ago
  await no(/tie_fixed/, ['DELETE FROM staff_ties']);
  await batch(...untie, ["INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at) VALUES('bad','mod','pending','bad',1,1)"],
    ["UPDATE friendships SET status='declined',declined_at=2,retry_after=3"]);
  await no(/staff_conflict/, decision('bad', 'mod'));
  await batch(['DELETE FROM friendships'], ...untie, ["INSERT INTO user_blocks VALUES('mod','bad',1)"]);
  await no(/staff_conflict/, decision('bad', 'mod'));
  await batch(['DELETE FROM user_blocks']);
  await no(/staff_conflict/, decision('bad', 'mod'));
  await batch(...untie, report('bad', 'mod'));
  await no(/staff_conflict/, decision('bad', 'mod'));
  await batch(["INSERT INTO user_blocks VALUES('ann','bad',1)"], ['DELETE FROM user_blocks']);
  assert.equal((await get('SELECT count(*) n FROM staff_ties')).n, 0); // only of people with a role
  await no(/case_fixed/, decision('bad', 'mod2', 'dismissed', 1));
  // the limits of a moderator
  await no(/sanction_scale/, decision('bad', 'mod2'), give('bad', 'mod2', 'suspension', 8));
  await no(/sanction_scale/, decision('bad', 'mod2'), give('bad', 'mod2', 'suspension', null));
  await no(/CHECK/, decision('bad', 'mod2'), give('bad', 'boss', 'reports', 5));
  await no(/sanction_scale/, decision('bad', 'mod2'), give('bad', 'mod2', 'name', 31));
  await no(/staff_forbidden/, give('bad', 'mod2', 'warning', 0)); // the case is still open
  await no(/staff_forbidden/, decision('bad', 'mod2'), give('bad2', 'mod2', 'warning', 0)); // a person without a case
  await no(/staff_forbidden/, decision('bad', 'mod2', 'dismissed'), give('bad', 'mod2', 'warning', 0));
  await no(/sanction_target/, give('mod2', 'boss', 'suspension', 1, 6, true));
  await no(/sanction_target/, give('boss', 'boss', 'warning', 0, 6, true));
  assert.equal((await get('SELECT count(*) n FROM sanctions')).n, 0);
  await batch([`INSERT INTO sessions(family,id_hash,user_id,issued_at,last_seen_at,expires_at) VALUES('f','${'1'.repeat(64)}','bad',1,1,9)`],
    ["UPDATE user_privacy SET level='public' WHERE user_id='bad' AND category='leaderboard'"], ["UPDATE user_social_settings SET search_key='bad' WHERE user_id='bad'"]);
  // two earlier times under rule 1, so that this one is the third
  await batch(give('bad', 'boss', 'warning', 0, 1, true), give('bad', 'boss', 'warning', 0, 1, true));
  await batch(decision('bad', 'mod2'), give('bad', 'mod2', 'name', 30, 1), give('bad', 'mod2', 'bio', 0, 1), give('bad', 'mod2', 'suspension', 7, 1));
  const bad = await get(`SELECT u.status, p.display_name name, p.bio, x.level, s.revoked_at IS NOT NULL closed, g.search_key FROM users u JOIN user_profiles p ON p.user_id=u.id
    JOIN user_privacy x ON x.user_id=u.id AND category='leaderboard' JOIN sessions s ON s.user_id=u.id JOIN user_social_settings g ON g.user_id=u.id WHERE u.id='bad'`);
  assert.deepEqual({ ...bad }, { status: 'suspended', name: null, bio: '', level: 'private', closed: 1, search_key: null });
  await no(/case_fixed/, ["UPDATE moderation_cases SET outcome='dismissed', version=version+1"]);
  await no(/case_fixed/, ["UPDATE moderation_cases SET note='other'"]);
  await no(/case_fixed/, ["UPDATE moderation_cases SET note=NULL, outcome='dismissed'"]);
  await batch(['UPDATE moderation_cases SET note=NULL']);

  // --- ends
  const end = (u, kind, by, outcome) => ['UPDATE sanctions SET closed_at=?1,closed_by=?2,outcome=?3 WHERE user_id=?4 AND kind=?5 AND closed_at IS NULL', T, by, outcome, u, kind];
  await no(/staff_forbidden/, end('bad', 'suspension', 'mod2', 'lifted'));
  await no(/sanction_fixed/, end('bad', 'suspension', null, 'expired'));
  await no(/CHECK/, end('bad', 'suspension', null, 'lifted'));
  await no(/sanction_fixed/, ['UPDATE sanctions SET ends_at=ends_at+1']);
  await no(/sanction_fixed/, ['DELETE FROM sanctions']);
  await no(/sanction_exists/, ["INSERT OR REPLACE INTO sanctions(id,user_id,kind,rule,offence,step,by_role,created_by,created_at,ends_at) VALUES(3,'cat','social',6,'0000000002',1,'admin','boss',?1,?1+9)", T]);
  await batch(["INSERT INTO appeals(sanction_id,text,created_at) SELECT id,?,? FROM sanctions WHERE kind='suspension'", 'why', T]);
  await no(/appeal_open/, end('bad', 'suspension', 'boss', 'replaced'));
  await no(/appeal_open/, end('bad', 'suspension', 'boss', 'lifted'));
  await no(/appeal_fixed/, ['DELETE FROM appeals']);
  await no(/appeal_closed/, ["INSERT INTO appeals(sanction_id,text,created_at) SELECT id,'x',1 FROM sanctions WHERE kind='name'"]);
  await no(/appeal_closed/, ["INSERT OR REPLACE INTO appeals(sanction_id,text,created_at) SELECT id,?,? FROM sanctions WHERE kind='suspension'", 'again', T]);
  const reply = (by, outcome) => ['UPDATE appeals SET decided_at=?,decided_by=?,outcome=? WHERE decided_at IS NULL', T, by, outcome];
  await no(/staff_forbidden/, reply('mod', 'lifted'));
  await batch(reply('boss', 'lifted'));
  assert.equal((await get("SELECT status FROM users WHERE id='bad'")).status, 'active');
  await batch(give('bad', 'boss', 'social', 1, 6, true), end('bad', 'social', 'boss', 'lifted'));
  await no(/appeal_fixed/, ["UPDATE appeals SET outcome='kept'"]);
  // --- locks: the name stays locked, IGNORE drops the whole row and later statements go on
  const [named, keyed, other] = await batch(["UPDATE user_profiles SET display_name='New', avatar_kind='builtin', avatar_id=2 WHERE user_id='bad'"],
    ["UPDATE user_social_settings SET search_key='new' WHERE user_id='bad'"], ["UPDATE user_profiles SET bio='mine' WHERE user_id='bad'"]);
  assert.deepEqual([named.meta.changes, keyed.meta.changes, other.meta.changes], [0, 0, 1], 'locks');
  assert.equal((await get("SELECT avatar_kind k FROM user_profiles WHERE user_id='bad'")).k, 'initials');
  // --- a term that is over: closed on the way, and may still be lifted afterwards
  const due = (u, kind) => [`INSERT INTO sanctions(user_id,kind,rule,offence,step,by_role,created_by,created_at,ends_at)
    SELECT ?1,?2,6,'due-' || substr(hex(randomblob(3)),1,6),1+(SELECT count(DISTINCT offence) FROM sanctions WHERE user_id=?1 AND rule=6
      AND coalesce(outcome NOT IN ('lifted','replaced'),1)),'admin','boss',?3,?4`, u, kind, T - 50, T - 40];
  await batch(due('cat', 'suspension'));
  assert.equal((await get("SELECT status FROM users WHERE id='cat'")).status, 'suspended');
  await batch(give('cat', 'boss', 'suspension', 7, 6, true));
  assert.deepEqual((await DB.prepare("SELECT outcome FROM sanctions WHERE user_id='cat' ORDER BY id").all()).results.map((x) => x.outcome), ['expired', null]);
  await batch(["UPDATE sanctions SET outcome='lifted',closed_at=?,closed_by='boss' WHERE user_id='cat' AND outcome='expired'", T]);
  assert.equal((await get("SELECT status FROM users WHERE id='cat'")).status, 'suspended', 'an old one says nothing about a later one');
  await batch(end('cat', 'suspension', 'boss', 'lifted'), due('cat', 'social'));
  await batch(["UPDATE sanctions SET closed_at=ends_at,outcome='expired' WHERE user_id='cat' AND closed_at IS NULL"]);
  await batch(["UPDATE sanctions SET outcome='lifted',closed_by='boss' WHERE user_id='cat' AND kind='social'"]);
  await batch(due('cat', 'suspension'), mod('cat'), ["UPDATE staff SET revoked_at=? WHERE user_id='cat'", T]);

  // --- a restriction of requests
  await batch(["INSERT INTO invite_links VALUES('bad2',?,1)", 'x'.repeat(22)], ["INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at) VALUES('bad2','cat','pending','bad2',1,1)"],
    ["INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at) VALUES('bad2','dee','pending','dee',1,1)"]);
  await batch(give('bad2', 'boss', 'social', 3, 5, true));
  assert.deepEqual({ ...await get("SELECT (SELECT count(*) FROM invite_links) links, (SELECT group_concat(requested_by) FROM friendships WHERE 'bad2' IN (user_lo,user_hi)) asked") }, { links: 0, asked: 'dee' });
  await no(/social_restricted/, ["INSERT INTO invite_links VALUES('bad2',?,1)", 'y'.repeat(22)]);
  await no(/social_restricted/, ["INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at) VALUES('ann','bad2','pending','bad2',1,1)"]);
  await batch(["INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at) VALUES('ann','bad2','pending','ann',1,1)"],
    ["UPDATE friendships SET status='accepted',accepted_at=2 WHERE user_hi='bad2'"]);
  await batch(["INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at,declined_at,retry_after) VALUES('bad2','bob','declined','bad2',1,1,1,2)"]);
  await no(/social_restricted/, ["UPDATE friendships SET status='pending',declined_at=NULL,retry_after=NULL WHERE user_hi='bob'"]);
  // --- replace a term, keep 'deleting'
  await batch(give('bad3', 'boss', 'suspension', 7, 6, true));
  await batch(end('bad3', 'suspension', 'boss', 'replaced'), give('bad3', 'boss', 'suspension', null, 6, true));
  assert.equal((await get("SELECT status FROM users WHERE id='bad3'")).status, 'suspended');
  await batch(["UPDATE users SET status='deleting' WHERE id='bad3'"], end('bad3', 'suspension', 'boss', 'lifted'));
  assert.equal((await get("SELECT status FROM users WHERE id='bad3'")).status, 'deleting');

  // --- three false reports stop the next one, and the log leads to nobody
  for (const u of ['f1', 'f2', 'f3']) {
    await batch(person(u), openCase(u), report(u, 'cat'), decision(u, 'boss', 'dismissed'),
      ["UPDATE reports SET false_at=?,false_by='boss' WHERE case_id=(SELECT max(id) FROM moderation_cases) AND n=1", T]);
  }
  await batch(boss('boss2'));
  await no(/report_fixed/, ['UPDATE reports SET false_at=NULL,false_by=NULL WHERE false_at IS NOT NULL']);
  await no(/report_fixed/, ["UPDATE reports SET false_at=NULL,false_by='mod' WHERE false_at IS NOT NULL"]);
  await no(/report_fixed/, ["UPDATE reports SET false_by='boss2' WHERE false_at IS NOT NULL"]);
  await batch(openCase('bad2'), report('bad2', 'bob'));
  await no(/reports_restricted/, report('bad2', 'cat'));
  await batch(["UPDATE reports SET false_at=NULL,false_by='boss2' WHERE case_id=(SELECT max(case_id) FROM reports WHERE false_at IS NOT NULL)"], report('bad2', 'cat'));
  const marks = (await DB.prepare("SELECT * FROM moderation_log WHERE action='report_false'").all()).results;
  assert.deepEqual(marks.map((m) => [m.actor_id, m.subject_id, m.detail]), Array(3).fill(['boss', null, '1']));

  // --- a person with an open case becomes staff
  await no(/staff_inactive/, give('cat', 'boss', 'social', 5, 6, true), mod('cat'));
  await batch(openCase('ann'), mod('ann'));
  assert.equal((await get("SELECT level FROM moderation_cases WHERE user_id='ann'")).level, 'admin');
  await no(/staff_forbidden/, decision('ann', 'mod'));
  // --- passing a case on, with a suspension until the administrator decides
  const pass = (u, by) => ["UPDATE moderation_cases SET level='admin',escalated_at=?1,escalated_by=?2,version=version+1 WHERE user_id=?3 AND decided_at IS NULL", T, by, u];
  await batch(person('dan'), openCase('dan'), report('dan', 'dee'), ["INSERT INTO user_blocks VALUES('mod','dan',1)"]);
  await no(/staff_conflict/, pass('dan', 'mod'));
  await no(/staff_forbidden/, pass('dan', 'cat'));
  await no(/staff_forbidden/, pass('dan', 'mod2'), give('dan', 'mod2', 'social', 7));
  await no(/sanction_scale/, pass('dan', 'mod2'), give('dan', 'mod2', 'suspension', 8));
  await batch(pass('dan', 'mod2'), give('dan', 'mod2', 'suspension', 7));
  await no(/staff_forbidden/, decision('dan', 'mod2'));
  await no(/case_fixed/, ["UPDATE moderation_cases SET escalated_by='boss',version=version+1 WHERE user_id='dan'"]);
  await batch(decision('dan', 'boss'), end('dan', 'suspension', 'boss', 'replaced'), give('dan', 'boss', 'suspension', null), give('dan', 'boss', 'name', 0));
  await no(/sanction_target|sanction_exists/, give('dan', 'boss', 'suspension', 5));
  assert.equal((await get("SELECT count(*) n FROM moderation_log WHERE action='case_escalated'")).n, 1);

  // --- terms and the daily limit of a moderator
  const written = (cols, values, ...a) => [`INSERT INTO sanctions(user_id,kind,rule,offence,step,by_role,created_by,${cols}) VALUES('bob',${values})`, ...a];
  await no(/sanction_term/, written('created_at,ends_at', "'social',6,'0000000003',1,'admin','boss',1,9"));
  await no(/sanction_term/, written('created_at,closed_at,outcome', "'suspension',6,'0000000004',1,'admin','boss',?1,?1,'done'", T));
  const given = (await get("SELECT count(*) n FROM sanctions WHERE created_by='mod2'")).n;
  const warned = () => [openCase('bob'), report('bob', 'dee'), decision('bob', 'mod2'), give('bob', 'mod2', 'warning', 0)];
  for (let k = given; k < 30; k++) await batch(...warned());
  await no(/staff_daily_limit/, ...warned());
  await batch(give('bob', 'boss', 'bio', 5, 6, true));
  const [bio] = await batch(["UPDATE user_profiles SET bio='again' WHERE user_id='bob'"]);
  assert.equal(bio.meta.changes, 0);
  // sixty a day, decisions and escalations together
  const acted = (await get("SELECT count(*) FILTER (WHERE decided_by='mod2') + count(*) FILTER (WHERE escalated_by='mod2') n FROM moderation_cases")).n;
  await batch(person('q'));
  const q = () => [openCase('q'), report('q', 'dee')];
  for (let k = acted; k < 60; k++) await batch(...q(), decision('q', 'mod2', 'dismissed'));
  await no(/staff_daily_limit/, ...q(), decision('q', 'mod2', 'dismissed'));
  await no(/staff_daily_limit/, ...q(), pass('q', 'mod2'));
  await batch(...q(), decision('q', 'boss', 'dismissed'));
  await batch(["UPDATE staff SET revoked_at=?, revoked_by='boss' WHERE user_id='mod2'", T]);
  assert.equal((await get("SELECT count(*) n FROM moderation_log WHERE action='role_revoked' AND actor_id='boss'")).n, 2);
  assert.equal((await get("SELECT count(*) n FROM moderation_log WHERE action='case_decided'")).n,
    (await get('SELECT count(*) n FROM moderation_cases WHERE decided_at IS NOT NULL')).n);

  // --- the log
  for (const sql of ['UPDATE moderation_log SET actor_id=NULL', 'DELETE FROM moderation_log', "INSERT OR REPLACE INTO moderation_log(id,action) VALUES(1,'x')",
    "INSERT INTO moderation_log(at,action) VALUES(1,'x')", "INSERT INTO moderation_log(id,action) VALUES(9223372036854775807,'x')", "INSERT INTO moderation_log(id,action) VALUES(-7,'x')",
    'UPDATE OR REPLACE moderation_log SET id=1 WHERE id=2']) await no(/log_fixed/, [sql]);
  const log = (await DB.prepare('SELECT id,action,detail FROM moderation_log ORDER BY id').all()).results;
  assert.deepEqual([...new Set(log.map((r) => r.action))].sort(), ['appeal_decided', 'case_decided', 'case_escalated', 'report_cleared', 'report_false', 'role_granted', 'role_revoked',
    'sanction_bio', 'sanction_expired', 'sanction_lifted', 'sanction_name', 'sanction_replaced', 'sanction_social', 'sanction_suspension', 'sanction_warning']);
  assert.deepEqual(log.map((r) => r.id), log.map((_, i) => i + 1), 'no gaps although many batches failed');
}

test('the rules of roles, cases, sanctions, appeals and the log hold in batches', async () => {
  await story(migrated());
});

// --- findings of the independent look at 0011 ---------------------------------------------------
// A moderator stops `x` while passing the case on: the row the administrator then decides again.
function interim(raw) {
  open(raw, 'x');
  const c = escalate(raw, 'x', 'mod');
  return { c, id: punish(raw, { by: 'mod', kind: 'suspension', seconds: 7 * DAY, c }) };
}
const sql = (raw, text, ...a) => () => run(raw, text, ...a);

test('a row of an offence the administrator has decided again takes no appeal', () => {
  const raw = world();
  const no = (id) => refused(/appeal_closed/, () => appeal(raw, id));
  const byMod = (shape) => {
    open(raw, 'x');
    const c = decide(raw, 'x', 'mod');
    return { c, id: punish(raw, { by: 'mod', c, ...shape }) };
  };
  sandbox(raw, () => { // closed by its term, then decided again with another term
    const { c, id } = interim(raw);
    unguarded(raw, ['sanction_update'], () => run(raw, "UPDATE sanctions SET closed_at = created_at, outcome = 'expired' WHERE id = ?", id));
    decide(raw, 'x', 'boss');
    punish(raw, { kind: 'suspension', seconds: 30 * DAY, c, at: now() });
    no(id);
  });
  sandbox(raw, () => { // closed, and the administrator has given something else
    const { c, id } = byMod({});
    punish(raw, { kind: 'bio', once: true, c });
    no(id);
  });
  sandbox(raw, () => { // over, not yet closed by anybody
    const { c, id } = byMod({ kind: 'social', seconds: DAY });
    punish(raw, { c });
    unguarded(raw, ['sanction_update'], () => run(raw, 'UPDATE sanctions SET created_at = ?1, ends_at = ?2 WHERE id = ?3', now() - 20, now() - 10, id));
    no(id);
  });
  sandbox(raw, () => { // still holding, but the administrator has given the same kind
    const { c, id } = byMod({ kind: 'name', seconds: DAY });
    punish(raw, { kind: 'name', once: true, c });
    no(id);
  });
  sandbox(raw, () => { // still holding, the administrator has given something else
    const { c, id } = byMod({ kind: 'social', seconds: DAY });
    punish(raw, { c });
    appeal(raw, id);
  });
  sandbox(raw, () => { // what the administrator has lifted again decides nothing
    const { c, id } = byMod({});
    close(raw, punish(raw, { kind: 'name', once: true, c }), 'boss', 'lifted');
    appeal(raw, id);
  });
  sandbox(raw, () => { // another offence says nothing about this one
    const { id } = byMod({});
    punish(raw, {});
    appeal(raw, id);
  });
});

test('a new name or description makes the open case of the person stale, and nothing else does', () => {
  const raw = world();
  const save = (set, ...a) => run(raw, `UPDATE user_profiles SET ${set} WHERE user_id = 'x'`, ...a);
  const version = () => caseOf(raw, 'x').version;
  run(raw, "INSERT INTO user_profiles(user_id,display_name,created_at,updated_at) VALUES ('x','Before',1,1) ON CONFLICT(user_id) DO UPDATE SET display_name='Before'");
  sandbox(raw, () => {
    open(raw, 'x');
    open(raw, 'y');
    const [before, other] = [version(), caseOf(raw, 'y').version];
    save("display_name = display_name, bio = bio, updated_at = 2");
    save("avatar_kind = 'builtin', avatar_id = 1");
    assert.equal(version(), before);
    save("display_name = 'After'");
    assert.equal(version(), before + 1);
    save("bio = 'words'");
    assert.equal(version(), before + 2);
    save('display_name = NULL');
    assert.equal(version(), before + 3);
    assert.equal(caseOf(raw, 'y').version, other);
  });
  // A decided case stays as it is, and whoever has one can still be renamed.
  sandbox(raw, () => {
    open(raw, 'x');
    const done = decide(raw, 'x', 'mod');
    save("display_name = 'After', bio = 'words'");
    assert.equal(version(), done.version);
    assert.equal(one(raw, "SELECT display_name n FROM user_profiles WHERE user_id = 'x'").n, 'After');
  });
  // A name that a sanction holds does not change, and neither does the case.
  sandbox(raw, () => {
    punish(raw, { kind: 'name', seconds: DAY });
    open(raw, 'x');
    const before = version();
    save("display_name = 'Again'");
    assert.equal(version(), before);
    // Taking the description away from beside the case changes what a decision would be about.
    save("bio = 'words'");
    punish(raw, { kind: 'bio', once: true });
    assert.equal(version(), before + 2);
  });
});

test('no table takes an id of zero or less, which would block it', () => {
  const raw = world();
  const at = now();
  for (const id of [-1, 0]) {
    refused(/CHECK/, sql(raw, "INSERT INTO staff(id,user_id,role,identity_id,granted_by,granted_at) VALUES (?,'y','moderator','g-y','boss',?)", id, at));
    refused(/CHECK/, sql(raw, "INSERT INTO moderation_cases(id,user_id,opened_at) VALUES (?,'y',?)", id, at));
    refused(/CHECK/, sql(raw, `INSERT INTO sanctions(id,user_id,kind,rule,offence,step,by_role,created_by,created_at,closed_at,outcome)
      VALUES (?1,'y','warning',4,'free-id000',1,'admin','boss',?2,?2,'done')`, id, at));
    refused(/CHECK|log_fixed/, sql(raw, "INSERT INTO moderation_log(id,action) VALUES (?,'x')", id));
  }
  moderator(raw, 'y');
  open(raw, 'r1', ['r2']);
  punish(raw);
  run(raw, "INSERT INTO moderation_log(action) VALUES ('x')");
});

test('a moderator writes one row of a kind and one rule about a case', () => {
  const raw = world();
  const decided = () => {
    open(raw, 'x');
    return decide(raw, 'x', 'mod');
  };
  sandbox(raw, () => {
    const c = decided();
    punish(raw, { by: 'mod', c });
    refused(/sanction_exists/, () => punish(raw, { by: 'mod', c }));
    refused(/sanction_exists/, () => punish(raw, { by: 'mod', c, kind: 'bio', once: true, rule: 5 }));
    punish(raw, { by: 'mod', c, kind: 'bio', once: true });
  });
  sandbox(raw, () => { // the same write again after the administrator has lifted it
    const c = decided();
    close(raw, punish(raw, { by: 'mod', c }), 'boss', 'lifted');
    refused(/sanction_exists/, () => punish(raw, { by: 'mod', c }));
  });
  sandbox(raw, () => { // the administrator is not bound, and their rows do not stand in the way
    const c = decided();
    punish(raw, { c, rule: 5 });
    punish(raw, { by: 'mod', c });
    punish(raw, { c });
    punish(raw, { c, rule: 6 });
  });
});

test('beside a case the administrator writes after the decision, or while passing it on', () => {
  const raw = world();
  const no = (shape) => refused(/staff_forbidden/, () => punish(raw, shape));
  sandbox(raw, () => {
    open(raw, 'x');
    const c = { ...caseOf(raw, 'x'), at: now() };
    no({ c });
    no({ c, kind: 'suspension' });
    decide(raw, 'x', 'mod');
    punish(raw, { c });
  });
  sandbox(raw, () => { // passed on by the administrator
    open(raw, 'x');
    const c = escalate(raw, 'x', 'boss');
    no({ c, kind: 'social', seconds: DAY });
    no({ c, kind: 'suspension', at: c.at - 1 });
    punish(raw, { c, kind: 'suspension' });
  });
  sandbox(raw, () => { // passed on by somebody else
    open(raw, 'x');
    no({ c: escalate(raw, 'x', 'mod'), kind: 'suspension' });
  });
});

test('a moderator acts only on a case that somebody has reported', () => {
  const raw = world();
  run(raw, "INSERT INTO moderation_cases(user_id,opened_at) VALUES ('x',?)", now());
  refused(/staff_forbidden/, () => decide(raw, 'x', 'mod', 'dismissed'));
  refused(/staff_forbidden/, () => escalate(raw, 'x', 'mod'));
  sandbox(raw, () => escalate(raw, 'x', 'boss'));
  decide(raw, 'x', 'boss', 'dismissed');
});

test('the times of roles, answers and lifts are those of the clock', () => {
  const raw = world();
  for (const off of [-120, 120]) {
    refused(/staff_inactive/, sql(raw, "INSERT INTO staff(user_id,role,identity_id,granted_by,granted_at) VALUES ('y','moderator','g-y','boss',?)", now() + off));
    sandbox(raw, () => {
      unguarded(raw, ['staff_update'], () => run(raw, "UPDATE staff SET granted_at = 1, revoked_at = NULL WHERE user_id = 'mod'"));
      refused(/staff_fixed/, sql(raw, "UPDATE staff SET revoked_at = ? WHERE user_id = 'mod'", now() + off));
    });
  }
  const given = () => {
    open(raw, 'x');
    return punish(raw, { by: 'mod', kind: 'social', seconds: DAY, c: decide(raw, 'x', 'mod') });
  };
  sandbox(raw, () => {
    const id = given();
    appeal(raw, id);
    for (const off of [-120, 120]) {
      refused(/appeal_fixed/, sql(raw, "UPDATE appeals SET decided_at = ?, decided_by = 'boss', outcome = 'kept'", now() + off));
    }
  });
  sandbox(raw, () => {
    const id = given();
    unguarded(raw, ['sanction_update'], () => run(raw, 'UPDATE sanctions SET created_at = ? WHERE id = ?', now() - 300, id));
    for (const off of [-120, 120]) {
      refused(/sanction_fixed/, sql(raw, "UPDATE sanctions SET closed_at = ?, closed_by = 'boss', outcome = 'lifted' WHERE id = ?", now() + off, id));
    }
    close(raw, id, 'boss', 'lifted');
  });
  sandbox(raw, () => { // the text of an answer given long ago still goes
    const id = given();
    appeal(raw, id);
    answer(raw, id, 'boss', 'kept');
    unguarded(raw, ['appeal_update'], () => run(raw, 'UPDATE appeals SET decided_at = 100'));
    run(raw, 'UPDATE appeals SET text = NULL');
  });
  sandbox(raw, () => { // one that ended long ago keeps its time when it is lifted
    const id = punish(raw, { kind: 'name', once: true });
    unguarded(raw, ['sanction_update'], () => run(raw, 'UPDATE sanctions SET created_at = 100, closed_at = 100 WHERE id = ?', id));
    run(raw, "UPDATE sanctions SET closed_by = 'boss', outcome = 'lifted' WHERE id = ?", id);
  });
  sandbox(raw, () => { // written by a Worker whose clock runs ahead of the database
    open(raw, 'x');
    const id = punish(raw, { by: 'mod', kind: 'social', seconds: DAY, c: decide(raw, 'x', 'mod', 'actioned', now() + 30) });
    appeal(raw, id);
    answer(raw, id, 'boss', 'lifted');
    assert.equal(one(raw, 'SELECT closed_at = created_at AS same FROM sanctions WHERE id = ?', id).same, 1);
  });
});

test('texts, notes, ties and appealed sanctions do not go too early', () => {
  const raw = world();
  const report = (at) => {
    run(raw, "INSERT INTO moderation_cases(user_id,opened_at) VALUES ('x',?)", now());
    unguarded(raw, ['report_insert'], () => run(raw, `INSERT INTO reports(case_id,reporter_id,n,rule,relation,text,name_seen,bio_seen,created_at)
      VALUES (?,'r1',1,4,'none','t','n','b',?)`, caseOf(raw, 'x').id, at));
  };
  sandbox(raw, () => {
    report(now());
    for (const column of ['text', 'name_seen', 'bio_seen']) refused(/report_fixed/, sql(raw, `UPDATE reports SET ${column} = NULL`));
    escalate(raw, 'x', 'mod');
    run(raw, "UPDATE moderation_cases SET note = 'why', version = version + 1");
    refused(/case_fixed/, sql(raw, 'UPDATE moderation_cases SET note = NULL, version = version + 1'));
    decide(raw, 'x', 'boss');
    run(raw, 'UPDATE moderation_cases SET note = NULL');
    for (const column of ['text', 'name_seen', 'bio_seen']) run(raw, `UPDATE reports SET ${column} = NULL`);
  });
  sandbox(raw, () => { // the note of a case that nobody has decided for a year
    unguarded(raw, ['case_insert'], () => run(raw, "INSERT INTO moderation_cases(user_id,opened_at) VALUES ('x',?)", now() - YEAR - 60));
    run(raw, "INSERT INTO reports(case_id,reporter_id,n,rule,relation,created_at) VALUES (?,'r1',1,4,'none',?)", caseOf(raw, 'x').id, now());
    escalate(raw, 'x', 'mod');
    run(raw, "UPDATE moderation_cases SET note = 'why', version = version + 1");
    refused(/case_fixed/, sql(raw, 'UPDATE moderation_cases SET note = NULL'));
    run(raw, 'UPDATE moderation_cases SET note = NULL, version = version + 1');
  });
  sandbox(raw, () => { // an appeal against the suspension of a passed on case makes it another one
    open(raw, 'x');
    const c = escalate(raw, 'x', 'mod');
    const id = punish(raw, { by: 'mod', kind: 'suspension', seconds: DAY, c });
    const before = caseOf(raw, 'x').version;
    appeal(raw, id);
    assert.equal(caseOf(raw, 'x').version, before + 1);
  });
  sandbox(raw, () => { // a decided case stays as it is
    open(raw, 'x');
    const id = punish(raw, { by: 'mod', kind: 'social', seconds: DAY, c: decide(raw, 'x', 'mod') });
    const before = caseOf(raw, 'x').version;
    appeal(raw, id);
    assert.equal(caseOf(raw, 'x').version, before);
  });
  sandbox(raw, () => { // a year without a decision
    report(now() - YEAR - 60);
    run(raw, 'UPDATE reports SET text = NULL, name_seen = NULL, bio_seen = NULL');
  });
  run(raw, "INSERT INTO staff_ties VALUES ('mod','y',?)", now() - 89 * DAY);
  refused(/tie_fixed/, sql(raw, 'DELETE FROM staff_ties'));
  sandbox(raw, () => { // with the person also the tie
    addUser(raw, 'z', 0);
    run(raw, "INSERT INTO staff_ties VALUES ('mod','z',?)", now());
    for (const t of ['user_profiles', 'user_privacy']) run(raw, `DELETE FROM ${t} WHERE user_id = 'z'`);
    run(raw, "DELETE FROM users WHERE id = 'z'");
    assert.equal(one(raw, 'SELECT count(*) n FROM staff_ties').n, 1);
  });
  run(raw, 'UPDATE staff_ties SET ended_at = ?', now() - 91 * DAY);
  run(raw, 'DELETE FROM staff_ties');

  open(raw, 'x');
  const id = punish(raw, { by: 'mod', kind: 'social', seconds: DAY, c: decide(raw, 'x', 'mod') });
  appeal(raw, id);
  unguarded(raw, ['sanction_update'], () => run(raw, "UPDATE sanctions SET created_at = 1, closed_at = 2, outcome = 'expired' WHERE id = ?", id));
  refused(/sanction_fixed/, sql(raw, 'DELETE FROM sanctions'));
  answer(raw, id, 'boss', 'kept');
  run(raw, 'DELETE FROM sanctions');
});

test('OR REPLACE, an upsert or a change of the sender do not get round the rules', () => {
  const raw = world();
  const level = sql(raw, 'UPDATE OR REPLACE moderation_cases SET level = NULL, version = version + 1 WHERE decided_at IS NULL');
  sandbox(raw, () => {
    open(raw, 'x');
    escalate(raw, 'x', 'mod');
    refused(/case_fixed/, level);
    refused(/case_fixed/, sql(raw, 'UPDATE OR REPLACE moderation_cases SET version = NULL WHERE decided_at IS NULL'));
  });
  sandbox(raw, () => { // the case of a person with a role
    run(raw, "INSERT INTO moderation_cases(user_id,level,opened_at) VALUES ('mod','admin',?)", now());
    refused(/case_fixed/, level);
  });
  refused(/case_level/, sql(raw, "INSERT OR REPLACE INTO moderation_cases(user_id,level,opened_at) VALUES ('mod',NULL,?)", now()));

  punish(raw, { kind: 'name', seconds: DAY });
  const profile = () => one(raw, "SELECT display_name, avatar_kind FROM user_profiles WHERE user_id = 'x'");
  const kept = profile();
  for (const statement of [
    "INSERT INTO user_profiles(user_id,display_name,created_at,updated_at) VALUES ('x','New',1,1) ON CONFLICT(user_id) DO UPDATE SET display_name = 'New'",
    "INSERT OR REPLACE INTO user_profiles(user_id,display_name,created_at,updated_at) VALUES ('x','New',1,1)",
  ]) run(raw, statement);
  assert.deepEqual(profile(), kept);
  run(raw, "INSERT OR IGNORE INTO user_profiles(user_id,created_at,updated_at) VALUES ('x',1,1)");
  // The lock ends with a lift and with its term.
  const upsert = "INSERT INTO user_profiles(user_id,display_name,created_at,updated_at) VALUES ('x','New',1,1) ON CONFLICT(user_id) DO UPDATE SET display_name = 'New'";
  const passes = (end) => sandbox(raw, () => {
    end();
    run(raw, upsert);
    assert.equal(profile().display_name, 'New');
  });
  passes(() => run(raw, "UPDATE sanctions SET closed_at = ?, closed_by = 'boss', outcome = 'lifted' WHERE kind = 'name'", now()));
  passes(() => unguarded(raw, ['sanction_update'], () => run(raw, "UPDATE sanctions SET created_at = 1, ends_at = 2 WHERE kind = 'name'")));

  run(raw, "INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at) VALUES ('r1','x','pending','r1',1,1)");
  punish(raw, { kind: 'social', seconds: DAY });
  refused(/social_restricted/, sql(raw, "UPDATE friendships SET requested_by = 'x'"));
  run(raw, 'UPDATE friendships SET updated_at = 2');
});

// The two long ones come last: a mutant that anything else notices is finished sooner.
test('a moderator follows the table of the rules exactly or milder', () => {
  const raw = world();
  const got = {};
  for (const key of Object.keys(SCALE)) {
    const [rule, step] = key.split('.').map(Number);
    got[key] = KINDS.map((name) => attempt(raw, rule, step, name, SHAPES[name])).join(' ');
  }
  assert.deepEqual(got, SCALE);
});

test('one second over the longest term, or no term at all, is refused to a moderator', () => {
  const raw = world();
  let checked = 0;
  for (const [key, line] of Object.entries(SCALE)) {
    const [rule, step] = key.split('.').map(Number);
    line.split(' ').forEach((allowed, k) => {
      const name = KINDS[k], shape = SHAPES[name];
      if (allowed !== 'y' || shape.seconds === undefined) return;
      const max = longest(rule, step, name);
      assert.equal(attempt(raw, rule, step, name, { ...shape, seconds: max }), 'y', `${key} ${name} longest`);
      assert.equal(attempt(raw, rule, step, name, { ...shape, seconds: max + 1 }), '.', `${key} ${name} a second over`);
      assert.equal(attempt(raw, rule, step, name, { ...shape, seconds: null }), '.', `${key} ${name} without a term`);
      checked++;
    });
  }
  assert.ok(checked > 100, String(checked));
});
