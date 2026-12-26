// «Поскаржитись» (Phase 11.2): one dialog for every place, see project-docs/MODERATION_API.md. The answer
// never says whether the profile exists or what was decided about it.
import { authConfig } from './auth.js?v=my3u5p0i';
import { OTHER, RULES } from './rules.js?v=my3u5p0i';
import { appear, emptyHtml, esc, fmtDate, icon, play } from './ui.js?v=my3u5p0i';

export const reportsOn = () => authConfig()?.moderation === true;

const MAX = 500;
const REASONS = RULES.filter((r) => !r.automatic);
const ACCEPTED = ['Скаргу прийнято', 'Якщо ваша попередня скарга на цю людину ще розглядається, нова не додається.'];
const UNSURE = 'Не вдалося підтвердити, чи скаргу прийнято. Надіслати ще раз безпечно.';

// Answers that end the form. `blockable`: the person can still be blocked from the place of the report.
const refusal = (error, blockable) => ({
  rate_limited: ['clock', 'На сьогодні досить', `Можна надіслати 5 скарг на добу.${blockable ? ' Заблокувати людину можна будь-коли' : ''}`],
  reports_full: ['clock', 'Сьогодні скарг забагато', `Спробуйте завтра.${blockable ? ' Заблокувати людину можна вже зараз' : ''}`],
  reports_off: ['lock', `Скарги вимкнено${error.until ? ` до ${fmtDate(error.until)}` : ''}`, `Три ваші скарги за рік виявились неправдивими.${blockable ? ' Блокувати людей можна й далі' : ''}`],
  board_changed: ['refresh', 'Рейтинг оновився, відкрийте його знову', 'Скаргу не надіслано'],
}[error.message]);

const problemHtml = (text) => `<div class="me-error">${icon('alert')}<div><p role="alert">${text}</p></div></div>`;
const closeButton = '<button class="btn" type="button" data-report-close>Закрити</button>';

const formHtml = (players) => `<form class="me-form">
  ${players ? `<label class="me-lab">Гравець<select name="who">${players.map(({ label }, i) => `<option value="${i}">${esc(label)}</option>`).join('')}</select></label>` : ''}
  <label class="me-lab">Що сталося<select name="rule" required aria-describedby="report-reason"><option value="" disabled selected>Виберіть причину</option>${REASONS.map((r) =>
    `<option value="${r.n}">${r.n}. ${esc(r.name)}</option>`).join('')}<option value="${OTHER}">Інше</option></select></label>
  <p class="muted small" id="report-reason" hidden></p>
  <label class="me-lab">Подробиці<span class="small" data-report-need>за бажанням, до ${MAX} символів</span><textarea name="text" rows="3" maxlength="${MAX}"></textarea><em class="me-count">0/${MAX}</em></label>
  <p class="me-note">${icon('eye')}<span>Людина не дізнається, хто поскаржився, але після єдиного конфлікту може здогадатися сама. Не пишіть у тексті того, що видасть вас. Модератор бачить текст, але не ваше ім’я. <a class="report-rules" href="#/rules" target="_blank" rel="noopener">Правила</a></span></p>
  <div class="me-form-foot"><button class="btn gold" type="submit">Надіслати скаргу</button><button class="btn" type="button" data-report-close>Скасувати</button></div>
  <div data-report-problem></div></form>`;

