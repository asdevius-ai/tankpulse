// The page of a suspended person at #/suspended (Phase 11.4, project-docs/MODERATION_API.md). Sign-in has
// given a pass instead of a session: half an hour, and it opens only what is shown here. Nothing of the
// profile is asked for, and no name is in the address, the title or a storage.
import { authPage, call, forgetSignedIn } from './auth.js?v=my3t23py';
import { appealFormHtml, appealHtml, appealOver, appealProblem, countAppeal, day, ruleLink, stepWord, untilWords } from './moderation-terms.js?v=my3t23py';
import { esc, icon } from './ui.js?v=my3t23py';

// The words of an appeal that could not be sent, for the same sanction after another sign-in.
let kept = { code: '', text: '' };

const SIGN_IN = '<a class="btn gold" href="#/auth/login">Увійти</a>';

function sanctionHtml(s) {
  const appeal = s.appeal || s.final ? appealHtml(s) : s.can_appeal ? '' : '<p class="muted small">Оскаржити це вже не можна</p>';
  return `<section class="auth-touch" data-suspension><h2>${esc(untilWords(s))}</h2>
      <p>${ruleLink(s)}</p>
      <p class="muted">За це правило ${stepWord(s.step).toLowerCase()}. Покарання від ${day(s.created_at)}</p>
      <p class="muted">${s.ends_at === null ? '' : 'Коли строк мине, вхід відкриється. '}Ваші друзі, налаштування та історія боїв не видалені. Статистика з Wargaming записується й далі, бої від мода — ні</p></section>
    ${appeal ? `<section class="auth-touch" data-appeal-state tabindex="-1"><h2>Оскарження</h2>${appeal}</section>`
    : appealFormHtml(s.code, { title: 'Оскаржити', cancel: false, text: kept.code === s.code ? kept.text : '' })}`;
}

export async function viewSuspended(app) {
  // The server has ended the session that was here: the header looks signed out.
  forgetSignedIn();
  const root = document.createElement('div');
  root.className = 'suspended-page';
  app.replaceChildren(root);
  const live = () => root.isConnected;
  let csrf = '';
  let busy = false;

  const page = (title, inner) => {
    root.innerHTML = authPage(title, `${inner}<p class="note" role="status" data-said></p>`);
  };
  const say = (text) => {
    const box = root.querySelector('[data-said]');
    if (box) box.textContent = text;
  };

  async function load() {
    let answer;
    try {
      answer = await call('/api/suspended');
    } catch (error) {
      if (!live()) return;
      if (error.message === 'login_required' || error.message === 'not_found') {
        page('Увійдіть ще раз', `<section class="auth-touch"><p>Щоб побачити причину блокування й оскаржити, увійдіть тим самим способом, що й щойно. Ця сторінка працює 30 хвилин після входу</p>${SIGN_IN}</section>`);
      } else {
        page('Профіль заблоковано', `<section class="auth-touch"><p role="alert">${error.message === 'rate_limited' ? 'Забагато спроб. Зачекайте хвилину.' : 'Не вдалося завантажити. Спробуйте ще раз.'}</p>
          <button type="button" data-retry>${icon('refresh')} Спробувати ще раз</button></section>`);
      }
      return;
    }
    if (!live()) return;
    csrf = answer.csrf;
    if (answer.ended) {
      kept = { code: '', text: '' };
      page('Блокування закінчилось', `<section class="auth-touch"><p>Тепер можна увійти. Друзі, налаштування та історія боїв на місці</p>${SIGN_IN}</section>`);
    } else page('Профіль заблоковано', sanctionHtml(answer.sanction));
  }

  async function send(form) {
    const code = form.dataset.appealForm;
    const text = form.elements.text.value.trim();
    if (busy) return;
    if (!text) return form.elements.text.focus();
    busy = true;
    const button = form.querySelector('[type=submit]');
    button.disabled = true;
    say('Надсилаємо…');
    let problem = '';
    try {
      await call('/api/suspended/appeal', { method: 'POST', body: { text }, token: csrf });
    } catch (error) {
      problem = error.message;
    }
    // Another sign-in has replaced the pass: its token is read again, the words stay.
    if (problem === 'forbidden') {
      try { csrf = (await call('/api/suspended')).csrf; } catch { /* the next press tells */ }
      problem = 'retry';
    }
    busy = false;
    if (!live()) return;
    if (problem && !appealOver(problem)) {
      button.disabled = false;
      kept = { code, text: form.elements.text.value };
      if (problem === 'login_required') {
        say('');
        if (!form.querySelector('[data-expired]')) {
          form.insertAdjacentHTML('beforeend', `<div data-expired><p role="alert">Час цієї сторінки минув, оскарження не надіслано. Скопіюйте текст і увійдіть ще раз</p>${SIGN_IN}</div>`);
        }
        return form.querySelector('[data-expired] a').focus();
      }
      say(problem === 'retry' ? 'Не надіслано. Натисніть ще раз.' : appealProblem(problem));
      return button.focus();
    }
    kept = { code: '', text: '' };
    await load();
    if (!live()) return;
    say(problem ? appealProblem(problem) : 'Оскарження надіслано. Відповідь буде на цій сторінці після входу');
    root.querySelector('[data-appeal-state]')?.focus();
  }

  root.addEventListener('input', (event) => {
    countAppeal(event);
    const form = event.target.closest('[data-appeal-form]');
    if (form) kept = { code: form.dataset.appealForm, text: event.target.value };
  });
  root.addEventListener('submit', (event) => {
    event.preventDefault();
    void send(event.target);
  });
  root.addEventListener('click', (event) => {
    if (event.target.closest('[data-retry]')) void load();
  });

  page('Профіль заблоковано', '<p class="muted" role="status">Завантаження…</p>');
  await load();
}
