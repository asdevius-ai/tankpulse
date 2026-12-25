// Takes away every trigger, unique index, rule, side effect and branch of migration 0011 in turn and demands
// that tests/moderation-schema.test.mjs fails. Usage: node tests/moderation-mutations.mjs, a few minutes.
// The repository file is never changed: each mutated copy goes to a temporary directory.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeD1, migrations } from './d1-sqlite.mjs';

const PARALLEL = 4;
const up = readFileSync(new URL('../worker/migrations/0011_moderation.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const suite = fileURLToPath(new URL('./moderation-schema.test.mjs', import.meta.url));

// Survivors that change nothing a test could see, each because another rule of the database does the same.
const ALLOWED = {
  'unique index staff_live': 'staff_insert refuses a second live row (staff_exists), and staff_update cannot reopen one',
  'unique index sanction_open': 'sanction_insert refuses a second open one of the kind (sanction_exists), and sanction_update cannot reopen one',
  'unique index case_open': 'case_insert refuses a second open case (case_exists), and case_update cannot reopen one',
};

const mutants = [];
const add = (name, sql) => mutants.push({ name, sql });
// Exactly one replacement, or the script is wrong.
function swap(text, from, to, label) {
  if (text.split(from).length !== 2) throw new Error(`${label}: expected once, found ${text.split(from).length - 1}: ${from}`);
  return text.replace(from, () => to);
}

const triggers = [...up.matchAll(/^CREATE TRIGGER (\w+)/gm)].map((m) => m[1]);
const indexes = [...up.matchAll(/^CREATE UNIQUE INDEX (\w+)/gm)].map((m) => m[1]);
for (const name of triggers) add(`trigger ${name}`, `${up}\nDROP TRIGGER ${name};\n`);
for (const name of indexes) add(`unique index ${name}`, `${up}\nDROP INDEX ${name};\n`);

// Statements of the trigger bodies: each RAISE rule and each side effect becomes nothing.
const START = /^  (?:SELECT RAISE\(ABORT, '\w+'\) WHERE|UPDATE |DELETE FROM |INSERT )/gm;
const statements = [...up.matchAll(new RegExp(`${START.source}[\\s\\S]*?;\\n`, 'gm'))];
if (statements.length !== up.match(START).length) throw new Error('a statement swallowed the next one');
const owner = (index) => [...up.slice(0, index).matchAll(/^CREATE TRIGGER (\w+)/gm)].at(-1)[1];
for (const m of statements) {
  add(`statement in ${owner(m.index)}: ${m[0].trim().slice(0, 70).replace(/\s+/g, ' ')}`, up.slice(0, m.index) + '  SELECT 1;\n' + up.slice(m.index + m[0].length));
}

// Each branch and condition of the table of the rules.
const scale = statements.filter((m) => m[0].includes("'sanction_scale'"));
if (scale.length !== 1) throw new Error('sanction_scale not found');
const UNDECIDED = 'EXISTS (SELECT 1 FROM moderation_cases WHERE id = NEW.case_id AND decided_at IS NULL)';
const branches = [
  ['binds nobody', "NEW.by_role = 'moderator' AND NOT CASE", '0 AND NOT CASE'],
  ['no warning branch', "WHEN 'warning' THEN 1\n", '\n'],
  ['suspension of any length', 'coalesce(NEW.ends_at <= NEW.created_at + 604800, 0)', '1'],
  ['rule 1 suspends at any step', 'WHEN 1 THEN NEW.step >= 3\n', 'WHEN 1 THEN 1\n'],
  ['no rule 1 suspension branch', 'WHEN 1 THEN NEW.step >= 3\n', '\n'],
  ['no rule 2 suspension branch', `WHEN 2 THEN NEW.step >= 2 AND ${UNDECIDED}`, ''],
  ['rule 2 suspends the first time', 'WHEN 2 THEN NEW.step >= 2 AND', 'WHEN 2 THEN'],
  ['rule 2 suspends with the decision', `WHEN 2 THEN NEW.step >= 2 AND ${UNDECIDED}`, 'WHEN 2 THEN NEW.step >= 2'],
  ['no rule 3 suspension branch', `WHEN 3 THEN NEW.step >= 3 AND ${UNDECIDED}`, ''],
  ['rule 3 suspends at any step', 'WHEN 3 THEN NEW.step >= 3 AND', 'WHEN 3 THEN'],
  ['rule 3 suspends with the decision', `WHEN 3 THEN NEW.step >= 3 AND ${UNDECIDED}`, 'WHEN 3 THEN NEW.step >= 3'],
  ['rules 4-7 suspend with the decision', `ELSE ${UNDECIDED} END`, 'ELSE 1 END'],
  ['rule 1 restricts requests', "CASE NEW.rule WHEN 1 THEN 0 WHEN 2", 'CASE NEW.rule WHEN 2'],
  ['rule 2 restricts requests', 'WHEN 2 THEN 0\n', '\n'],
  ['rule 3 restricts for any time', 'coalesce(NEW.ends_at <= NEW.created_at + iif(NEW.step = 1, 604800, 2592000), 0)', '1'],
  ['rule 3 first time 30 days', 'iif(NEW.step = 1, 604800, 2592000)', '2592000'],
  ['rule 3 needs nobody', 'AND (EXISTS (SELECT 1 FROM sanctions', 'AND (1 OR EXISTS (SELECT 1 FROM sanctions'],
  ['no earlier-time way', 'AND (EXISTS (SELECT 1 FROM sanctions', 'AND (0 AND EXISTS (SELECT 1 FROM sanctions'],
  ['no three-people way', 'OR 3 <= (SELECT', 'OR 99 <= (SELECT'],
  ['rules 4-7 restrict for any time', 'ELSE coalesce(NEW.ends_at <= NEW.created_at + 2592000, 0) END', 'ELSE 1 END'],
  ['rule 3 takes names', 'ELSE NEW.rule <> 3 AND (', 'ELSE ('],
  ['no once', 'AND (NEW.closed_at IS NOT NULL\n', 'AND (0\n'],
  ['no lock', 'OR (coalesce(NEW.ends_at', 'OR (0 AND coalesce(NEW.ends_at'],
  ['lock of any length', 'OR (coalesce(NEW.ends_at <= NEW.created_at + 2592000, 0)', 'OR (1'],
  ['no lock for rules above 3', '(NEW.rule > 3 OR NEW.step >= 2)', '(NEW.step >= 2)'],
  ['no lock the second time', '(NEW.rule > 3 OR NEW.step >= 2)', '(NEW.rule > 3)'],
  ['lock the first time', '(NEW.rule > 3 OR NEW.step >= 2)', '1'],
];
for (const [label, from, to] of branches) add(`scale: ${label}`, swap(up, scale[0][0], swap(scale[0][0], from, to, label), label));

// Conditions elsewhere that the checks of the rules name.
const conditions = [
  ['appeal against an administrator', " AND by_role = 'moderator' AND coalesce(outcome", ' AND coalesce(outcome'],
  ['appeal_lifted binds administrators', "'appeal_lifted') WHERE NEW.by_role = 'moderator' AND", "'appeal_lifted') WHERE"],
  ['step counts warnings for requests', " AND NOT (rule = 3 AND kind = 'warning'));", ');'],
  ['step counts lifted and replaced', " AND coalesce(outcome NOT IN ('lifted','replaced'), 1) AND NOT (rule = 3", ' AND NOT (rule = 3'],
  ['step counts its own offence', 'AND offence <> NEW.offence AND created_at > NEW.created_at - 31536000\n      AND', 'AND created_at > NEW.created_at - 31536000\n      AND'],
  ['step counts rows', 'NEW.step <> 1 + (SELECT count(DISTINCT offence)', 'NEW.step <> 1 + (SELECT count(*)'],
  ['step counts other rules', "WHERE user_id = NEW.user_id AND rule = NEW.rule AND offence", 'WHERE user_id = NEW.user_id AND offence'],
  ['step remembers for ever', "created_at > NEW.created_at - 31536000\n      AND coalesce", '1\n      AND coalesce'],
  ['earlier time counts its own offence', 'AND rule = 3 AND offence <> NEW.offence', 'AND rule = 3'],
  ['earlier time of any rule', 'AND rule = 3 AND offence <> NEW.offence', 'AND offence <> NEW.offence'],
  ['earlier time for ever', "AND created_at > NEW.created_at - 31536000 AND coalesce(outcome NOT IN ('lifted','replaced'), 1))", "AND coalesce(outcome NOT IN ('lifted','replaced'), 1))"],
  ['earlier time even if lifted', "31536000 AND coalesce(outcome NOT IN ('lifted','replaced'), 1))", '31536000)'],
  ['one reporter counts twice', 'count(DISTINCT r.reporter_id)', 'count(r.reporter_id)'],
  ['false reports count', 'AND r.false_at IS NULL ', ''],
  ['old reports count', ' AND r.created_at > NEW.created_at - 2592000', ''],
  ['reports of any rule count', 'AND r.rule = 3 ', ''],
  ['role of the author unchecked', ' AND role = NEW.by_role)', ')'],
  ['case of another person', 'WHERE id = NEW.case_id AND user_id = NEW.user_id AND code = NEW.offence', 'WHERE id = NEW.case_id AND code = NEW.offence'],
  ['offence differs from the case', 'WHERE id = NEW.case_id AND user_id = NEW.user_id AND code = NEW.offence', 'WHERE id = NEW.case_id AND user_id = NEW.user_id'],
  ['free offence names a case', 'OR (NEW.case_id IS NULL AND EXISTS (SELECT 1 FROM moderation_cases WHERE code = NEW.offence))', ''],
  ['code of a sanction taken', 'OR code = NEW.code OR (user_id = NEW.user_id AND kind', 'OR (user_id = NEW.user_id AND kind'],
  ['code of a case taken', 'OR code = NEW.code OR (user_id = NEW.user_id AND decided_at', 'OR (user_id = NEW.user_id AND decided_at'],
  ['code of a sanction changed', '(NEW.id, NEW.code, NEW.user_id, NEW.kind,', '(NEW.id, OLD.code, NEW.user_id, NEW.kind,'],
  ['end of a later suspension', "AND NEW.kind = 'suspension' AND OLD.closed_at IS NULL", "AND NEW.kind = 'suspension'"],
  ['done is not lifted', "OLD.outcome NOT IN ('done','expired')", "OLD.outcome <> 'done'"],
  ['appeal for ever', 'OR created_at > unixepoch() - 2592000))', 'OR 1))'],
  ['appeal only within 30 days', "((closed_at IS NULL AND coalesce(ends_at > unixepoch(), 1)) OR", '('],
  ['administrator answers their own appeal', '\n      AND user_id <> (SELECT user_id FROM sanctions WHERE id = OLD.sanction_id));', ');'],
  ['lifted on appeal although expired', "(outcome IS NULL OR outcome IN ('done','expired'));", "(outcome IS NULL OR outcome = 'done');"],
  ['lifted on appeal only while open', "(outcome IS NULL OR outcome IN ('done','expired'));", '(outcome IS NULL);'],
  ['appeal against expired', "coalesce(outcome, 'open') IN ('open','done','expired')", "coalesce(outcome, 'open') IN ('open','done')"],
];
for (const [label, from, to] of conditions) add(`condition: ${label}`, swap(up, from, to, label));

// Every copy must differ from the original and load, or a "failure" of the tests would mean nothing.
const base = migrations().filter((m) => m.name < '0011');
function load(name, sql) {
  const { raw } = makeD1();
  for (const m of base) raw.exec(m.sql);
  try {
    raw.exec(sql);
  } catch (e) {
    throw new Error(`${name} does not load: ${e.message}`);
  } finally {
    raw.close();
  }
}
for (const m of mutants) {
  if (m.sql === up) throw new Error(`${m.name} changes nothing`);
  load(m.name, m.sql);
}

const dir = mkdtempSync(join(tmpdir(), 'moderation-mutants-'));
let files = 0;
const check = (sql) => new Promise((done, fail) => {
  const file = join(dir, `${++files}.sql`);
  writeFileSync(file, sql);
  const child = spawn(process.execPath, [suite], { env: { ...process.env, MODERATION_SQL: file }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  // The first failed test settles it: the copy is noticed and the rest of the run is not needed.
  let noticed = false;
  child.stdout.on('data', (d) => {
    out += d;
    if (!noticed && /^\s*(?:✖|not ok) /m.test(out)) {
      noticed = true;
      child.kill();
    }
  });
  child.stderr.on('data', (d) => { out += d; });
  const timer = setTimeout(() => child.kill(), 180_000);
  child.on('error', fail);
  child.on('close', (code) => {
    clearTimeout(timer);
    // A failed test is the only thing that counts as noticed.
    if (noticed) done({ noticed, out });
    else if (code === 0) done({ noticed: false, out });
    else if (code === 1 && /ℹ fail [1-9]|# fail [1-9]/.test(out)) done({ noticed: true, out });
    else fail(new Error(`the tests did not finish (exit ${code}): ${out.slice(-2000)}`));
  });
});

try {
  const clean = await check(up);
  if (clean.noticed) throw new Error('the tests fail on the unchanged migration:\n' + clean.out.slice(-3000));
  const survivors = [];
  let next = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (next < mutants.length) {
      const m = mutants[next++];
      if (!(await check(m.sql)).noticed) survivors.push(m.name);
    }
  }));
  const count = (prefix) => mutants.filter((m) => m.name.startsWith(prefix)).length;
  console.log(`${mutants.length} mutants: ${triggers.length} triggers, ${indexes.length} unique indexes, ${count('statement ')} statements, `
    + `${count('scale:')} branches of the scale, ${count('condition:')} other conditions`);
  for (const name of survivors.sort()) console.log(ALLOWED[name] ? `survives, allowed: ${name} — ${ALLOWED[name]}` : `NOT NOTICED: ${name}`);
  const bad = survivors.filter((name) => !ALLOWED[name]);
  console.log(`${mutants.length - survivors.length} noticed, ${survivors.length - bad.length} allowed survivors, ${bad.length} not noticed`);
  process.exitCode = bad.length ? 1 : 0;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
