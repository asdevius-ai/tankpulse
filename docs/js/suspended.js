// The page of a suspended person at #/suspended (Phase 11.4, project-docs/MODERATION_API.md). Sign-in has
// given a pass instead of a session: half an hour, and it opens only what is shown here. Nothing of the
// profile is asked for, and no name is in the address, the title or a storage.
import { authPage, call, forgetSignedIn } from './auth.js?v=my4c4f3d';
import { appealFormHtml, appealHtml, appealOver, appealProblem, countAppeal, day, ruleLink, stepWord, untilWords } from './moderation-terms.js?v=my4c4f3d';
import { esc, icon } from './ui.js?v=my4c4f3d';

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

const LEAVE = '<div class="auth-touch"><button type="button" class="btn" data-leave>Вийти</button></div>';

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

  let shown = ''; // the code of the sanction on the page

  function show(answer) {
    csrf = answer.csrf;
    shown = answer.sanction?.code ?? '';
    if (answer.ended) {
      kept = { code: '', text: '' };
      page('Блокування закінчилось', `<section class="auth-touch"><p>Тепер можна увійти. Друзі, налаштування та історія боїв на місці</p>${SIGN_IN}</section>${LEAVE}`);
    } else page('Профіль заблоковано', sanctionHtml(answer.sanction) + LEAVE);
  }

  // The pass of this browser is another one by now. Its token is read again. When it leads to another
  // sanction, what was typed is forgotten, the page is drawn anew and the answer is true: nothing is sent.
  async function another() {
    let answer;
    try { answer = await call('/api/suspended'); } catch { return false; /* the next press tells */ }
    if (!live()) return false;
    csrf = answer.csrf;
    if (!answer.ended && answer.sanction.code === shown) return false;
    kept = { code: '', text: '' };
    show(answer);
    const title = root.querySelector('h1, h2');
    title.tabIndex = -1;
    title.focus({ preventScroll: true }); // the button that was pressed is gone
    say(answer.ended ? 'Нічого не надіслано' : 'Тут тепер інше блокування, тому нічого не надіслано');
    return true;
  }

  async function leave(button) {
    if (busy) return;
    busy = true;
    button.disabled = true;
    say('Виходимо…');
    let problem = '';
    try {
      await call('/api/suspended', { method: 'DELETE', token: csrf });
    } catch (error) {
      problem = error.message;
    }
    if (problem === 'forbidden') {
      if (await another()) problem = 'redrawn';
      else {
        try {
          await call('/api/suspended', { method: 'DELETE', token: csrf });
          problem = '';
        } catch (error) {
          problem = error.message;
        }
      }
    }
    busy = false;
    if (!live() || problem === 'redrawn') return;
    // No live pass: there is nothing left to leave.
    if (!problem || problem === 'login_required') {
      kept = { code: '', text: '' };
      location.hash = '#/auth/login';
      return;
    }
    button.disabled = false;
    say('Не вдалося вийти. Спробуйте ще раз.');
    button.focus();
  }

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
    if (live()) show(answer);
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
      await call('/api/suspended/appeal', { method: 'POST', body: { code, text }, token: csrf });
    } catch (error) {
      problem = error.message;
    }
    // Another sign-in has replaced the pass. For the same sanction the words stay.
    if (problem === 'forbidden') {
      problem = await another() ? 'redrawn' : 'retry';
    }
    busy = false;
    if (!live() || problem === 'redrawn') return;
    if (problem && !appealOver(problem)) {
      button.disabled = false;
      kept = { code, text: form.elements.text.value };
      if (problem === 'login_required') {
        say('');
        root.querySelector('[data-leave]')?.parentElement.remove(); // no pass is left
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
    const button = event.target.closest('[data-leave]');
    if (button) void leave(button);
  });

  page('Профіль заблоковано', '<p class="muted" role="status">Завантаження…</p>');
  await load();
}
