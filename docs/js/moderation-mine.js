// The card «Від модерації» on #/me/notifications (Phase 11.3): the person's own sanctions, their appeals
// and the date until which reports are off. See GET /api/me/moderation in project-docs/MODERATION_API.md.
import { send } from './auth.js?v=my3rasp4';
import { failure } from './friends.js?v=my3rasp4';
import { RULES } from './rules.js?v=my3rasp4';
import { appear, esc, fmtDate, icon, play } from './ui.js?v=my3rasp4';

const APPEAL_MAX = 1000;
const TITLE = { warning: 'Попередження', name: 'Ім’я прибрано', bio: 'Опис прибрано', social: 'Запити в друзі обмежено', suspension: 'Профіль був заблокований' };
const GLYPH = { warning: 'alert', name: 'user', bio: 'list', social: 'users', suspension: 'lock' };
const STEPS = ['Уперше', 'Удруге', 'Утретє'];
const ANSWER = { kept: 'покарання лишено', lifted: 'покарання знято' };
const PROBLEMS = {
  decision_final: 'Це рішення адміністратора, його не оскаржують.', appeal_closed: 'Оскаржити це вже не можна.',
  rate_limited: 'Забагато спроб. Спробуйте пізніше.',
  unavailable: 'Не вдалося підтвердити, чи оскарження надіслано. Спробуйте ще раз.',
};
const day = (at) => esc(fmtDate(at).replaceAll(' ', '\u00a0'));

function term(s) {
  if (s.state === 'lifted') return 'Покарання знято';
  if (s.kind === 'warning' || (s.state === 'done' && (s.kind === 'name' || s.kind === 'bio'))) return '';
  if (s.state === 'expired' || s.state === 'done') return s.ends_at === null ? '' : `Строк минув ${day(s.ends_at)}`;
  if (s.kind === 'name') return s.ends_at === null ? 'Задати нове ім’я не можна' : `Нове ім’я можна задати з ${day(s.ends_at)}`;
  if (s.kind === 'bio') return s.ends_at === null ? 'Додати новий опис не можна' : `Новий опис можна додати з ${day(s.ends_at)}`;
  return s.ends_at === null ? 'Без обмеження строку' : `Діє до ${day(s.ends_at)}`;
}

function appealHtml(s) {
  if (s.final) return '<p class="muted small">Рішення адміністратора остаточне, оскаржити його не можна</p>';
  if (!s.appeal) return '';
  if (s.appeal.answer) return `<p class="small">Відповідь на оскарження ${day(s.appeal.answered_at)}: <b>${ANSWER[s.appeal.answer] ?? ''}</b></p>`;
  return `<p class="muted small">Оскарження надіслано ${day(s.appeal.created_at)}, чекає відповіді адміністратора</p>`;
}

const formHtml = (code) => `<form class="me-form" data-appeal-form="${esc(code)}">
  <label class="me-lab">Чому рішення помилкове<span class="small">до ${APPEAL_MAX} символів, один раз. Відповідає адміністратор</span><textarea name="text" rows="4" maxlength="${APPEAL_MAX}" required></textarea><em class="me-count">0/${APPEAL_MAX}</em></label>
  <div class="me-form-foot"><button class="btn gold" type="submit">Надіслати оскарження</button><button class="btn" type="button" data-appeal-cancel>Скасувати</button></div></form>`;

function rowHtml(s) {
  const rule = RULES.find((r) => r.n === s.rule);
  const step = STEPS[s.step - 1] ?? `${s.step}-й раз`;
  const acts = `${s.seen ? '' : '<button class="btn sm gold" type="button" data-mod-seen>Зрозуміло</button>'}${s.can_appeal ? '<button class="btn sm" type="button" data-mod-appeal>Оскаржити</button>' : ''}`;
  const when = term(s);
  return `<li class="friends-person" data-mod-code="${esc(s.code)}" tabindex="-1"><span class="r-ico" aria-hidden="true">${icon(GLYPH[s.kind] ?? 'info')}</span>
    <div class="me-who"><b>${s.kind === 'suspension' && s.state === 'active' ? 'Профіль заблоковано' : TITLE[s.kind]}</b>
      <p class="small"><a class="link-b mod-rule" href="#/rules/${Number(s.rule)}">Правило ${Number(s.rule)}. ${esc(rule?.name ?? '')}</a></p>
      <p class="muted small">${step} · ${day(s.created_at)}${when ? ` · ${when}` : ''}</p>${appealHtml(s)}</div>
    ${s.seen ? '' : '<span class="tag gold">Нове</span>'}${acts ? `<div class="me-acts">${acts}</div>` : ''}</li>`;
}

