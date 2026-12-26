// «Оскарження» of the panel (Phase 11.4), for administrators: what waits for an answer, the oldest first.
import { STATE, askHtml, initials, liftWords, note, personName, sanctionText } from './moderation-decision.js?v=my4c4f3d';
import { day, ruleLink, stepWord } from './moderation-terms.js?v=my4c4f3d';
import { failure, loading, moveRows } from './friends.js?v=my4c4f3d';
import { appear, emptyHtml, esc, play } from './ui.js?v=my4c4f3d';

const number = (items, more) => (items.length ? `${items.length}${more ? '+' : ''}` : 0);

export const appealsSection = {
  key: 'appeals', title: 'Оскарження', admin: true, paths: ['appeals'],
  peek: async (api) => {
    const { items, more } = await api('appeals?page=0');
    return number(items, more);
  },
  open,
};

const PROBLEMS = {
  appeal_closed: 'На це оскарження вже відповіли.', not_found: 'Це оскарження вже недоступне.', rate_limited: 'Забагато спроб. Зачекайте хвилину.',
};
const LOST = 'Не вдалося підтвердити, чи відповідь записано. Перевірте список.';

function open(view, { api, live, say, fail, gate, count, renderAvatar, onSocialChange }) {
  view.innerHTML = `<section class="me-panel"><div class="me-sec"><h2 tabindex="-1">Оскарження</h2></div><div data-mod-list></div>
    ${note('info', 'Відповісти можна один раз, відповідь остаточна')}</section>`;
  const panel = view.closest('.mod-panel');
  const list = view.querySelector('[data-mod-list]');
  let items = [];
  let more = false;
  let pages = 1;
  let drawn = null;
  let version = 0;
  let busy = false;
  let asking = null; // { code, outcome }

  const answers = `<div class="me-acts"><button class="btn sm" type="button" data-answer="kept">Залишити покарання</button><button class="btn sm gold" type="button" data-answer="lifted">Зняти покарання</button></div>`;
  const question = (a) => askHtml('Підтвердження відповіді', [...(asking.outcome === 'lifted' ? liftWords(a) : ['Покарання лишиться.']),
    'Відповідь адміністратора остаточна, вдруге оскаржити не можна.']);
  const rowHtml = (a, i) => `<li class="friends-person" data-friends-row="${i}" data-code="${esc(a.code)}" tabindex="-1">${renderAvatar({ avatar: a.avatar, initials: initials(a.name) })}
    <div class="me-who"><b>${esc(personName(a.name))}</b>
      <p class="small">${esc(sanctionText(a))} · ${STATE[a.state] ?? ''}</p>
      <p class="small">${ruleLink(a)}</p>
      <p class="muted small">${stepWord(a.step)} · покарано ${day(a.created_at)} · рішення: ${esc(personName(a.by))} · оскаржено ${day(a.asked_at)}</p>
      <blockquote class="md-quote">${esc(a.text)}</blockquote></div>${asking?.code === a.code ? question(a) : answers}</li>`;

  function draw() {
    const keys = items.map((a) => a.code);
    const html = items.length ? `<ul class="rows">${items.map(rowHtml).join('')}</ul>${more ? '<button class="btn sm" type="button" data-mod-more>Показати ще</button>' : ''}`
      : emptyHtml('check', 'Оскаржень немає', 'Людина може оскаржити рішення модератора один раз');
    const before = drawn;
    drawn = keys;
    moveRows(panel, list, before, keys, () => { list.innerHTML = html; });
  }

  async function load({ quiet = false } = {}) {
    const asked = ++version;
    if (!quiet) {
      drawn = null;
      list.innerHTML = loading('Завантажуємо оскарження…');
    }
    try {
      const next = [];
      let further = false;
      for (let page = 0; page < pages; page++) {
        const answer = await api(`appeals?page=${page}`);
        next.push(...answer.items);
        further = answer.more;
        if (!further) break;
      }
      // A question on the screen is never taken away by the background.
      if (!live() || asked !== version || (quiet && (busy || asking))) return;
      count('appeals', number(next, further));
      if (quiet && drawn && JSON.stringify([next, further]) === JSON.stringify([items, more])) return;
      items = next;
      more = further;
      draw();
    } catch (error) {
      if (!live() || asked !== version || error.message === 'gone') return;
      if (error.message === 'staff_confirm') return gate();
      if (quiet && drawn) return;
      drawn = null;
      list.innerHTML = failure('Не вдалося завантажити оскарження', 'appeals');
      play(list.firstElementChild, appear);
    }
  }

  const row = (code) => list.querySelector(`[data-code="${code}"]`);
  // Only the buttons of one row change.
  function swap(code, html) {
    const acts = row(code)?.querySelector('.me-acts');
    if (!acts) return;
    acts.outerHTML = html;
    play(row(code).querySelector('.me-acts'), appear, 200);
  }
  function stop() {
    const { code, outcome } = asking;
    asking = null;
    swap(code, answers);
    row(code)?.querySelector(`[data-answer="${outcome}"]`)?.focus();
  }

  async function submit() {
    const { code, outcome } = asking;
    const place = items.findIndex((a) => a.code === code);
    busy = true;
    view.querySelectorAll('button').forEach((button) => { button.disabled = true; });
    fail('');
    let problem = '';
    try {
      await api(`appeals/${encodeURIComponent(code)}/decision`, 'POST', { outcome }, LOST);
    } catch (error) {
      problem = error.message;
    }
    if (!live() || problem === 'gone') return;
    if (problem === 'staff_confirm') return gate();
    busy = false;
    asking = null;
    if (problem) fail(PROBLEMS[problem] ?? (problem === 'unavailable' ? LOST : 'Не вдалося записати відповідь. Спробуйте ще раз.'));
    else {
      say(outcome === 'lifted' ? 'Покарання знято' : 'Покарання лишено');
      void onSocialChange({ afterMutation: true });
    }
    // The buttons come back even when the list cannot be read again.
    view.querySelectorAll('button').forEach((button) => { button.disabled = false; });
    swap(code, answers);
    await load({ quiet: true });
    if (!live()) return;
    const next = row(code) ?? list.querySelectorAll('[data-code]')[Math.min(place, items.length - 1)] ?? view.querySelector('h2');
    next?.focus();
  }

  view.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || busy) return;
    if (button.dataset.friendsRetry) return void load();
    if (event.detail > 1) return;
    if ('modMore' in button.dataset) {
      button.disabled = true;
      pages++;
      return void load({ quiet: true });
    }
    if (button.dataset.answer) {
      const code = button.closest('[data-code]').dataset.code;
      if (asking) swap(asking.code, answers);
      asking = { code, outcome: button.dataset.answer };
      swap(code, question(items.find((a) => a.code === code)));
      return row(code).querySelector('[data-mod-yes]').focus();
    }
    if ('modNo' in button.dataset) return stop();
    if ('modYes' in button.dataset) void submit();
  });
  view.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && asking && !busy) stop();
  });

  void load();
  return { refresh: () => (busy || asking ? undefined : load({ quiet: true })) };
}
