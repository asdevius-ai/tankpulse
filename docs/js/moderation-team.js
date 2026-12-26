// «Команда» of the panel (Phase 11.4), for administrators: who has a role, and the role of a moderator
// given to a public id or taken away. An administrator is appointed by the owner of the site only.
import { askHtml, initials, note, personName, readDraft, saveDraft } from './moderation-decision.js?v=my4c4f3d';
import { day } from './moderation-terms.js?v=my4c4f3d';
import { failure, loading } from './friends.js?v=my4c4f3d';
import { appear, esc, play } from './ui.js?v=my4c4f3d';

export const teamSection = { key: 'team', title: 'Команда', admin: true, paths: ['team'], open };

const ROLE = { admin: ['gold', 'Адміністратор'], moderator: ['', 'Модератор'] };
const PROBLEMS = {
  not_found: 'Такого профілю немає. Перевірте id: людина бачить його в «Безпеці» свого профілю.',
  bad_request: 'Це не id профілю. Скопіюйте його повністю з «Безпеки» профілю людини.',
  staff_target: 'Цьому профілю роль дати не можна: роль уже є, є чинне покарання або профіль недоступний. Зніміть покарання чи перевірте список.',
  staff_identity: 'У профілі має бути рівно один Google, доданий щонайменше 7 днів тому. Попросіть людину перевірити «Безпеку», лишити один Google і почекати.',
  last_admin: 'Це останній адміністратор, його роль не знімають. Другого адміністратора додає власник сайту.',
  rate_limited: 'Забагато спроб. Зачекайте хвилину.',
};
const LOST = 'Не вдалося підтвердити, чи роль змінено. Перевірте список.';

