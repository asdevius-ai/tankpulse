// «Скарги» of the panel of moderation (Phase 11.3): the queue, a case and its decision. What may be done
// comes from rules.js only; the server checks it again. No answer here ever names a reporter.
import { KINDS, MODERATOR_SUSPENSION, OTHER, RULES, beyond, moderatorMay, rule as ruleOf, table } from './rules.js?v=my3rasp4';
import { failure, loading, moveRows } from './friends.js?v=my3rasp4';
import { appear, emptyHtml, esc, fmtDate, fmtTime, icon, play } from './ui.js?v=my3rasp4';

export const casesSection = {
  key: 'cases', title: 'Скарги', admin: false, paths: ['', 'cases', 'case'], bare: ['case'],
  open: (view, context) => (context.sub === 'case' ? openCase(view, context) : openQueue(view, context)),
};

// What the queue says after a decision that has led back to it.
let notice = '';

const DRAFT = 'tankpulse-mod-draft';
const RELATION = {
  friend: 'у друзях', incoming: 'має запит від цієї людини', outgoing: 'чекає відповіді на свій запит',
  blocked: 'тримає цю людину в блоці', declined: 'запит було відхилено', none: 'без зв’язку',
};
const TRUST = { good: 'переважно підтверджені', bad: 'переважно відхилені', few: 'замало, щоб судити' };
const STEPS = ['Уперше', 'Удруге', 'Утретє'];
const stepWord = (n) => STEPS[n - 1] ?? `Уже ${n}-й раз`;
const ruleName = (n) => (n === OTHER ? 'Інше' : RULES.find((r) => r.n === n)?.name ?? '');
const person = (name) => name || 'Профіль без імені';
const KIND = { warning: 'Попередження', name: 'Ім’я прибрано', bio: 'Опис прибрано', social: 'Запити обмежено', suspension: 'Блокування' };
const STATE = { active: 'чинне', done: 'виконано', expired: 'строк минув', lifted: 'знято' };
const DAYS = { 1: '1 день', 7: '7 днів', 30: '30 днів', 90: '90 днів', 365: '1 рік' };
const daysWord = (days) => DAYS[days] ?? `${days} днів`;
const count = (n, [one, few, many]) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many}`;
const people = (n) => count(n, ['людина', 'людини', 'людей']);
const note = (glyph, html) => `<p class="me-note">${icon(glyph)}<span>${html}</span></p>`;
const only = (inner) => `<section class="me-panel">${inner}</section>`;
const until = (s) => (s.ends_at === null ? (s.state === 'done' ? '' : 'назавжди') : `до ${fmtDate(s.ends_at)}`);

function age(at) {
  const hours = Math.max(Math.floor((Date.now() / 1000 - at) / 3600), 0);
  if (hours < 1) return 'щойно';
  return hours < 24 ? `${hours} год` : count(Math.floor(hours / 24), ['день', 'дні', 'днів']);
}

function sanctionText(s) {
  const term = s.kind === 'warning' ? '' : until(s);
  return `${KIND[s.kind]}${term ? ' ' + term : ''}`;
}

// --- the queue ----------------------------------------------------------------------------------

function openQueue(view, { role, api, live, say, fail, gate, count: badge, renderAvatar }) {
  const admin = role === 'admin';
  view.innerHTML = `<section class="me-panel" data-mod-open><div class="me-sec"><h2>Чекають рішення</h2><span class="muted small" data-mod-oldest></span></div>
      <div data-mod-list></div>${admin ? '' : note('info', 'Справ про вас, ваших друзів і людей, на яких ви скаржились, тут немає: їх вирішує інший')}</section>
    ${admin ? `<section class="me-panel" data-mod-decided><div class="me-sec"><h2>Вирішені</h2></div><div data-mod-list></div></section>` : ''}`;
  const panel = view.closest('.mod-panel');
  const lists = {
    open: { target: view.querySelector('[data-mod-open] [data-mod-list]'), pages: 1, drawn: null, html: '', version: 0 },
    decided: admin ? { target: view.querySelector('[data-mod-decided] [data-mod-list]'), pages: 1, drawn: null, html: '', version: 0 } : null,
  };

  function openRow(c, i) {
    const rules = c.rules.map(ruleName).join(' · ');
    return `<li class="friends-person" data-friends-row="${i}" tabindex="-1">${renderAvatar({ avatar: c.avatar, initials: initials(c.name) })}<a class="me-who" href="#/me/moderation/case/${esc(c.code)}"><b>${esc(person(c.name))}</b>
      <p class="muted small">${esc(rules)}</p></a>${c.escalated ? '<span class="tag warn">передано адміністратору</span>' : ''}<span class="tag${c.reports > 2 ? ' warn' : ''}">${people(c.reports)}</span><span class="muted small">${age(c.opened_at)}</span></li>`;
  }
  function decidedRow(c, i) {
    const dismissed = c.outcome === 'dismissed';
    return `<li class="friends-person" data-friends-row="${i}" tabindex="-1">${renderAvatar({ avatar: c.avatar, initials: initials(c.name) })}<a class="me-who" href="#/me/moderation/case/${esc(c.code)}"><b>${esc(person(c.name))}</b>
      <p class="muted small">${esc(c.decided_by ? person(c.decided_by) : 'Сайт')} · ${esc(fmtDate(c.decided_at))}</p></a><span class="tag${dismissed ? '' : ' warn'}">${dismissed ? 'Відхилено' : 'Покарано'}</span></li>`;
  }
  const html = (state, items, more) => {
    if (!items.length) {
      return state === 'open' ? emptyHtml('check', 'Скарг немає', 'Нові з’являться тут і біля щита вгорі')
        : emptyHtml('check', 'Вирішених справ немає', 'Тут буде те, що вже вирішили');
    }
    return `<ul class="rows">${items.map(state === 'open' ? openRow : decidedRow).join('')}</ul>${more ? '<button class="btn sm" type="button" data-mod-more>Показати ще</button>' : ''}`;
  };

  async function load(state, { quiet = false } = {}) {
    const list = lists[state];
    const asked = ++list.version;
    if (!quiet) {
      list.drawn = null;
      list.target.innerHTML = loading('Завантажуємо скарги…');
    }
    try {
      const items = [];
      let more = false;
      for (let page = 0; page < list.pages; page++) {
        const answer = await api(`cases?state=${state}&page=${page}`);
        items.push(...answer.items);
        more = answer.more;
        if (!more) break;
      }
      if (!live() || asked !== list.version) return;
      const next = html(state, items, more);
      if (state === 'open') {
        badge('cases', items.length ? `${items.length}${more ? '+' : ''}` : 0);
        view.querySelector('[data-mod-oldest]').textContent = items.length && age(items[0].opened_at) !== 'щойно' ? `Найстаршій ${age(items[0].opened_at)}` : '';
      }
      // A background refresh that brings nothing new stays still.
      if (quiet && list.drawn && next === list.html) return;
      const before = list.drawn;
      list.drawn = items.map((c) => c.code);
      list.html = next;
      moveRows(panel, list.target, before, list.drawn, () => { list.target.innerHTML = next; });
    } catch (error) {
      if (!live() || asked !== list.version || error.message === 'gone') return;
      if (error.message === 'staff_confirm') return gate();
      list.drawn = null;
      list.target.innerHTML = failure('Не вдалося завантажити скарги', 'list');
      play(list.target.firstElementChild, appear);
    }
  }
  view.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const state = button.closest('[data-mod-decided]') ? 'decided' : 'open';
    if (button.dataset.friendsRetry) return void load(state);
    if ('modMore' in button.dataset) {
      button.disabled = true;
      lists[state].pages++;
      void load(state, { quiet: true });
    }
  });

  fail('');
  if (notice) say(notice);
  notice = '';
  void load('open');
  if (admin) void load('decided');
  return {
    refresh: () => Promise.all([load('open', { quiet: true }), admin && load('decided', { quiet: true })]),
  };
}

const initials = (name) => {
  const words = (name ?? '').split(/[\s_.-]+/u).filter(Boolean);
  return (words.length > 1 ? Array.from(words[0])[0] + Array.from(words[1])[0] : Array.from(words[0] ?? '?').slice(0, 2).join('')).toUpperCase();
};

// --- one case -----------------------------------------------------------------------------------

const TERMS = { warning: [0], name: [0, 7, 30, 90, null], bio: [0, 7, 30, 90, null], social: [7, 30, 90, null], suspension: [1, 7, 30, 90, 365, null] };
const MEASURE = {
  warning: ['Попередження', 'Людина побачить правило у своєму профілі'],
  name: ['Прибрати ім’я', 'Без імені не можна надсилати запити й бути в рейтингу всіх гравців'],
  bio: ['Прибрати опис', 'Строк означає, що новий опис не додати'],
  social: ['Обмежити запити', 'Надіслані запити й посилання-запрошення зникнуть. Приймати й блокувати людина зможе'],
  suspension: ['Заблокувати', 'Вхід закриється одразу. Дані й друзі лишаться'],
};
const termLabel = (kind, days) => (days === null ? 'Назавжди' : days === 0 ? (kind === 'warning' ? 'Так' : 'Раз') : daysWord(days));
const PROBLEMS = {
  stale_case: 'Справа змінилася: з’явились нові скарги чи рішення. Перегляньте її і підтвердьте ще раз.',
  over_scale: 'Таблиця не дозволяє модератору такого суворого покарання. Виберіть м’якше або передайте адміністратору.',
  sanction_step: 'Минулі покарання людини змінились. Перевірте, що пропонує таблиця, і підтвердьте ще раз.',
  sanction_exists: 'Таке покарання вже чинне. Спершу зніміть його.',
  sanction_target: 'Людину вже не можна покарати: вона має роль або профіль недоступний.',
  appeal_open: 'Спершу відповідайте на оскарження.',
  appeal_lifted: 'Це покарання вже знято за оскарженням.',
  staff_daily_limit: 'Добову межу рішень вичерпано. Спробуйте завтра.',
  rate_limited: 'Забагато спроб. Зачекайте хвилину.',
};
const LOST = 'Не вдалося підтвердити, чи рішення записано. Перевірте справу.';

function readDraft(code, user) {
  try {
    const draft = JSON.parse(sessionStorage.getItem(DRAFT));
    if (draft?.code !== code || draft.user !== user) return null;
    sessionStorage.removeItem(DRAFT);
    return draft;
  } catch {
    return null;
  }
}

function openCase(view, ctx) {
  const { role, id: code, me, api, live, say, fail, gate, renderAvatar, onSocialChange } = ctx;
  const admin = role === 'admin';
  let data = null;
  let version = 0;
  let busy = false;
  let confirming = ''; // apply, dismiss, pass or stop: what waits for a yes
  // What the person has typed and chosen: it outlives a redraw, a newer case and the way through Google.
  const form = { rule: null, which: '', picks: {}, note: '', marks: new Set() };

  const step = () => data.steps[form.rule];
  const rows = () => table(form.rule, step(), data.ready);
  const textDays = () => rows().find(([kind]) => kind === 'text')?.[1];
  const may = (kind, days) => admin || moderatorMay(form.rule, step(), [kind, days], { ready: data.ready });
  const above = () => !admin && data.escalated_at === null && beyond(form.rule, step(), data.ready);
  const allowed = (kind) => TERMS[kind].filter((days) => may(kind, days));
  const measures = () => KINDS.filter((kind) => kind in form.picks).map((kind) => ({ kind, days: form.picks[kind] }));

  // The measures of the table, as far as the person may give them.
  function propose() {
    form.picks = {};
    form.which = '';
    if (!form.rule) return;
    for (const [kind, days] of rows()) if (kind !== 'text' && may(kind, days)) form.picks[kind] = days;
  }
  // Keeps what still fits a case that has changed.
  function refit() {
    if (!form.rule) return;
    for (const [kind, days] of Object.entries(form.picks)) if (!may(kind, days)) delete form.picks[kind];
    for (const n of form.marks) if (!data.reports.some((r) => r.n === n)) form.marks.delete(n);
  }

  // --- drawing

  const metaHtml = () => `<span>${icon('flag')}Справа ${esc(data.code)}</span><span>${icon('users')}${people(data.reports.length + data.hidden_reports)}</span>
    <span>${icon('clock')}${age(data.opened_at)}</span>`;
  function headHtml() {
    const tags = `${data.state === 'decided' ? `<span class="tag">${data.outcome === 'dismissed' ? 'Відхилено' : 'Покарано'}</span>` : ''}
      ${data.level === 'admin' ? '<span class="tag warn">передано адміністратору</span>' : ''}${data.person.suspended ? '<span class="tag bad">Заблоковано</span>' : ''}`;
    return `<section class="me-panel rt-card"><a class="link-b rt-back" href="#/me/moderation">${icon('back')}До скарг</a><div class="rt-head">
      ${renderAvatar({ avatar: data.person.avatar, initials: initials(data.person.name) }, 'lg')}<div class="me-who"><h2 tabindex="-1" data-mod-title>${esc(person(data.person.name))}</h2>
      <div class="me-meta">${metaHtml()}</div>${tags.trim() ? `<div class="me-meta">${tags}</div>` : ''}</div></div></section>`;
  }

  function reportHtml(r) {
    const marked = form.marks.has(r.n);
    const acts = data.state === 'open' ? `<button class="btn sm" type="button" data-false="${r.n}" aria-pressed="${marked}" aria-label="Неправда — Скаржник ${r.n}">Неправда</button>`
      : r.false ? `<span class="tag bad">Неправда</span>${admin ? `<button class="btn sm" type="button" data-mod-clear="${r.n}">Зняти позначку</button>` : ''}` : '';
    return `<li class="friends-person" data-friends-row="${r.n}" tabindex="-1"><span class="r-ico" aria-hidden="true">${icon('user')}</span><div class="me-who"><b>${esc(ruleName(r.rule))}</b>
      <p class="muted small">Скаржник ${r.n} · ${esc(RELATION[r.relation] ?? '')} · ${esc(fmtTime(r.created_at))}</p>
      ${r.text ? `<blockquote class="md-quote">${esc(r.text)}</blockquote>` : ''}
      <p class="muted small">Минулі скарги: ${TRUST[r.trust] ?? TRUST.few}</p></div>${acts ? `<div class="me-acts">${acts}</div>` : ''}</li>`;
  }

  // What the reporters saw, once for every different picture.
  function seenHtml() {
    const rowsHtml = [['name_seen', 'Ім’я', 'user'], ['bio_seen', 'Опис', 'list']].map(([field, label, mark]) => {
      const seen = new Map();
      for (const r of data.reports) {
        if (r[field] === null) continue;
        if (!seen.has(r[field])) seen.set(r[field], []);
        seen.get(r[field]).push(r.n);
      }
      return [...seen].map(([text, who]) => `<li><span class="r-ico" aria-hidden="true">${icon(mark)}</span><div class="me-who"><b>${label}</b>
        <p class="muted small">Скаржник ${who.join(', ')}</p><blockquote class="md-quote">${esc(text)}</blockquote></div></li>`).join('');
    }).join('');
    if (!rowsHtml) return '';
    const changed = [data.person.name_changed && 'Ім’я вже змінено', data.person.bio_changed && 'Опис уже змінено'].filter(Boolean)
      .map((text) => `<span class="tag warn">${text}</span>`).join('');
    return only(`<div class="me-sec"><h2>Що бачив скаржник</h2><div class="me-acts">${changed}</div></div><ul class="rows">${rowsHtml}</ul>`);
  }

  function reportsHtml() {
    const hidden = data.hidden_reports ? note('info', `Ще ${count(data.hidden_reports, ['скарга', 'скарги', 'скарг'])} не показано`) : '';
    const about = data.state === 'open'
      ? note('info', '«Неправда» діє лише тоді, коли справу відхиляють. Три такі позначки за рік вимикають людині скарги на 30 днів. Хто це, не видно нікому') : '';
    return only(`<div class="me-sec"><h2>Скарги</h2><span class="count">${data.reports.length + data.hidden_reports}</span></div>
      <ul class="rows">${data.reports.map(reportHtml).join('')}</ul>${hidden}${about}`);
  }

  function factsHtml() {
    const parts = [];
    if (data.reports.some((r) => r.rule === 3) || form.rule === 3) {
      parts.push(note('users', `За 30 днів за правилом 3 поскаржились: ${people(data.people30)}. ${data.ready
        ? 'Цього досить для обмеження: троє різних людей або нова скарга після попередження.'
        : 'Для обмеження потрібні троє різних людей або нова скарга після попередження, поки лише попередження.'}`));
    }
    if (data.interim) parts.push(note('lock', `Тимчасове блокування ${esc(until(data.interim))} (правило ${data.interim.rule}), накладене під час передачі справи`));
    if (data.escalated_at !== null) parts.push(note('flag', `Передано адміністратору ${esc(fmtTime(data.escalated_at))}${data.escalated_by ? `, передав: ${esc(data.escalated_by)}` : ''}`));
    if (data.note) parts.push(`<p class="muted small">Нотатка команди</p><blockquote class="md-quote">${esc(data.note)}</blockquote>`);
    return parts.join('');
  }

  const pastHtml = () => only(`<div class="me-sec"><h2>Минулі покарання</h2></div>${data.past.length ? `<ul class="rows">${data.past.map((s) => `<li><span class="r-ico" aria-hidden="true">${icon('lock')}</span>
      <div class="me-who"><b>${esc(sanctionText(s))}</b><p class="muted small">${esc(`Правило ${s.rule}. ${ruleName(s.rule)} · ${stepWord(s.step).toLowerCase()} · ${fmtDate(s.created_at)} · ${STATE[s.state] ?? ''}`)}</p></div></li>`).join('')}</ul>`
    : '<p class="muted small">Раніше не карали</p>'}`);

  const seg = (name, label, options, chosen) => `<div class="me-seg" role="radiogroup" aria-label="${label}">${options.map(([value, text]) =>
    `<label><input type="radio" name="${name}" value="${value}"${value === chosen ? ' checked' : ''}>${text}</label>`).join('')}</div>`;

  function measuresHtml() {
    if (!form.rule) return note('info', 'Щоб покарати, спершу виберіть правило. Відхилити чи передати можна й без нього');
    const current = ruleOf(form.rule);
    const word = form.rule === 3 && !data.ready ? 'Лише попередження' : current.words[Math.min(step(), current.steps.length) - 1];
    const which = textDays() === undefined ? '' : `<div class="me-priv-row"><div><b>Що порушує правило</b><small>Виберіть, що прибрати</small></div>
      ${seg('which', 'Що порушує правило', [['name', 'Ім’я'], ['bio', 'Опис'], ['both', 'Обидва']], form.which)}</div>`;
    const list = KINDS.filter((kind) => allowed(kind).length).map((kind) => `<div class="me-priv-row"><div><b>${MEASURE[kind][0]}</b><small>${MEASURE[kind][1]}</small></div>
      ${seg('m-' + kind, MEASURE[kind][0], [['no', 'Ні'], ...allowed(kind).map((days) => [String(days), termLabel(kind, days)])], kind in form.picks ? String(form.picks[kind]) : 'no')}</div>`).join('');
    return `${note('info', `Це буде: <b>${stepWord(step()).toLowerCase()}</b>. За таблицею: ${esc(word.toLowerCase())}`)}
      ${above() ? note('alert', `Таблиця вимагає більше, ніж може модератор: блокувати довше ніж на ${MODERATOR_SUSPENSION} днів може лише адміністратор`) : ''}
      <div class="me-priv">${which}${list}</div>`;
  }

  // Whether the chosen measures are those of the table; only an administrator can go past them.
  function differs() {
    // Until it is chosen what to take away, only the other measures can be compared.
    const unchosen = textDays() !== undefined && !form.which && !form.picks.name && !form.picks.bio;
    const wanted = rows().filter(([kind]) => !(unchosen && kind === 'text')).flatMap(([kind, days]) => (kind === 'text'
      ? (form.which === 'both' ? ['name', 'bio'] : [form.which || 'name']).map((k) => `${k}:${days}`) : [`${kind}:${days}`]));
    return wanted.sort().join() !== measures().map((m) => `${m.kind}:${m.days}`).sort().join();
  }

  function effects(measure) {
    const { kind, days } = measure;
    const term = days === null ? 'назавжди' : days === 0 ? '' : `на ${daysWord(days)}`;
    if (kind === 'warning') return 'Людина отримає попередження.';
    if (kind === 'name') return days === 0 ? 'Ім’я буде прибрано.' : `Ім’я буде прибрано, задати нове не можна ${term}.`;
    if (kind === 'bio') return days === 0 ? 'Опис буде прибрано.' : `Опис буде прибрано, задати новий не можна ${term}.`;
    if (kind === 'social') return `Нові запити в друзі й запрошення буде вимкнено ${term}, надіслані запити зникнуть.`;
    return `Профіль буде заблоковано ${term}: увійти людина не зможе.`;
  }

  function confirmHtml() {
    const lines = [];
    const marked = [...form.marks].sort((a, b) => a - b);
    if (confirming === 'apply') {
      lines.push(...measures().map(effects));
      lines.push(`Людина побачить правило ${form.rule} («${ruleName(form.rule)}») і строк.`);
      lines.push(admin ? 'Оскаржити рішення адміністратора не можна.' : 'Людина зможе оскаржити один раз.');
      if (marked.length) lines.push('Позначки «Неправда» не буде застосовано: вони діють лише під час відхилення.');
      if (data.interim && admin) lines.push(form.picks.suspension === undefined ? 'Тимчасове блокування буде знято.' : 'Тимчасове блокування буде замінено новим.');
    } else if (confirming === 'dismiss') {
      lines.push('Скарги буде відхилено, покарання не буде.');
      if (marked.length) lines.push(`Позначено неправдивими: Скаржник ${marked.join(', ')}. Три такі позначки за рік вимикають людині скарги на 30 днів.`);
      if (data.interim) lines.push('Тимчасове блокування буде знято.');
    } else {
      if (confirming === 'stop') lines.push(`Профіль одразу буде заблоковано на ${MODERATOR_SUSPENSION} днів: увійти людина не зможе. Вона зможе оскаржити один раз.`);
      lines.push('Справу отримає адміністратор, ви її більше не побачите.');
    }
    if (!admin && confirming !== 'pass') lines.push('Рішення у справі модератор не може забрати назад.');
    return `<div class="me-acts" role="group" aria-label="Підтвердження рішення" data-mod-confirm><ul class="mod-effects">${lines.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>
      <button class="btn gold" type="button" data-mod-yes>Підтвердити</button><button class="btn" type="button" data-mod-no>Назад</button></div>`;
  }

  function footHtml() {
    if (confirming) return confirmHtml();
    const button = (action, text, tone = '') => `<button class="btn${tone}" type="button" data-mod-do="${action}">${text}</button>`;
    const pass = !admin && data.escalated_at === null;
    const list = [];
    if (form.rule && above()) {
      list.push(button('stop', `Заблокувати на ${MODERATOR_SUSPENSION} днів і передати адміністратору`, ' gold'), button('pass', 'Передати без блокування'));
      if (measures().length || textDays() !== undefined) list.push(button('apply', 'Застосувати обрані міри'));
      list.push(button('dismiss', 'Відхилити скарги'));
    } else {
      if (form.rule) list.push(button('apply', 'Застосувати', ' gold'));
      list.push(button('dismiss', 'Відхилити скарги'));
      if (pass) list.push(button('pass', 'Передати адміністратору'));
    }
    const warn = admin && form.rule && measures().length && differs()
      ? note('alert', 'Обране відрізняється від таблиці правил. Адміністратор це може, людина побачить ваші строки') : '';
    return `${warn}<div class="me-acts">${list.join('')}</div>`;
  }

  function decisionHtml() {
    if (data.state !== 'open') {
      return only(`<div class="me-sec"><h2>Рішення</h2></div><p>${data.outcome === 'dismissed' ? 'Скарги відхилено' : 'Людину покарано'}</p>
        <p class="muted small">${esc(data.decided_by ? person(data.decided_by) : 'Сайт')} · ${esc(fmtTime(data.decided_at))}</p>${factsHtml()}`);
    }
    return `<section class="me-panel" data-mod-decision><div class="me-sec"><h2>Рішення</h2></div>${factsHtml()}
      <form class="me-form" novalidate><label class="me-lab">Правило<select name="rule"><option value=""${form.rule ? '' : ' selected'} disabled>Виберіть правило</option>${RULES.filter((r) => !r.automatic)
    .map((r) => `<option value="${r.n}"${r.n === form.rule ? ' selected' : ''}>${r.n}. ${esc(r.name)}</option>`).join('')}</select></label>
      <div data-mod-measures>${measuresHtml()}</div>
      <label class="me-lab">Нотатка<span class="small">бачить лише команда, до 500 символів</span><textarea name="note" rows="3" maxlength="500">${esc(form.note)}</textarea><em class="me-count">${form.note.length}/500</em></label>
      <div data-mod-foot>${footHtml()}</div></form></section>`;
  }

  function draw(first = false) {
    const top = document.activeElement;
    const held = view.contains(top) && top.name ? `[name="${top.name}"]` : null;
    view.innerHTML = `${headHtml()}<div class="me-two"><div class="me-stack">${reportsHtml()}${seenHtml()}</div>
      <div class="me-stack">${decisionHtml()}${pastHtml()}</div></div>`;
    if (first) {
      ctx.reveal(view);
      view.querySelector('[data-mod-title]').focus({ preventScroll: true });
    } else if (held) view.querySelector(held)?.focus({ preventScroll: true });
  }
  const foot = () => { view.querySelector('[data-mod-foot]').innerHTML = footHtml(); };
  const measuresBox = () => { view.querySelector('[data-mod-measures]').innerHTML = measuresHtml(); };

  // --- reading

  function missing() {
    data = null;
    view.innerHTML = only(emptyHtml('info', 'Справа недоступна', 'Її вирішили, передали далі або вона не для вас', '<a class="btn" href="#/me/moderation">До скарг</a>'));
    play(view.firstElementChild, appear);
  }

  // Leads to the queue, which says `text`.
  function back(text) {
    notice = text;
    void onSocialChange({ afterMutation: true });
    location.hash = '#/me/moderation';
  }

  async function load({ quiet = false } = {}) {
    const asked = ++version;
    if (!quiet) view.innerHTML = only(loading('Завантажуємо справу…'));
    try {
      const answer = await api('cases/' + encodeURIComponent(code));
      if (!live() || asked !== version) return false;
      const fresh = JSON.stringify(answer);
      if (quiet && data && fresh === JSON.stringify(data)) return true;
      const first = !data;
      data = answer;
      if (first) restore();
      else {
        refit();
        confirming = '';
      }
      draw(first);
      return true;
    } catch (error) {
      if (!live() || asked !== version || error.message === 'gone') return false;
      if (error.message === 'staff_confirm') gate();
      else if (error.message === 'not_found') missing();
      else {
        data = null;
        view.innerHTML = only(failure('Не вдалося завантажити справу', 'case'));
        play(view.firstElementChild, appear);
      }
      return false;
    }
  }

  // The words typed before the confirmation with Google, once.
  function restore() {
    const draft = readDraft(code, me.user.public_id);
    if (!draft || data.state !== 'open') return;
    Object.assign(form, { rule: draft.rule, which: draft.which, picks: draft.picks, note: draft.note, marks: new Set(draft.marks) });
    refit();
  }

  function confirmFirst() {
    try {
      sessionStorage.setItem(DRAFT, JSON.stringify({ code, user: me.user.public_id, ...form, marks: [...form.marks] }));
    } catch { /* a blocked storage: what was typed is lost */ }
    gate();
  }

  // --- sending

  function request() {
    const text = form.note.trim();
    const base = { version: data.version, ...(text && { note: text }) };
    if (confirming === 'pass') return ['escalate', base];
    if (confirming === 'stop') return ['escalate', { ...base, rule: form.rule, days: MODERATOR_SUSPENSION }];
    if (confirming === 'dismiss') return ['decision', { ...base, outcome: 'dismissed', false_reports: [...form.marks] }];
    return ['decision', { ...base, outcome: 'actioned', rule: form.rule, measures: measures() }];
  }

  async function submit() {
    if (busy) return;
    const passing = confirming === 'pass' || confirming === 'stop';
    const [path, body] = request();
    busy = true;
    view.querySelectorAll('button, input, select, textarea').forEach((el) => { el.disabled = true; });
    fail('');
    try {
      await api(`cases/${encodeURIComponent(code)}/${path}`, 'POST', body, LOST);
      if (live()) back(passing ? 'Справу передано адміністратору' : 'Рішення записано');
    } catch (error) {
      if (!live() || error.message === 'gone') return;
      await refused(error.message);
    } finally {
      busy = false;
    }
  }

  async function refused(problem) {
    confirming = '';
    if (problem === 'staff_confirm') return confirmFirst();
    // Somebody else was first. A moderator cannot read a decided case any more.
    if (problem === 'case_decided') {
      if (!admin) return back('Справу вже вирішив інший');
      fail('Справу вже вирішив інший');
      return load();
    }
    if (problem === 'not_found') {
      fail('Справа вже недоступна');
      return missing();
    }
    const known = PROBLEMS[problem] ?? (problem === 'unavailable' ? LOST : 'Не вдалося записати рішення. Спробуйте ще раз.');
    fail(known);
    if (['stale_case', 'over_scale', 'sanction_step', 'unavailable'].includes(problem)) {
      if (!await load({ quiet: true })) return;
    }
    if (!data) return;
    draw();
    view.querySelector('[data-mod-do]')?.focus();
  }

  async function clearMark(button) {
    const n = Number(button.dataset.modClear);
    button.disabled = true;
    fail('');
    try {
      await api(`cases/${encodeURIComponent(code)}/reports/${n}/clear`, 'POST', {}, 'Не вдалося підтвердити зняття позначки.');
      if (!live()) return;
      say('Позначку знято');
      await load({ quiet: true });
    } catch (error) {
      if (!live() || error.message === 'gone') return;
      if (error.message === 'staff_confirm') return gate();
      fail('Не вдалося зняти позначку. Спробуйте ще раз.');
      button.disabled = false;
    }
  }

  view.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || busy) return;
    if (button.dataset.friendsRetry) return void load();
    // The second click of a double click may land on what has just taken the place of the first target.
    if (event.detail > 1) return;
    if (button.dataset.modClear) return void clearMark(button);
    if (button.dataset.false) {
      const n = Number(button.dataset.false);
      if (!form.marks.delete(n)) form.marks.add(n);
      button.setAttribute('aria-pressed', String(form.marks.has(n)));
      if (confirming) {
        confirming = '';
        foot();
      }
      return;
    }
    if (button.dataset.modDo) {
      const action = button.dataset.modDo;
      fail('');
      if (action === 'apply' && textDays() !== undefined && !form.which && !form.picks.name && !form.picks.bio) {
        fail('Виберіть, що прибрати: ім’я чи опис.');
        return view.querySelector('[name=which]')?.focus();
      }
      if (action === 'apply' && !measures().length) {
        fail('Виберіть хоча б одну міру або відхиліть скарги.');
        return view.querySelector('[data-mod-measures] input')?.focus();
      }
      confirming = action;
      foot();
      play(view.querySelector('[data-mod-confirm]'), appear, 200);
      return view.querySelector('[data-mod-yes]').focus();
    }
    if ('modNo' in button.dataset) {
      const action = confirming;
      confirming = '';
      foot();
      return view.querySelector(`[data-mod-do="${action}"]`)?.focus();
    }
    if ('modYes' in button.dataset) void submit();
  });
  view.addEventListener('change', ({ target }) => {
    if (!data || busy) return;
    if (target.name === 'note') return;
    if (target.name === 'rule') {
      form.rule = Number(target.value);
      propose();
      confirming = '';
      // The sentence about rule 3 belongs to the choice too, so the whole case is drawn again.
      draw();
      return;
    }
    if (target.name === 'which') {
      form.which = target.value;
      const days = textDays();
      for (const kind of ['name', 'bio']) {
        if ((form.which === kind || form.which === 'both') && may(kind, days)) form.picks[kind] = days;
        else delete form.picks[kind];
      }
      measuresBox();
      view.querySelector(`[name=which][value="${target.value}"]`)?.focus();
    } else if (target.name.startsWith('m-')) {
      const kind = target.name.slice(2);
      if (target.value === 'no') delete form.picks[kind];
      else form.picks[kind] = target.value === 'null' ? null : Number(target.value);
    }
    confirming = '';
    foot();
  });
  view.addEventListener('input', ({ target }) => {
    if (target.name !== 'note') return;
    form.note = target.value;
    target.parentElement.querySelector('.me-count').textContent = `${target.value.length}/500`;
  });
  view.addEventListener('submit', (event) => event.preventDefault());
  view.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && confirming && !busy) {
      const action = confirming;
      confirming = '';
      foot();
      view.querySelector(`[data-mod-do="${action}"]`)?.focus();
    }
  });

  void load();
  // A background refresh never takes a question away and leaves a busy form alone.
  return { refresh: () => (busy || confirming || !data ? undefined : load({ quiet: true })) };
}