// `from` is the button that was pressed, `api` that of the section, `live` whether it is still shown. The
// person is `to`, or one of `players` for the rating, where a row has no id. `name`: null for the rating,
// '' where no name is shown. `block` is given only where the person can be blocked and is not yet.
// `say` tells the outcome when the dialog was closed before it came, `fallback` takes the focus when the
// button is gone, `stale` reads the rating again after it has changed.
export function openReport({ from, api, live, to, players, name, block, say, fallback, stale }) {
  const host = from.closest('.me-view');
  if (!host || host.querySelector('[data-report-dialog]')) return;
  const menu = from.closest('.me-menu');
  const opener = menu ? menu.querySelector('summary') : from;
  if (menu) menu.open = false;
  // The browser gives the focus back to what had it.
  opener.focus({ preventScroll: true });

  const dialog = document.createElement('dialog');
  dialog.className = 'me-dialog me-touch';
  dialog.dataset.reportDialog = '';
  dialog.setAttribute('aria-labelledby', 'report-title');
  const title = name === null ? 'Поскаржитись на ім’я' : name ? `Поскаржитись на «${esc(name)}»` : 'Поскаржитись на профіль';
  dialog.innerHTML = `<h2 id="report-title">${title}</h2>${formHtml(players)}`;
  host.append(dialog);

  const form = dialog.querySelector('form');
  const { rule, text, who } = form.elements;
  const submit = form.querySelector('[type=submit]');
  const problem = form.querySelector('[data-report-problem]');
  let sending = false;

  function check() {
    const chosen = REASONS.find((r) => r.n === Number(rule.value));
    const hint = dialog.querySelector('#report-reason');
    hint.hidden = !chosen;
    hint.textContent = chosen?.short ?? '';
    const needed = rule.value === String(OTHER);
    text.required = needed;
    text.setCustomValidity(needed && text.value && !text.value.trim() ? 'Опишіть, що сталося' : '');
    form.querySelector('[data-report-need]').textContent = `${needed ? 'обов’язково' : 'за бажанням'}, до ${MAX} символів`;
    form.querySelector('.me-count').textContent = `${text.value.length}/${MAX}`;
  }

  // Takes the place of the form. The focus goes to the words, never to a button under a second click.
  function result(glyph, heading, detail, buttons) {
    dialog.querySelector('#report-title').remove();
    form.remove();
    dialog.removeAttribute('aria-labelledby');
    dialog.setAttribute('aria-label', heading);
    dialog.insertAdjacentHTML('beforeend', `<div tabindex="-1" role="status" data-report-result>${emptyHtml(glyph, heading, detail)}</div><div class="me-form-foot">${buttons}</div>`);
    const words = dialog.querySelector('[data-report-result]');
    play(words, appear);
    words.focus();
  }

  async function send(event) {
    event.preventDefault();
    if (sending) return;
    const target = players ? { board: players[who.value].board } : { to };
    sending = true;
    submit.disabled = true;
    problem.innerHTML = '';
    let failed = null;
    try {
      await api('reports', 'POST', { ...target, rule: Number(rule.value), text: text.value.trim() }, UNSURE);
    } catch (error) {
      failed = error;
    }
    sending = false;
    // An ended session has already led to the sign-in page.
    if (!live() || failed?.message === 'login_required') return;
    if (failed?.message === 'board_changed') stale?.();
    const end = failed && refusal(failed, Boolean(block));
    const words = !failed ? ACCEPTED.join('. ') : end ? end[1] : failed.message === 'unavailable' ? UNSURE : 'Не вдалося надіслати скаргу';
    if (!dialog.open) return say(words, Boolean(failed));
    if (!failed) {
      return result('check', ...ACCEPTED.map((line, i) => (i ? `${line} Про рішення ми не повідомляємо` : line)),
        `${block ? '<button class="btn danger-t" type="button" data-report-block>Також заблокувати</button>' : ''}${closeButton}`);
    }
    if (end) return result(...end, closeButton);
    submit.disabled = false;
    problem.innerHTML = problemHtml(words);
    play(problem.firstElementChild, appear, 200);
    submit.focus();
  }

  form.addEventListener('submit', send);
  form.addEventListener('input', check);
  form.addEventListener('change', check);
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.repeat && event.target.closest('button')) event.preventDefault();
  });
  dialog.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || event.detail > 1) return;
    if ('reportClose' in button.dataset) dialog.close();
    else if ('reportBlock' in button.dataset) {
      // Closed first: the question of the block takes the focus after it.
      dialog.close();
      block();
    }
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (document.activeElement !== document.body) return;
    (opener.isConnected ? opener : fallback?.())?.focus({ preventScroll: true });
  }, { once: true });
  dialog.showModal();
}
