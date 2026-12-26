// The panel of the team at #/me/moderation (Phase 11.3), see project-docs/MODERATION_API.md. This file is
// the frame: who may see it, the tabs, the confirmation with Google and the requests. Every section is a
// module moderation-*.js in SECTIONS below:
//   { key, title, admin, paths, open(view, context) }
// `paths` are the words after #/me/moderation/ that lead to it ('' for the address without one). open()
// draws into `view` and returns { refresh() }; `context` is described at viewModeration.
import { call, confirmByGoogle, send } from './auth.js?v=my3rasp4';
import { casesSection } from './moderation-cases.js?v=my3rasp4';
import { announce, failure, sectionKeys, nextTab } from './friends.js?v=my3rasp4';
import { appear, esc, icon, play } from './ui.js?v=my3rasp4';

const SECTIONS = [casesSection];
const ROLE = { admin: ['gold', 'Адміністратор'], moderator: ['', 'Модератор'] };

export function viewModeration(root, { me, signal, onSocialChange, renderAvatar, reveal }) {
  const role = me.staff.role;
  const mine = SECTIONS.filter((section) => !section.admin || role === 'admin');
  const [, , , sub = '', id = ''] = location.hash.split('/');
  const section = mine.find((s) => s.paths.includes(sub)) ?? mine[0];
  const bare = section.bare?.includes(sub);
  root.innerHTML = `<section class="me-stack me-touch friends-panel notices-panel mod-panel" aria-label="Модерація">
    ${bare ? '' : `<div class="me-panel"><div class="me-sec"><h2 id="mod-heading" tabindex="-1">Модерація</h2><span class="tag ${ROLE[role][0]}">${ROLE[role][1]}</span></div>
      <div class="me-seg me-tabs" role="tablist" aria-label="Розділи модерації">${mine.map((s) =>
    `<button id="mod-${s.key}" type="button" role="tab" aria-controls="mod-view" aria-selected="${s === section}" tabindex="${s === section ? 0 : -1}" class="${s === section ? 'on' : ''}" data-mod-tab="${s.key}">${s.title}<span class="count" data-mod-count="${s.key}" hidden></span></button>`).join('')}</div></div>`}
    <div id="mod-view" class="me-stack"${bare ? '' : ` role="tabpanel" aria-labelledby="mod-${section.key}"`}></div>
    <p class="me-feedback friends-feedback" role="status"></p><div class="me-alert" data-friends-alert></div>
  </section>`;
  const shell = root.querySelector('.mod-panel');
  const view = shell.querySelector('#mod-view');
  const feedback = shell.querySelector('.friends-feedback');
  const alert = shell.querySelector('[data-friends-alert]');
  const live = () => !signal.aborted && shell.isConnected;
  let shown = null; // what the section returned, null while the confirmation is asked for

  // The role may have been taken away while the panel was open: then the address is an unknown one.
  async function gone() {
    let still;
    try {
      still = Boolean((await call('/api/auth/me', { signal })).staff);
    } catch {
      return false;
    }
    if (!live() || still) return false;
    await onSocialChange({ afterMutation: true });
    if (live()) root.dispatchEvent(new Event('me-game-change', { bubbles: true }));
    return true;
  }

  // A request under /api/staff/. With `lost` it is a change that goes on when the section is left. An
  // ended session leads to the sign-in page, a lost role away from here ('gone': say nothing).
  async function api(path, method = 'GET', body, lost) {
    try {
      if (lost) return await send('/api/staff/' + path, { method, body, live, lost });
      return await call('/api/staff/' + path, { method, body, signal, withCsrf: method !== 'GET' });
    } catch (error) {
      if (error.message === 'login_required' && live()) location.hash = '#/auth/login';
      if (error.message === 'not_found' && live() && await gone()) throw new Error('gone');
      throw error;
    }
  }

  // Takes the place of the section until Google has confirmed the person.
  function gate() {
    shown = null;
    view.innerHTML = `<section class="me-panel sec-status old" data-mod-gate><div class="reauth old"><span class="r-badge">${icon('lock')}</span><div>
      <h2 tabindex="-1">Підтвердьте вхід через Google</h2>
      <span class="muted small">Тим самим, що був у профілі, коли вам дали роль. Для рішень підтвердження діє 15 хвилин</span></div></div>
      <div class="me-acts"><button class="btn gold" type="button">Підтвердити через Google</button></div></section>`;
    play(view.firstElementChild, appear);
    view.querySelector('h2').focus();
    view.querySelector('button').addEventListener('click', async (event) => {
      const button = event.currentTarget;
      if (button.disabled) return;
      button.disabled = true;
      alert.innerHTML = '';
      try {
        await confirmByGoogle(me.staff.identity_id, me.user.public_id);
      } catch {
        if (!live()) return;
        alert.innerHTML = failure('Не вдалося відкрити Google. Спробуйте ще раз.');
        button.disabled = false;
      }
    });
  }

  // What a section gets: `sub` and `id` are the parts of the address after the panel.
  const context = {
    role, sub, id, me, signal, live, api, gate, renderAvatar, reveal, onSocialChange,
    say: (text) => announce(feedback, text),
    // `text` is markup of our own, nothing of a server goes into it unescaped.
    fail: (text) => { alert.innerHTML = text ? failure(text) : ''; },
    count: (key, number) => {
      const badge = shell.querySelector(`[data-mod-count="${key}"]`);
      if (!badge) return;
      badge.hidden = !number;
      badge.textContent = number;
    },
  };

  shell.addEventListener('keydown', (event) => {
    sectionKeys(event);
    const tab = event.target.closest('[data-mod-tab]');
    const next = tab && nextTab(event.key, mine.findIndex((s) => s.key === tab.dataset.modTab), mine.length);
    if (next === undefined || next === null) return;
    event.preventDefault();
    shell.querySelector(`[data-mod-tab="${mine[next].key}"]`).click();
  });
  shell.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-mod-tab]');
    if (tab) location.hash = `#/me/moderation${tab.dataset.modTab === mine[0].key ? '' : '/' + tab.dataset.modTab}`;
  });

  root.refreshFriends = () => {
    if (!live()) return;
    void onSocialChange();
    return shown?.refresh();
  };
  signal.addEventListener('abort', () => { delete root.refreshFriends; }, { once: true });
  reveal(root);
  if (!me.staff.open) return gate();
  shown = section.open(view, context);
}
