// Notifications (Phase 08.2): the screen behind the bell at #/me/notifications and the card of
// «Налаштування». The rows, their buttons and their motion are those of friends.js.
import { UNCONFIRMED, UNSENT, authConfig, canAddEmail, markNotificationsRead, readOwn, send, syncSession } from './auth.js?v=my4c4f3d';
import {
  actOn, actsHtml, announce, apiFor, askInPlace, cardName, destructive, failure, friendHref, loading, moveRows, restoreActs, rowClick, sectionKeys,
  settleGone,
} from './friends.js?v=my4c4f3d';
import { moderationCard } from './moderation-mine.js?v=my4c4f3d';
import { openReport } from './report.js?v=my4c4f3d';
import { appear, emptyHtml, esc, fmtDate, icon, play } from './ui.js?v=my4c4f3d';

export const TEXT = {
  friend_request: 'Хоче додати вас у друзі',
  friend_accepted: 'Ваш запит у друзі прийнято',
  invite_joined: 'Тут за вашим запрошенням, хоче додати вас у друзі',
};
const keyOf = ({ kind, person }) => `${kind}:${person.public_id}`;

export function viewNotifications(root, { signal, onSocialChange, renderAvatar, reveal }) {
  root.innerHTML = `<section class="me-stack me-touch friends-panel notices-panel" aria-labelledby="notices-heading">
    <div class="me-panel"><div class="me-sec"><h2 id="notices-heading" tabindex="-1">Сповіщення</h2><a class="btn" href="#/me/settings">${icon('gear')}Налаштувати</a></div>
      <div data-notices-list></div>
      <p class="me-note">${icon('clock')}<span>Сповіщення зберігаються 90 днів. Неактуальні зникають самі</span></p></div>
    <p class="me-feedback friends-feedback" role="status"></p><div class="me-alert" data-friends-alert></div>
  </section>`;
  const shell = root.querySelector('.notices-panel');
  const target = shell.querySelector('[data-notices-list]');
  const feedback = shell.querySelector('.friends-feedback');
  const alert = shell.querySelector('[data-friends-alert]');
  const live = () => !signal.aborted && shell.isConnected;
  const api = apiFor(signal, live);
  const sanctions = authConfig()?.moderation ? moderationCard(shell.firstElementChild, {
    api, live, onSocialChange, say: (text) => announce(feedback, text), alert: (text) => { alert.innerHTML = text ? failure(text) : ''; },
  }) : null;
  const fresh = new Set(); // shown as new during this visit: the label stays until the person leaves
  let items = [];
  let drawn = null; // keys of the rows on screen, null while there is a skeleton or an error instead
  let shown = ''; // their markup
  let version = 0; // a reading that began before a newer one or before an action is too old
  let busy = false;

  const interacting = () => Boolean(target.querySelector('[data-friends-confirm], .me-menu[open]'));
  const focus = (selector) => {
    const element = shell.querySelector(selector);
    element?.focus();
    return document.activeElement === element;
  };
  const setBusy = (value) => {
    busy = value;
    shell.querySelectorAll('button').forEach((button) => { button.disabled = value; });
  };

  function rowHtml(item, index) {
    const { kind, person, at } = item;
    const name = cardName(person);
    const text = `<b>${esc(name)}</b><p class="muted small">${TEXT[kind]} · ${esc(fmtDate(at).replaceAll(' ', '\u00a0'))}</p>`;
    const who = person.relation === 'friend' ? `<a class="me-who" href="${friendHref(person)}">${text}</a>` : `<div class="me-who">${text}</div>`;
    const acts = person.relation === 'incoming' ? actsHtml('incoming', name) : '';
    return `<li class="friends-person" data-friends-row="${index}" tabindex="-1">${renderAvatar(person)}${who}${fresh.has(keyOf(item)) ? '<span class="tag gold">Нове</span>' : ''}${acts ? `<div class="me-acts">${acts}</div>` : ''}</li>`;
  }
  const listHtml = (list) => (list.length ? `<ul class="rows">${list.map(rowHtml).join('')}</ul>`
    : emptyHtml('bell', 'Сповіщень немає', 'Тут з’являються запити в друзі, відповіді на ваші запити й гравці, які прийшли за вашим запрошенням'));

  // Only what is on the screen of a visible page counts as seen. After a return the section stays
  // concealed, inert, until the session is checked (app.js).
  function mark() {
    const unseen = items.filter((item) => item.unread).map(({ kind, person, at }) => ({ kind, id: person.public_id, at }));
    if (unseen.length && !document.hidden && !shell.closest('[inert]')) void markNotificationsRead(unseen);
  }

  async function load({ quiet = false, focusIndex } = {}) {
    const asked = ++version;
    if (!quiet) {
      drawn = null;
      target.innerHTML = loading('Завантажуємо сповіщення…');
    }
    // A background refresh never redraws a row the person is acting on.
    const yields = () => quiet && focusIndex == null && (busy || interacting());
    try {
      const answer = await api('notifications');
      if (!live() || asked !== version || yields()) return;
      const next = answer.items.filter((item) => TEXT[item.kind]);
      for (const item of next) if (item.unread) fresh.add(keyOf(item));
      const html = listHtml(next);
      items = next;
      if (!drawn || focusIndex != null || html !== shown) {
        const row = document.activeElement?.closest('[data-friends-row]');
        const held = row && target.contains(row) ? drawn?.[row.dataset.friendsRow] : null;
        const before = drawn;
        drawn = next.map(keyOf);
        shown = html;
        moveRows(shell, target, before, drawn, () => { target.innerHTML = html; });
        const wanted = focusIndex ?? (held == null ? null : drawn.indexOf(held));
        if (wanted != null) focus(`[data-friends-row="${wanted}"]`) || focus('#notices-heading');
      }
      mark();
    } catch {
      if (!live() || asked !== version || yields()) return;
      const changed = !quiet || drawn;
      items = [];
      drawn = null;
      target.innerHTML = failure('Не вдалося завантажити сповіщення', 'list');
      if (changed) play(target.firstElementChild, appear);
      if (focusIndex != null) focus('[data-friends-retry="list"]');
    }
  }

  async function change(action, index) {
    const item = items[index];
    alert.innerHTML = '';
    announce(feedback);
    version++;
    setBusy(true);
    const outcome = await actOn(api, action, encodeURIComponent(item.person.public_id));
    if (!live()) return;
    if (outcome.problem) {
      alert.innerHTML = failure(outcome.problem);
      const problem = alert.firstElementChild;
      setBusy(false);
      if (destructive[action]) restoreActs(target, index, listHtml(items));
      else focus(`[data-friends-row="${index}"] [data-friends-action="${action}"]`) || focus(`[data-friends-row="${index}"]`);
      if (outcome.unsure) {
        void onSocialChange({ afterMutation: true });
        await load({ quiet: true });
        // The list no longer has the row: done, or something else happened meanwhile.
        if (live() && !busy && drawn && !drawn.includes(keyOf(item))) await settleGone(api, action, item.person.public_id, problem, feedback);
      }
      return;
    }
    announce(feedback, outcome.notice);
    // Counters refresh on their own: the screen must not stay locked while they load.
    void onSocialChange({ afterMutation: true });
    try {
      await load({ quiet: true, focusIndex: index });
    } finally {
      if (live()) setBusy(false);
    }
  }

  function report(button, person) {
    openReport({
      from: button, api, live, to: person.public_id, name: person.name || '',
      block: () => {
        const now = items.findIndex((item) => item.person.public_id === person.public_id && item.person.relation === 'incoming');
        const acts = target.querySelector(`[data-friends-row="${now}"] .me-acts`);
        if (busy || !acts) return announce(feedback, 'Список змінився. Заблокувати можна в «Друзях»');
        askInPlace(acts, 'block', cardName(items[now].person));
      },
      say: (text, failed) => (failed ? (alert.innerHTML = failure(text)) : announce(feedback, text)),
      fallback: () => shell.querySelector('#notices-heading'),
    });
  }

  shell.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || busy || button.closest('.mod-mine')) return;
    if (button.dataset.friendsRetry) return void load({ focusIndex: 0 });
    const row = button.closest('[data-friends-row]');
    if (!row) return;
    const index = Number(row.dataset.friendsRow);
    if ('reportOpen' in button.dataset) return report(button, items[index].person);
    rowClick(event, button, cardName(items[index].person), () => restoreActs(target, index, listHtml(items)), (action) => void change(action, index));
  });
  shell.addEventListener('keydown', sectionKeys);

  const refresh = () => {
    if (!live() || busy) return;
    void onSocialChange();
    void sanctions?.load({ quiet: true });
    // An open menu or question keeps the list as it is; what it shows is seen now.
    if (interacting()) return mark();
    return load({ quiet: true });
  };
  root.refreshFriends = refresh;
  signal.addEventListener('abort', () => {
    if (root.refreshFriends === refresh) delete root.refreshFriends;
  }, { once: true });
  reveal(root);
  void sanctions?.load();
  void load();
}

