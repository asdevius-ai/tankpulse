// «Люди» of the panel (Phase 11.4), for administrators: find a person by exact name, public id or friend
// code, punish or replace a punishment without a case, and lift one. What is typed is never in an address.
import { STATE, askHtml, decisionForm, effects, initials, liftWords, note, personName, readDraft, sanctionText, saveDraft } from './moderation-decision.js?v=my3u5p0i';
import { day, ruleLink, ruleName, stepWord } from './moderation-terms.js?v=my3u5p0i';
import { failure, loading } from './friends.js?v=my3u5p0i';
import { appear, emptyHtml, esc, icon, play } from './ui.js?v=my3u5p0i';

export const peopleSection = { key: 'people', title: 'Люди', admin: true, paths: ['people'], open };

const ROLE = { admin: ['gold', 'Адміністратор'], moderator: ['', 'Модератор'] };
const PROBLEMS = {
  sanction_step: 'Тим часом покарання людини змінились. Перевірте картку й підтвердьте ще раз.',
  sanction_exists: 'Покарання такого виду вже чинне. Перевірте картку й підтвердьте заміну.',
  sanction_target: 'Людину вже не можна покарати: вона має роль або профіль недоступний.',
  not_found: 'Цей профіль або покарання вже недоступні.',
  rate_limited: 'Забагато спроб. Зачекайте хвилину.',
  bad_request: 'Напишіть ім’я, код друга або id профілю повністю.',
};
const LOST = 'Не вдалося підтвердити, чи покарання записано. Перевірте картку людини.';
const STALE = 'Не вдалося оновити картку людини. Спробуйте ще раз.';
const LOST_LIFT = 'Не вдалося підтвердити, чи покарання знято. Перевірте картку людини.';

