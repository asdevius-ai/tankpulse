// The form of a punishment, shared by a case and «Люди» of the panel: the rule, what the table proposes and
// the measures the person may give. What may be done comes from rules.js only; the server checks it again.
import { KINDS, MODERATOR_SUSPENSION, RULES, beyond, moderatorMay, rule as ruleOf, table } from './rules.js?v=my4d1ng4';
import { MOD_DRAFT } from './auth.js?v=my4d1ng4';
import { stepWord } from './moderation-terms.js?v=my4d1ng4';
import { esc, fmtDate, icon } from './ui.js?v=my4d1ng4';

export const KIND = { warning: 'Попередження', name: 'Ім’я прибрано', bio: 'Опис прибрано', social: 'Запити обмежено', suspension: 'Блокування' };
export const STATE = { active: 'чинне', done: 'виконано', expired: 'строк минув', lifted: 'знято' };
const DAYS = { 1: '1 день', 7: '7 днів', 30: '30 днів', 90: '90 днів', 365: '1 рік' };
export const daysWord = (days) => DAYS[days] ?? `${days} ${days % 10 === 1 && days % 100 !== 11 ? 'день' : days % 10 >= 2 && days % 10 <= 4 && (days % 100 < 12 || days % 100 > 14) ? 'дні' : 'днів'}`;
export const until = (s) => (s.ends_at === null ? (s.state === 'done' ? '' : 'назавжди') : `до ${fmtDate(s.ends_at)}`);
export function sanctionText(s) {
  const term = s.kind === 'warning' ? '' : until(s);
  return `${KIND[s.kind]}${term ? ' ' + term : ''}`;
}
export const note = (glyph, html) => `<p class="me-note">${icon(glyph)}<span>${html}</span></p>`;
export const initials = (name) => {
  const words = (name ?? '').split(/[\s_.-]+/u).filter(Boolean);
  return (words.length > 1 ? Array.from(words[0])[0] + Array.from(words[1])[0] : Array.from(words[0] ?? '?').slice(0, 2).join('')).toUpperCase();
};
export const personName = (name) => name || 'Профіль без імені';

// The question before a change, in place of its buttons. `lines` are plain words.
export const askHtml = (label, lines, yes = 'Підтвердити') => `<div class="me-acts" role="group" aria-label="${label}" data-mod-confirm><div class="mod-effects">${lines.map((line) => `<p>${esc(line)}</p>`).join('')}</div>
  <button class="btn gold" type="button" data-mod-yes>${yes}</button><button class="btn" type="button" data-mod-no>Назад</button></div>`;

// What a person gets back when a sanction is lifted.
export function liftWords(s) {
  return [{
    warning: 'Попередження буде знято.',
    name: 'Прибирання імені буде знято: людина зможе задати нове. Старе ім’я саме не повернеться.',
    bio: 'Прибирання опису буде знято: людина зможе додати новий. Старий опис саме не повернеться.',
    social: 'Обмеження запитів буде знято. Скасовані запити не повернуться.',
    suspension: s.state === 'active' ? 'Блокування буде знято: людина зможе увійти.' : 'Блокування буде знято з минулих порушень.',
  }[s.kind], 'Зняте покарання не рахується як минуле порушення.'];
}

const TERMS = { warning: [0], name: [0, 7, 30, 90, null], bio: [0, 7, 30, 90, null], social: [7, 30, 90, null], suspension: [1, 7, 30, 90, 365, null] };
const MEASURE = {
  warning: ['Попередження', 'Людина побачить правило у своєму профілі'],
  name: ['Прибрати ім’я', 'Без імені не можна надсилати запити й бути в рейтингу всіх гравців'],
  bio: ['Прибрати опис', 'Строк означає, що новий опис не додати'],
  social: ['Обмежити запити', 'Надіслані запити й посилання-запрошення зникнуть. Приймати й блокувати людина зможе'],
  suspension: ['Заблокувати', 'Вхід закриється одразу. Дані й друзі лишаться'],
};
const termLabel = (kind, days) => (days === null ? 'Назавжди' : days === 0 ? (kind === 'warning' ? 'Так' : 'Раз') : daysWord(days));

// What a measure does, for the question before it is applied.
export function effects({ kind, days }) {
  const term = days === null ? 'назавжди' : days === 0 ? '' : `на ${daysWord(days)}`;
  if (kind === 'warning') return 'Людина отримає попередження.';
  if (kind === 'name') return days === 0 ? 'Ім’я буде прибрано.' : `Ім’я буде прибрано, задати нове не можна ${term}.`;
  if (kind === 'bio') return days === 0 ? 'Опис буде прибрано.' : `Опис буде прибрано, задати новий не можна ${term}.`;
  if (kind === 'social') return `Нові запити в друзі й запрошення буде вимкнено ${term}, надіслані запити зникнуть.`;
  return `Профіль буде заблоковано ${term}: увійти людина не зможе.`;
}

// More than two choices always go under the words, which would otherwise be squeezed into a narrow column.
const row = (title, hint, name, options, chosen) => `<div class="me-priv-row${options.length > 2 ? ' mod-wide' : ''}"><div><b>${title}</b><small>${hint}</small></div>
  <div class="me-seg" role="radiogroup" aria-label="${title}">${options.map(([value, text]) =>
    `<label><input type="radio" name="${name}" value="${value}"${value === chosen ? ' checked' : ''}>${text}</label>`).join('')}</div></div>`;