// --------------------------------------------------------------------- settings

const KINDS = [
  ['requests', 'Запити в друзі', 'Хтось хоче додати вас у друзі'], ['accepted', 'Прийняті запити', 'Ваш запит у друзі прийнято'],
  ['joined', 'Запрошені гравці', 'Хтось прийшов за вашим запрошенням і надіслав запит'],
];
const LEVELS = { off: 'Ні', site: 'На сайті', mail: 'І листом' };
const lost = 'Не вдалося підтвердити зміну сповіщень. Відкрийте «Налаштування» і перевірте.';
const DROPPED = 'Незбережений вибір «І листом» скасовано: листи зараз недоступні.';
const why = (error) => ({
  email_unavailable: 'Листів зараз не надсилаємо.', email_required: 'Для листів потрібна пошта в профілі.',
  rate_limited: 'Забагато спроб, спробуйте пізніше.',
})[error.message] ?? 'Спробуйте ще раз.';

function hintHtml(values) {
  if (values.mail === 'ready') return 'Лист приходить на пошту, якою ви входите. У ньому лише посилання на сайт, без імен. Відписатися можна з самого листа.';
  if (values.mail === 'no_address') {
    return `Для листів потрібна пошта в профілі. ${canAddEmail() ? 'Її додають у розділі <a href="#/me/security">«Безпека»</a>' : 'Додати пошту поки не можна'}. Сповіщення на сайті працюють і без неї.`;
  }
  return KINDS.some(([kind]) => values[kind] === 'mail')
    ? 'Листів поки не надсилаємо. Ваш вибір «І листом» збережено, а сповіщення поки є лише на сайті.'
    : 'Листів поки не надсилаємо. Сповіщення є лише на сайті.';
}