function open(view, { api, me, live, say, fail, gate, reveal, renderAvatar, onSocialChange }) {
  view.innerHTML = `<div class="me-two"><div class="me-stack">
      <section class="me-panel"><div class="me-sec"><h2>Знайти людину</h2></div>
        <form class="me-form" data-find><label class="me-lab" for="mod-find">Точне ім’я, код друга або id профілю</label>
          <div class="me-join"><input id="mod-find" maxlength="64" required autocomplete="off" spellcheck="false"><button class="btn" type="submit">Шукати</button></div></form>
        ${note('eye', 'Пошук, який когось знайшов, записується в журнал')}</section>
      <div class="me-stack" data-found></div></div>
    <div class="me-stack" data-side></div></div>`;
  const input = view.querySelector('#mod-find');
  const found = view.querySelector('[data-found]');
  const side = view.querySelector('[data-side]');
  let people = null; // null before a search
  let version = 0;
  let busy = false;
  let punishing = null; // { id, decision }
  let confirming = false;
  let lifting = ''; // the code of the sanction that waits for a yes
  let stale = ''; // whose card could not be read after a request: nothing is sent from it

  const idle = `<section class="me-panel"><div class="me-sec"><h2>Чого тут немає</h2></div>${note('lock', 'Пошти, способів входу, боїв, статистики, друзів і рівнів приватності не видно нікому з команди')}</section>`;
  const byId = (id) => people?.find((p) => p.id === id);
  const target = () => byId(punishing.id);
  // The active sanctions that the chosen measures would take the place of.
  const replaced = () => target().sanctions.filter((s) => s.state === 'active' && s.kind in punishing.decision.form.picks);

  // --- the cards

  function sanctionHtml(s) {
    const acts = lifting === s.code ? askHtml('Підтвердження зняття', liftWords(s))
      : s.appeal_open ? '<div class="me-acts"><a class="link-b" href="#/me/moderation/appeals">Чекає відповіді на оскарження</a></div>'
        : s.state === 'lifted' ? '' : '<div class="me-acts"><button class="btn sm" type="button" data-lift>Зняти покарання</button></div>';
    return `<li class="friends-person" data-sanction="${esc(s.code)}" tabindex="-1"><span class="r-ico" aria-hidden="true">${icon(s.kind === 'suspension' ? 'lock' : 'alert')}</span>
      <div class="me-who"><b>${esc(sanctionText(s))} · ${STATE[s.state] ?? ''}</b><p class="small">${ruleLink(s)}</p>
      <p class="muted small">${stepWord(s.step)} · ${day(s.created_at)} · рішення: ${esc(personName(s.by))}${s.final ? ', остаточне' : ''}</p></div>${acts}</li>`;
  }

  function personHtml(p) {
    const tags = `${p.role ? `<span class="tag ${ROLE[p.role]?.[0] ?? ''}">${ROLE[p.role]?.[1] ?? ''}</span>` : ''}${p.suspended ? '<span class="tag bad">Заблоковано</span>' : ''}`;
    return `<section class="me-panel" data-person="${esc(p.id)}"><div class="rt-head">${renderAvatar({ avatar: p.avatar, initials: initials(p.name) }, 'lg')}
        <div class="me-who"><h2 tabindex="-1">${esc(personName(p.name))}</h2><div class="me-meta"><span>${icon('user')}${esc(p.id)}</span></div>${tags ? `<div class="me-meta">${tags}</div>` : ''}</div></div>
      ${p.case ? note('flag', `Є відкрита справа. <a class="link-b mod-rule" href="#/me/moderation/case/${esc(p.case)}">Відкрити справу</a>`) : ''}
      ${p.sanctions.length ? `<ul class="rows">${p.sanctions.map(sanctionHtml).join('')}</ul>` : '<p class="muted small">Покарань немає</p>'}
      ${p.role ? note('shield', 'Людину з роллю покарати не можна: спершу зніміть роль у «Команді»')
    : punishing?.id === p.id ? '' : '<div class="me-acts"><button class="btn" type="button" data-punish>Покарати</button></div>'}</section>`;
  }

  function draw() {
    found.innerHTML = !people ? '' : people.length ? people.map(personHtml).join('')
      : `<section class="me-panel">${emptyHtml('search', 'Нікого не знайдено', 'Ім’я треба написати точно, код друга й id — повністю')}</section>`;
  }

  // --- the punishment

  function headHtml() {
    const { form } = punishing.decision;
    const parts = [];
    if (form.rule === 3 && !target().ready) parts.push(note('users', 'Для обмеження за правилом 3 потрібні троє різних людей або нова скарга після попередження, поки лише попередження'));
    if (replaced().length) parts.push(note('refresh', 'Це заміна чинного покарання: новим порушенням вона не рахується'));
    return parts.join('');
  }
  // The words about the step give way to those about a replacement, which keeps the offence.
  const measuresHtml = () => {
    const head = headHtml();
    const step = replaced().length || !punishing.decision.form.rule ? '' : note('info', `Це буде: <b>${stepWord(punishing.decision.step()).toLowerCase()}</b>`);
    return punishing.decision.measuresHtml({ empty: 'Щоб покарати, спершу виберіть правило', head: head ? head + step : '' });
  };

  function footHtml() {
    const { decision } = punishing;
    if (confirming) {
      const old = replaced();
      return askHtml('Підтвердження покарання', [...decision.measures().map(effects),
        `Людина побачить правило ${decision.form.rule} («${ruleName(decision.form.rule)}») і строк.`, 'Оскаржити рішення адміністратора не можна.',
        ...old.map((s) => `Чинне покарання буде замінено (${sanctionText(s)}). Це не нове порушення.`)], old.length ? 'Так, замінити' : 'Підтвердити');
    }
    const warn = decision.form.rule && decision.measures().length && decision.differs()
      ? note('alert', 'Обране відрізняється від таблиці правил. Адміністратор це може, людина побачить ваші строки') : '';
    return `${warn}<div class="me-acts">${decision.form.rule ? '<button class="btn gold" type="button" data-mod-apply>Покарати</button>' : ''}<button class="btn" type="button" data-mod-close>Назад</button></div>`;
  }

  function sideHtml() {
    if (!punishing) return idle;
    return `<section class="me-panel" data-mod-decision><div class="me-sec"><h2 tabindex="-1">Покарати: ${esc(personName(target().name))}</h2></div>
      <form class="me-form" novalidate>${punishing.decision.ruleSelect()}<div data-mod-measures>${measuresHtml()}</div><div data-mod-foot>${footHtml()}</div></form></section>`;
  }
  const drawSide = () => { side.innerHTML = sideHtml(); };
  const foot = () => { side.querySelector('[data-mod-foot]').innerHTML = footHtml(); };
  const card = (id) => found.querySelector(`[data-person="${id}"]`);
  const heading = (id) => (card(id)?.querySelector('h2') ?? input).focus();

  function punish(id, values) {
    punishing = { id, decision: decisionForm(() => ({ admin: true, steps: byId(id).steps, ready: byId(id).ready, passed: false }), values) };
    confirming = false;
    draw();
    drawSide();
  }
  function close() {
    const { id } = punishing;
    punishing = null;
    confirming = false;
    draw();
    drawSide();
    card(id)?.querySelector('[data-punish]')?.focus();
  }

  // --- reading and sending

  const confirmFirst = () => {
    saveDraft('people', me.user.public_id, { q: input.value, open: punishing?.id ?? '', form: punishing?.decision.form ?? null });
    gate();
  };

  async function search(q) {
    const asked = ++version;
    punishing = null;
    confirming = false;
    lifting = '';
    stale = '';
    people = null;
    fail('');
    drawSide();
    found.innerHTML = `<section class="me-panel">${loading('Шукаємо…')}</section>`;
    try {
      const { items } = await api('people/search', 'POST', { q });
      if (!live() || asked !== version) return false;
      people = items;
      draw();
      play(found.firstElementChild, appear);
      return true;
    } catch (error) {
      if (!live() || asked !== version || error.message === 'gone') return false;
      if (error.message === 'staff_confirm') return confirmFirst();
      found.innerHTML = '';
      fail(PROBLEMS[error.message] ?? 'Не вдалося знайти. Спробуйте ще раз.');
      return false;
    }
  }

  // Reads one person again, by the id: a name that was searched for may just have been removed.
  async function reread(id) {
    try {
      const { items } = await api('people/search', 'POST', { q: id });
      if (!live()) return false;
      stale = '';
      const fresh = items.find((p) => p.id === id);
      people = fresh ? people.map((p) => (p.id === id ? fresh : p)) : people.filter((p) => p.id !== id);
      if (punishing?.id === id && (!fresh || fresh.role)) punishing = null;
      else punishing?.decision.refit();
      draw();
      drawSide();
      return true;
    } catch (error) {
      if (live() && error.message === 'staff_confirm') confirmFirst();
      return false;
    }
  }

  // Nothing else can be sent until the answer has come and the card has been read again.
  const lock = (on) => {
    busy = on;
    view.querySelectorAll('button, input, select').forEach((el) => { el.disabled = on; });
  };
  async function change(path, body, lost) {
    lock(true);
    fail('');
    try {
      await api(path, 'POST', body, lost);
      return '';
    } catch (error) {
      return error.message;
    }
  }
  // Also after a lost answer. False when the card stays as it was.
  async function after(id) {
    const read = await reread(id);
    if (!live()) return false;
    stale = read ? '' : id;
    lock(false);
    return read;
  }
  async function refresh(id) {
    lock(true);
    if (!await after(id)) return live() && fail(STALE);
    fail('');
    (card(id)?.querySelector('h2') ?? input).focus();
  }

  function explain(problem, lost, id) {
    if (problem === 'appeal_open') return 'Спершу <a href="#/me/moderation/appeals">дайте відповідь на оскарження</a>.';
    if (problem === 'case_open') {
      const code = byId(id)?.case;
      return `Це покарання накладено, коли справу передавали вам. Замінити його можна лише рішенням у ${code ? `<a href="#/me/moderation/case/${esc(code)}">відкритій справі</a>` : 'відкритій справі'}.`;
    }
    return PROBLEMS[problem] ?? (problem === 'unavailable' ? lost : 'Не вдалося записати. Спробуйте ще раз.');
  }

  async function submit() {
    const { id, decision } = punishing;
    const body = { rule: decision.form.rule, measures: decision.measures(), seen: target().sanctions[0]?.code ?? null, replace: replaced().map((s) => s.code) };
    const problem = await change(`people/${encodeURIComponent(id)}/sanctions`, body, LOST);
    if (!live() || problem === 'gone') return;
    confirming = false;
    if (problem === 'staff_confirm') return confirmFirst();
    if (!problem) {
      punishing = null;
      say('Покарання записано');
      void onSocialChange({ afterMutation: true });
      draw(); // the card gets its button back even if it cannot be read again
    }
    drawSide();
    lock(true); // the form and the card were drawn anew
    if (!await after(id)) return live() && fail(problem ? explain(problem, LOST, id) : STALE);
    if (!problem) return heading(id);
    fail(explain(problem, LOST, id));
    // What exists by now is asked about as a replacement, which takes a new yes.
    if (problem === 'sanction_exists' && punishing && replaced().length) {
      confirming = true;
      foot();
      return side.querySelector('[data-mod-yes]').focus();
    }
    if (punishing) side.querySelector('[data-mod-apply]')?.focus();
    else heading(id);
  }

  async function lift(id, code) {
    const problem = await change(`sanctions/${encodeURIComponent(code)}/lift`, {}, LOST_LIFT);
    if (!live() || problem === 'gone') return;
    lifting = '';
    confirming = false; // what it asked about is no longer the same
    if (problem === 'staff_confirm') return confirmFirst();
    if (!problem) {
      say('Покарання знято');
      void onSocialChange({ afterMutation: true });
    }
    draw();
    lock(true);
    if (!await after(id)) return live() && fail(problem ? explain(problem, LOST_LIFT, id) : STALE);
    if (problem) fail(explain(problem, LOST_LIFT, id));
    (card(id)?.querySelector(`[data-sanction="${code}"]`) ?? input).focus();
  }

  view.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy || !event.target.matches('[data-find]')) return;
    if (!input.value.trim()) return input.focus();
    void search(input.value);
  });
  view.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || busy || button.type === 'submit' || event.detail > 1) return;
    const id = button.closest('[data-person]')?.dataset.person;
    const code = button.closest('[data-sanction]')?.dataset.sanction;
    if (stale && ('modApply' in button.dataset || (code && 'modYes' in button.dataset))) return void refresh(stale);
    if ('punish' in button.dataset) {
      lifting = '';
      punish(id);
      play(side.firstElementChild, appear);
      return side.querySelector('select').focus();
    }
    if ('lift' in button.dataset) {
      lifting = code;
      draw();
      play(card(id).querySelector('[data-mod-confirm]'), appear, 200);
      return card(id).querySelector('[data-mod-yes]').focus();
    }
    if ('modClose' in button.dataset) return close();
    if ('modApply' in button.dataset) {
      fail('');
      const lacking = punishing.decision.missing();
      if (lacking) {
        fail(lacking[0]);
        return side.querySelector(`[data-mod-measures] ${lacking[1]}`)?.focus();
      }
      confirming = true;
      foot();
      play(side.querySelector('[data-mod-confirm]'), appear, 200);
      return side.querySelector('[data-mod-yes]').focus();
    }
    // The two questions of the section answer with the same pair of buttons.
    if (code) {
      if ('modYes' in button.dataset) return void lift(id, code);
      lifting = '';
      draw();
      return card(id)?.querySelector(`[data-sanction="${code}"] [data-lift]`)?.focus();
    }
    if ('modNo' in button.dataset) {
      confirming = false;
      foot();
      return side.querySelector('[data-mod-apply]')?.focus();
    }
    if ('modYes' in button.dataset) void submit();
  });
  view.addEventListener('change', ({ target: field }) => {
    if (!punishing || busy || !field.closest('[data-mod-decision]')) return;
    const changed = punishing.decision.change(field);
    if (!changed) return;
    confirming = false;
    if (changed === 'rule') drawSide();
    else {
      side.querySelector('[data-mod-measures]').innerHTML = measuresHtml();
      foot();
    }
    side.querySelector(changed === 'rule' ? 'select' : `[name="${field.name}"][value="${field.value}"]`)?.focus();
  });
  view.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || busy) return;
    if (lifting) {
      const code = lifting;
      lifting = '';
      draw();
      found.querySelector(`[data-sanction="${code}"] [data-lift]`)?.focus();
    } else if (confirming) {
      confirming = false;
      foot();
      side.querySelector('[data-mod-apply]')?.focus();
    }
  });

  drawSide();
  reveal(view);
  // Back from Google: what was typed returns and the search runs again. Nothing is changed by itself.
  const draft = readDraft('people', me.user.public_id);
  if (draft) {
    input.value = draft.q;
    if (draft.q) void search(draft.q).then((done) => {
      if (!done || !byId(draft.open) || byId(draft.open).role) return;
      punish(draft.open, draft.form);
      punishing.decision.refit();
      draw();
      drawSide();
    });
  }
  // Nothing is read again in the background: it would take away what is typed, and each search is logged.
  return { refresh: () => undefined };
}