function open(view, { api, me, live, say, fail, gate, reveal, renderAvatar }) {
  view.innerHTML = `<div class="me-two"><section class="me-panel"><div class="me-sec"><h2 tabindex="-1">Команда</h2><span class="count" data-mod-size></span></div><div data-mod-list></div></section>
    <section class="me-panel"><div class="me-sec"><h2>Додати модератора</h2></div>
      <form class="me-form" novalidate><label class="me-lab" for="mod-add">Id профілю<span class="small">людина копіює його в «Безпеці» свого профілю</span></label>
        <div class="me-join"><input id="mod-add" maxlength="64" autocomplete="off" spellcheck="false"><button class="btn gold" type="submit">Додати</button></div>
        <div data-mod-ask></div></form>
      ${note('shield', 'Панель відкриє лише той Google, який був у профілі під час призначення. Попросіть увімкнути в ньому підтвердження на телефоні: сайт цього не бачить. Адміністратора призначає лише власник сайту, не в цій панелі')}</section></div>`;
  const list = view.querySelector('[data-mod-list]');
  const input = view.querySelector('#mod-add');
  const form = view.querySelector('form');
  const ask = view.querySelector('[data-mod-ask]');
  let items = null;
  let version = 0;
  let busy = false;
  let adding = ''; // the id that waits for a yes
  let removing = ''; // the id whose role waits for a yes

  const rowHtml = (p) => {
    const acts = p.role !== 'moderator' ? ''
      : removing === p.id ? askHtml('Підтвердження зняття ролі', [`${personName(p.name)} більше не відкриє панель, доступ закриється одразу.`])
        : '<div class="me-acts"><button class="btn sm danger-t" type="button" data-remove>Зняти роль</button></div>';
    return `<li class="friends-person" data-member="${esc(p.id)}" tabindex="-1">${renderAvatar({ avatar: p.avatar, initials: initials(p.name) })}
      <div class="me-who"><b>${esc(personName(p.name))}</b><p class="muted small">Роль з ${day(p.granted_at)}${p.granted_by ? ` · призначення: ${esc(p.granted_by)}` : ''}</p></div>
      <span class="tag ${ROLE[p.role]?.[0] ?? ''}">${ROLE[p.role]?.[1] ?? ''}</span>${acts}</li>`;
  };
  function draw() {
    view.querySelector('[data-mod-size]').textContent = items.length;
    list.innerHTML = `<ul class="rows">${items.map(rowHtml).join('')}</ul>`;
  }
  const member = (id) => list.querySelector(`[data-member="${id}"]`);

  const confirmFirst = () => {
    saveDraft('team', me.user.public_id, { id: input.value });
    gate();
  };

  async function load({ quiet = false } = {}) {
    const asked = ++version;
    if (!quiet) list.innerHTML = loading('Завантажуємо команду…');
    try {
      const answer = await api('team');
      if (!live() || asked !== version || (quiet && (busy || removing))) return;
      const same = quiet && JSON.stringify(answer.items) === JSON.stringify(items);
      items = answer.items;
      if (!same) draw();
      if (!quiet) play(list.firstElementChild, appear);
    } catch (error) {
      if (!live() || asked !== version || error.message === 'gone') return;
      // In the background the old list stays: the confirmation must not cover what is typed.
      if (quiet && items) return;
      if (error.message === 'staff_confirm') return confirmFirst();
      list.innerHTML = failure('Не вдалося завантажити команду', 'team');
      play(list.firstElementChild, appear);
    }
  }

  async function change(path, method, body, done) {
    busy = true;
    view.querySelectorAll('button, input').forEach((el) => { el.disabled = true; });
    fail('');
    let problem = '';
    try {
      await api(path, method, body, LOST);
    } catch (error) {
      problem = error.message;
    }
    busy = false;
    if (!live() || problem === 'gone') return false;
    view.querySelectorAll('button, input').forEach((el) => { el.disabled = false; });
    ask.innerHTML = '';
    adding = '';
    removing = '';
    if (problem === 'staff_confirm') {
      confirmFirst();
      return false;
    }
    if (problem) fail(PROBLEMS[problem] ?? (problem === 'unavailable' ? LOST : 'Не вдалося змінити роль. Спробуйте ще раз.'));
    else say(done);
    if (items) draw();
    await load({ quiet: true });
    return live() && !problem;
  }

  function stop() {
    if (adding) {
      adding = '';
      ask.innerHTML = '';
      input.focus();
    } else if (removing) {
      const id = removing;
      removing = '';
      draw();
      member(id)?.querySelector('[data-remove]')?.focus();
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy) return;
    const id = input.value.trim().toLowerCase();
    if (!id) return input.focus();
    fail('');
    removing = '';
    if (items) draw();
    adding = id;
    ask.innerHTML = askHtml('Підтвердження ролі', [`Профіль ${id} отримає роль модератора: бачитиме скарги й зможе карати в межах таблиці правил.`]);
    play(ask.firstElementChild, appear, 200);
    ask.querySelector('[data-mod-yes]').focus();
  });
  input.addEventListener('input', () => {
    if (!adding) return;
    adding = '';
    ask.innerHTML = '';
  });
  view.addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button || busy || button.type === 'submit') return;
    if (button.dataset.friendsRetry) return void load();
    if (event.detail > 1) return;
    const id = button.closest('[data-member]')?.dataset.member;
    if ('remove' in button.dataset) {
      adding = '';
      ask.innerHTML = '';
      removing = id;
      draw();
      play(member(id).querySelector('[data-mod-confirm]'), appear, 200);
      return member(id).querySelector('[data-mod-yes]').focus();
    }
    if ('modNo' in button.dataset) return stop();
    if (!('modYes' in button.dataset)) return;
    if (id) {
      await change(`team/${encodeURIComponent(id)}`, 'DELETE', undefined, 'Роль знято');
      if (live()) (member(id) ?? view.querySelector('h2')).focus();
    } else if (await change('team', 'POST', { id: adding }, 'Модератора додано')) {
      input.value = '';
      input.focus();
    } else if (live()) input.focus();
  });
  view.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !busy) stop();
  });

  input.value = readDraft('team', me.user.public_id)?.id ?? '';
  reveal(view);
  void load();
  return { refresh: () => (busy || removing || !items ? undefined : load({ quiet: true })) };
}