// `before` is the card the new one stands above; nothing is drawn while there is nothing to tell.
export function moderationCard(before, { api, live, onSocialChange, say, alert }) {
  let card = null;
  let shown = '';
  let version = 0;
  let busy = false;
  const open = () => card?.querySelector('form');

  function draw(html) {
    if (!html) {
      card?.remove();
      card = null;
      return;
    }
    const first = !card;
    if (first) {
      card = document.createElement('div');
      card.className = 'me-panel mod-mine';
      before.before(card);
      card.addEventListener('click', click);
      card.addEventListener('submit', submit);
      card.addEventListener('input', ({ target }) => {
        const counter = target.parentElement.querySelector('.me-count');
        if (counter) counter.textContent = `${target.value.length}/${APPEAL_MAX}`;
      });
    }
    card.innerHTML = `<div class="me-sec"><h2 tabindex="-1">Від модерації</h2></div>${html}`;
    if (first) play(card, appear);
  }

  async function load({ quiet = false } = {}) {
    // A form with words in it is never drawn over.
    if (quiet && (busy || open())) return;
    const asked = ++version;
    let answer;
    try {
      answer = await api('moderation');
    } catch {
      if (!live() || asked !== version || card) return;
      draw(failure('Не вдалося завантажити рішення модерації', 'moderation'));
      shown = '';
      return;
    }
    if (!live() || asked !== version || (quiet && (busy || open()))) return;
    const off = answer.reports_off_until;
    const html = (off ? `<p class="me-note">${icon('lock')}<span>Скарги вам вимкнено до ${day(off)}: три ваші скарги за рік виявились неправдивими</span></p>` : '')
      + (answer.items.length ? `<ul class="rows">${answer.items.map(rowHtml).join('')}</ul>` : '');
    if (html === shown && card) return;
    shown = html;
    draw(html);
  }

  const row = (code) => card?.querySelector(`[data-mod-code="${code}"]`);
  const focus = (code) => (row(code) ?? card?.querySelector('h2'))?.focus();

  async function click(event) {
    const button = event.target.closest('button');
    if (!button || busy || event.detail > 1) return;
    if (button.dataset.friendsRetry) return void load();
    const item = button.closest('[data-mod-code]');
    if (!item) return;
    const code = item.dataset.modCode;
    if ('modAppeal' in button.dataset) {
      if (open()) return open().querySelector('textarea').focus();
      item.insertAdjacentHTML('beforeend', formHtml(code));
      button.hidden = true;
      play(open(), appear, 200);
      return open().querySelector('textarea').focus();
    }
    if ('appealCancel' in button.dataset) {
      open().remove();
      const again = item.querySelector('[data-mod-appeal]');
      again.hidden = false;
      return again.focus();
    }
    if ('modSeen' in button.dataset) {
      busy = true;
      button.disabled = true;
      alert('');
      try {
        await send(`/api/me/moderation/${encodeURIComponent(code)}/seen`, { method: 'POST', body: {}, live, lost: 'Не вдалося підтвердити позначку.' });
      } catch {
        if (live()) alert('Не вдалося позначити. Спробуйте ще раз.');
        busy = false;
        button.disabled = false;
        return;
      }
      busy = false;
      if (!live()) return;
      void onSocialChange({ afterMutation: true });
      // The words of a form beside stay: only this row changes.
      if (open()) {
        button.remove();
        item.querySelector('.tag.gold')?.remove();
        shown = '';
      } else await load();
      if (live()) focus(code);
    }
  }

  async function submit(event) {
    event.preventDefault();
    const form = event.target;
    const code = form.dataset.appealForm;
    const text = form.elements.text.value.trim();
    if (busy) return;
    if (!text) return form.elements.text.focus();
    busy = true;
    const button = form.querySelector('[type=submit]');
    button.disabled = true;
    alert('');
    let problem = '';
    try {
      await send(`/api/me/moderation/${encodeURIComponent(code)}/appeal`, {
        method: 'POST', body: { text }, live, lost: 'Не вдалося підтвердити, чи оскарження надіслано.',
      });
    } catch (error) {
      problem = error.message;
    }
    busy = false;
    if (!live()) return;
    // A lost answer keeps the words for another try; a refusal that ends the matter takes the form away.
    if (problem && !['decision_final', 'appeal_closed'].includes(problem)) {
      alert(PROBLEMS[problem] ?? 'Не вдалося надіслати оскарження. Спробуйте ще раз.');
      button.disabled = false;
      return button.focus();
    }
    form.remove();
    shown = '';
    if (problem) alert(PROBLEMS[problem]);
    else say('Оскарження надіслано');
    await load();
    if (live()) focus(code);
  }

  return { load };
}