// The card «Сповіщення». As in the privacy form, only the rows the person has touched are sent, and all
// of them: what the form knows may be old. Returns `read`, which takes the newest levels from the server.
export function noticeSettings(form, { signal, onSocialChange }) {
  const live = () => !signal.aborted && form.isConnected;
  const api = apiFor(signal, live);
  const touched = new Set();
  let known = null; // what the server said last, null while there is no form
  let version = 0; // a reading that began before a newer one or before a save is too old
  let saving = false;
  const head = '<div class="me-sec"><h2 id="notices-title">Сповіщення</h2></div>';
  const chosen = (kind) => form.querySelector(`input[name="${kind}"]:checked`)?.value;
  const news = () => `Налаштування тим часом змінилися, показано нові.${touched.size ? ' Ваші незбережені зміни лишилися.' : ''}`;

  const again = () => readOwn(() => api('notifications/settings'));
  const joined = (...parts) => parts.filter(Boolean).join(' ');
  // Touched rows that differ from what the server has.
  const differs = (values) => [...touched].some((kind) => chosen(kind) !== values[kind]);

  // Takes over what the server says, except in rows touched and not saved. `moved`: a level is other than
  // the form knew it; those of `sent` were changed by the person just now. `dropped`: an unsaved choice is
  // not offered any more.
  function show(values, sent = {}) {
    let dropped = false;
    const moved = Boolean(known) && KINDS.some(([kind]) => known[kind] !== values[kind] && !(kind in sent));
    known = values;
    for (const [kind] of KINDS) {
      const value = touched.has(kind) ? chosen(kind) : values[kind];
      // Letters are offered when they work, and where they are already chosen.
      const offered = ['off', 'site', ...(values.mail === 'ready' || values[kind] === 'mail' ? ['mail'] : [])];
      const group = form.querySelector(`[data-of="${kind}"]`);
      if ([...group.querySelectorAll('input')].map((input) => input.value).join() !== offered.join()) {
        const held = group.contains(document.activeElement);
        group.innerHTML = offered.map((level) => `<label><input type="radio" name="${kind}" value="${level}">${LEVELS[level]}</label>`).join('');
        if (held) group.querySelector('input').focus({ preventScroll: true });
      }
      // A choice that is no longer offered gives way to the stored one.
      if (!offered.includes(value) && touched.delete(kind)) dropped = true;
      const level = offered.includes(value) ? value : values[kind];
      for (const input of group.querySelectorAll('input')) input.checked = input.value === level;
    }
    form.querySelector('[data-hint]').innerHTML = hintHtml(values);
    return { moved, dropped };
  }

  function draw(values) {
    form.innerHTML = `${head}<div class="me-priv">${KINDS.map(([kind, title, small]) => `<div class="me-priv-row"><div><b>${title}</b><small>${small}</small></div>
      <div class="me-seg" role="radiogroup" data-of="${kind}" aria-label="${title}"></div></div>`).join('')}</div>
      <p class="me-note">${icon('mail')}<span data-hint></span></p>
      <div class="me-form-foot"><button class="btn gold" type="submit">Зберегти сповіщення</button><span class="me-status-line" role="status"></span></div>`;
    show(values);
  }

  async function read(retry = false) {
    if (saving || !live()) return;
    const asked = ++version;
    if (!known) form.innerHTML = head + loading('Завантажуємо сповіщення…');
    let values;
    try {
      values = await (known || retry ? again() : api('notifications/settings'));
    } catch {
      if (!live() || asked !== version || known) return;
      form.innerHTML = head + failure('Не вдалося завантажити налаштування сповіщень', 'notices');
      if (retry) form.querySelector('button').focus();
      return;
    }
    if (!live() || asked !== version) return;
    if (!known) {
      draw(values);
      play(form.querySelector('.me-priv'), appear);
      if (retry) form.querySelector('input:checked').focus();
    } else {
      const { moved, dropped } = show(values);
      if (moved || dropped) form.querySelector('[role=status]').textContent = joined(moved && news(), dropped && DROPPED);
    }
  }

  // Sends the rows touched and tells what came of it. Without an answer the levels are read again: they
  // may have been saved.
  async function save() {
    const sent = Object.fromEntries([...touched].map((kind) => [kind, chosen(kind)]));
    const some = touched.size > 0;
    version++;
    saving = true;
    let answer;
    let failure = null;
    try {
      answer = some ? await send('/api/me/notifications/settings', { method: 'PATCH', body: sent, live, lost })
        : await again();
    } catch (error) {
      if (!some) throw error;
      // The session may belong to somebody else now: their levels must not be read into this form. The
      // check of the session draws the page anew if so.
      if (error.message === 'forbidden') {
        await syncSession();
        return 'Не вдалося зберегти. Оновіть сторінку.';
      }
      answer = await again().catch(() => null);
      if (!answer) {
        return error.message === 'unavailable' ? UNCONFIRMED : `Не вдалося зберегти. ${why(error)}`;
      }
      if (Object.entries(sent).some(([kind, level]) => answer[kind] !== level)) failure = error;
    } finally {
      saving = false;
      // A kind switched off or on moves requests between the two numbers.
      if (some) void onSocialChange({ afterMutation: true });
    }
    if (!live()) return '';
    // The person may have gone on choosing meanwhile.
    if (!failure) for (const kind in sent) if (chosen(kind) === sent[kind]) touched.delete(kind);
    const { moved, dropped } = show(answer, failure ? {} : sent);
    // A refusal of letters says itself why the choice of them has gone.
    if (failure) {
      const refused = ['email_unavailable', 'email_required'].includes(failure.message);
      return joined('Не вдалося зберегти.', why(failure), moved && news(), dropped && !refused && DROPPED);
    }
    const told = joined(moved && news(), dropped && DROPPED);
    if (!some) return told || 'Змін немає.';
    return joined('Зміни збережено.', differs(answer) && UNSENT, told);
  }

  form.addEventListener('change', ({ target }) => {
    touched.add(target.name);
    // Back to a stored «І листом» while letters are off: there is nothing to send, the server would refuse it.
    if (target.value === 'mail' && known.mail !== 'ready' && known[target.name] === 'mail') touched.delete(target.name);
  });
  form.addEventListener('click', (event) => {
    if (event.target.closest('[data-friends-retry]')) void read(true);
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type=submit]');
    const status = form.querySelector('[role=status]');
    // A disabled button loses the focus.
    const held = document.activeElement === button;
    button.disabled = true;
    status.textContent = '';
    try {
      status.textContent = await save();
    } catch {
      status.textContent = 'Не вдалося зберегти. Спробуйте ще раз.';
    } finally {
      button.disabled = false;
      if (held && document.activeElement === document.body) button.focus({ preventScroll: true });
    }
  });
  void read();
  return { read, unsaved: () => Boolean(known) && differs(known) };
}