// `about` tells what is known of the person now: { admin, steps, ready, passed } (handed to the administrator).
// `form` is what is chosen; it outlives a redraw.
export function decisionForm(about, form = { rule: null, which: '', picks: {} }) {
  const step = () => about().steps[form.rule];
  const rows = () => table(form.rule, step(), about().ready);
  const textDays = () => rows().find(([kind]) => kind === 'text')?.[1];
  const may = (kind, days) => about().admin || moderatorMay(form.rule, step(), [kind, days], { ready: about().ready });
  const above = () => !about().admin && !about().passed && beyond(form.rule, step(), about().ready);
  const allowed = (kind) => TERMS[kind].filter((days) => may(kind, days));
  const measures = () => KINDS.filter((kind) => kind in form.picks).map((kind) => ({ kind, days: form.picks[kind] }));
  const unchosen = () => textDays() !== undefined && !form.which && !form.picks.name && !form.picks.bio;

  // The measures of the table, as far as the person may give them.
  function propose() {
    form.picks = {};
    form.which = '';
    if (!form.rule) return;
    for (const [kind, days] of rows()) if (kind !== 'text' && may(kind, days)) form.picks[kind] = days;
  }
  // Keeps what still fits a person who has changed.
  function refit() {
    if (!form.rule) return;
    for (const [kind, days] of Object.entries(form.picks)) if (!may(kind, days)) delete form.picks[kind];
  }
  // Whether the chosen measures are those of the table; only an administrator can go past them.
  function differs() {
    // Until it is chosen what to take away, only the other measures can be compared.
    const skip = unchosen();
    const wanted = rows().filter(([kind]) => !(skip && kind === 'text')).flatMap(([kind, days]) => (kind === 'text'
      ? (form.which === 'both' ? ['name', 'bio'] : [form.which || 'name']).map((k) => `${k}:${days}`) : [`${kind}:${days}`]));
    return wanted.sort().join() !== measures().map((m) => `${m.kind}:${m.days}`).sort().join();
  }

  const ruleSelect = () => `<label class="me-lab">Правило<select name="rule"><option value=""${form.rule ? '' : ' selected'} disabled>Виберіть правило</option>${RULES.filter((r) => !r.automatic)
    .map((r) => `<option value="${r.n}"${r.n === form.rule ? ' selected' : ''}>${r.n}. ${esc(r.name)}</option>`).join('')}</select></label>`;

  // `empty` is said while no rule is chosen, `head` replaces the words about the step.
  function measuresHtml({ empty, head = '' } = {}) {
    if (!form.rule) return note('info', empty);
    const current = ruleOf(form.rule);
    const word = form.rule === 3 && !about().ready ? 'Лише попередження' : current.words[Math.min(step(), current.steps.length) - 1];
    const which = textDays() === undefined ? '' : row('Що порушує правило', 'Виберіть, що прибрати', 'which', [['name', 'Ім’я'], ['bio', 'Опис'], ['both', 'Обидва']], form.which);
    const list = KINDS.filter((kind) => allowed(kind).length).map((kind) => row(MEASURE[kind][0], MEASURE[kind][1], 'm-' + kind,
      [['no', 'Ні'], ...allowed(kind).map((days) => [String(days), termLabel(kind, days)])], kind in form.picks ? String(form.picks[kind]) : 'no')).join('');
    return `${head || note('info', `Це буде: <b>${stepWord(step()).toLowerCase()}</b>. За таблицею: ${esc(word.toLowerCase())}`)}
      ${above() ? note('alert', `Таблиця вимагає більше, ніж може модератор: блокувати довше ніж на ${MODERATOR_SUSPENSION} днів може лише адміністратор`) : ''}
      <div class="me-priv">${which}${list}</div>`;
  }

  // Takes a change of one of the fields: 'rule', 'which', 'measure' or nothing.
  function change(target) {
    if (target.name === 'rule') {
      form.rule = Number(target.value);
      propose();
      return 'rule';
    }
    if (target.name === 'which') {
      form.which = target.value;
      const days = textDays();
      for (const kind of ['name', 'bio']) {
        if ((form.which === kind || form.which === 'both') && may(kind, days)) form.picks[kind] = days;
        else delete form.picks[kind];
      }
      return 'which';
    }
    if (!target.name.startsWith('m-')) return null;
    const kind = target.name.slice(2);
    if (target.value === 'no') delete form.picks[kind];
    else form.picks[kind] = target.value === 'null' ? null : Number(target.value);
    return 'measure';
  }

  // Why the measures cannot be applied yet: what to say and the field to go to.
  function missing(otherwise = '') {
    if (unchosen()) return ['Виберіть, що прибрати: ім’я чи опис.', '[name=which]'];
    if (!measures().length) return [`Виберіть хоча б одну міру${otherwise}.`, '.me-priv input'];
    return null;
  }

  return { form, step, textDays, above, measures, propose, refit, differs, ruleSelect, measuresHtml, change, missing };
}

// What was typed waits here while the person confirms with Google. `page` is a case code or a section.
export function saveDraft(page, user, data) {
  try {
    sessionStorage.setItem(MOD_DRAFT, JSON.stringify({ ...data, code: page, user }));
  } catch { /* a blocked storage: what was typed is lost */ }
}
export function readDraft(page, user) {
  try {
    const draft = JSON.parse(sessionStorage.getItem(MOD_DRAFT));
    // What another person has typed goes; the own draft of another page waits for it.
    if (draft && draft.user !== user) sessionStorage.removeItem(MOD_DRAFT);
    if (draft?.code !== page || draft.user !== user) return null;
    sessionStorage.removeItem(MOD_DRAFT);
    return draft;
  } catch {
    return null;
  }
}
