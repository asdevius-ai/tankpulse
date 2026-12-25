// The rules of moderation live in three places: the words and table of project-docs/MODERATION_RULES.md,
// the data of docs/js/rules.js and the trigger sanction_scale of migration 0011. They must agree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeD1, migrations } from './d1-sqlite.mjs';
import { RULES, KINDS, MODERATOR_DAYS, MODERATOR_SUSPENSION, moderatorMay } from '../docs/js/rules.js';

const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);
const plain = (s) => s.replaceAll('’', "'").trim();

// Rows of the table of the document: number, name, what exactly, and the three columns.
const documented = readFileSync(new URL('../project-docs/MODERATION_RULES.md', import.meta.url), 'utf8')
  .split(/\r?\n/).filter((line) => /^\| \d+ \|/.test(line))
  .map((line) => line.split('|').slice(1, -1).map(plain));

test('names, descriptions and columns are those of the document, word for word', () => {
  assert.equal(documented.length, 8);
  assert.deepEqual(RULES.map((r) => [String(r.n), r.name, r.what, ...r.words].map(plain)), documented);
});

test('the measures of the data say what the words say', () => {
  const read = (words) => {
    const days = +words.match(/\d+/)?.[0];
    if (words === 'Назавжди') return [['suspension', null]];
    if (/^Блокування \d+ днів$/.test(words)) return [['suspension', days]];
    if (/^Без нових запитів \d+ днів$/.test(words)) return [['social', days]];
    if (/^Прибрати, \d+ днів не можна змінити$/.test(words)) return [['text', days]];
    if (/^Прибрати( ім['’]я)? й попередити$/.test(words)) return [['text', 0], ['warning', 0]];
    assert.fail(`words the check cannot read: ${words}`);
  };
  for (const r of RULES.filter((x) => !x.automatic)) assert.deepEqual(r.steps, r.words.filter((w) => w !== '—').map(read), `rule ${r.n}`);
  assert.deepEqual([MODERATOR_SUSPENSION, MODERATOR_DAYS], [7, 30]);
});

// --- moderatorMay() against the trigger ---------------------------------------------------------
function world() {
  const { raw } = makeD1();
  for (const m of migrations()) raw.exec(m.sql);
  for (const u of ['boss', 'mod', 'x', 'r1', 'r2', 'r3']) {
    raw.prepare("INSERT INTO users(id,public_id,status,created_at,updated_at) VALUES (?1,?1,'active',1,1)").run(u);
    raw.prepare("INSERT INTO auth_identities(id,user_id,provider,namespace,subject,verified_at,created_at) VALUES ('g-'||?1,?1,'google','https://accounts.google.com',?1,1,1)").run(u);
  }
  raw.prepare("INSERT INTO staff(user_id,role,identity_id,granted_at) VALUES ('boss','admin','g-boss',?)").run(now());
  raw.prepare("INSERT INTO staff(user_id,role,identity_id,granted_by,granted_at) VALUES ('mod','moderator','g-mod','boss',?)").run(now());
  return raw;
}
// The write of a moderator as the step-th time under rule n; the database's answer.
function inserted(raw, n, step, [kind, days], { ready, passing }) {
  raw.exec('SAVEPOINT s');
  try {
    // The earlier times, given by the administrator. Under rule 3 a warning does not count, so they restrict.
    for (let k = 1; k < step; k++) {
      const at = n === 3 ? now() - 10 : now();
      raw.prepare(`INSERT INTO sanctions(user_id,kind,rule,offence,step,by_role,created_by,created_at,ends_at,closed_at,outcome)
        VALUES ('x',?,?,?,?,'admin','boss',?,?,?,?)`).run(n === 3 ? 'social' : 'warning', n, `earlier-0${k}`, k, at,
        n === 3 ? at + 5 : null, n === 3 ? null : at, n === 3 ? null : 'done');
    }
    raw.prepare("INSERT INTO moderation_cases(user_id,opened_at) VALUES ('x',?)").run(now());
    const c = { ...raw.prepare('SELECT id, code FROM moderation_cases').get() };
    (ready ? ['r1', 'r2', 'r3'] : ['r1']).forEach((r, k) => raw.prepare("INSERT INTO reports(case_id,reporter_id,n,rule,relation,created_at) VALUES (?,?,?,?,'none',?)")
      .run(c.id, r, k + 1, n, now()));
    const at = now();
    raw.prepare(passing ? "UPDATE moderation_cases SET level='admin',escalated_at=?,escalated_by='mod',version=version+1"
      : "UPDATE moderation_cases SET decided_at=?,decided_by='mod',outcome='actioned',version=version+1").run(at);
    try {
      raw.prepare(`INSERT INTO sanctions(user_id,kind,rule,offence,step,by_role,case_id,created_by,created_at,ends_at,closed_at,outcome)
        VALUES ('x',?,?,?,?,'moderator',?,'mod',?,?,?,?)`).run(kind, n, c.code, step, c.id, at, days ? at + days * DAY : null,
        days === 0 ? at : null, days === 0 ? 'done' : null);
      return true;
    } catch (e) {
      // Only the rules of what may be given, never a broken set-up.
      assert.match(e.message, /sanction_scale|sanction_term|staff_forbidden|CHECK constraint/, `rule ${n} step ${step} ${kind} ${days}`);
      return false;
    }
  } finally {
    raw.exec('ROLLBACK TO s; RELEASE s');
  }
}

test('moderatorMay() and the database give the same answer', () => {
  const raw = world();
  const differ = [];
  let asked = 0, yes = 0;
  for (const n of [1, 2, 3, 4, 5, 6, 7]) {
    for (const step of [1, 2, 3, 4]) {
      for (const ready of [true, false]) {
        // With an earlier time the database is ready by itself: not ready cannot happen there.
        if (n === 3 && !ready && step > 1) continue;
        for (const passing of [true, false]) {
          for (const kind of KINDS) {
            for (const days of [0, 1, 7, 8, 30, 31, null]) {
              const page = moderatorMay(n, step, [kind, days], { ready, passing });
              const database = inserted(raw, n, step, [kind, days], { ready, passing });
              asked++;
              yes += database;
              if (page !== database) differ.push(`rule ${n} step ${step} ${kind} ${days} ready=${ready} passing=${passing}: page ${page}, database ${database}`);
            }
          }
        }
      }
    }
  }
  assert.deepEqual(differ, []);
  assert.ok(asked > 1500 && yes > 300, `${asked} asked, ${yes} allowed`);
});
