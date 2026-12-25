// The way out of the letters at #/unsubscribe/<token> (Phase 08.5 and 08.6), with no sign-in. The
// token only turns letters off. It is sent in the body, never in an address, and leaves the address
// bar once the work is done. The page never says whose it is.
import { authPage, call } from './auth.js?v=my340j2j';

const TOKEN = /^(?:[0-9a-f]{64}|i1\.[0-9a-f]{64}\.[A-Za-z0-9_-]{43})$/;
const TITLE = 'Листи TankPulse';
const TEXTS = {
  notices: {
    question: 'Вимкнути листи зі сповіщеннями?', button: 'Вимкнути листи',
    // A token of nobody answers the same, so this claims only what holds for a real one.
    done: 'Готово. Якщо це посилання з нашого листа, листів зі сповіщеннями більше не буде. Сповіщення на сайті лишаються.',
  },
  invitations: {
    question: 'Більше не надсилати запрошень на цю адресу?', button: 'Не надсилати',
    done: 'Готово. Запрошень на цю адресу більше не буде.',
  },
};
const PROBLEMS = {
  rate_limited: 'Забагато спроб. Спробуйте пізніше.',
  // The answer may be all that got lost, and a repeat changes nothing that is done already.
  unavailable: 'Не вдалося підтвердити, чи спрацювало. Натисніть ще раз пізніше: повторювати безпечно.',
};

export function viewUnsubscribe(app, token) {
  const text = token.startsWith('i1.') ? TEXTS.invitations : TEXTS.notices;
  const bad = () => {
    const settings = text === TEXTS.invitations ? '' : ' або вимкніть листи в <a href="#/me/settings">налаштуваннях</a>';
    // .note is a flex row: without the span the link becomes a column of its own.
    app.innerHTML = authPage(TITLE, `<p class="note" role="alert"><span>Посилання недійсне або скопійоване не повністю. Відкрийте його з листа ще раз${settings}.</span></p>`);
  };
  // No token at all: a reload or a way back after «Готово», nothing is broken.
  if (!token) {
    app.innerHTML = authPage(TITLE, '<p class="note">Щоб відписатися, відкрийте посилання з листа.</p>');
    return;
  }
  if (!TOKEN.test(token)) return bad();
  app.innerHTML = authPage(TITLE, `<form class="auth-touch"><p>${text.question}</p>
    <button type="submit">${text.button}</button><p class="muted">Входити не потрібно.</p><p class="note" role="status"></p></form>`);
  const form = app.querySelector('form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button');
    const note = form.querySelector('.note');
    // A disabled button loses the focus.
    const held = document.activeElement === button;
    button.disabled = true;
    note.textContent = 'Зачекайте…';
    try {
      await call('/api/mail/unsubscribe', { method: 'POST', body: { t: token } });
    } catch (error) {
      if (!form.isConnected) return;
      if (error.message === 'invalid_token') return bad();
      note.textContent = PROBLEMS[error.message] || PROBLEMS.unavailable;
      button.disabled = false;
      if (held) button.focus();
      return;
    }
    // The person may have gone elsewhere meanwhile: their address bar stays theirs.
    if (!form.isConnected) return;
    history.replaceState(null, '', '#/unsubscribe');
    app.innerHTML = authPage(TITLE, `<p class="note" role="status" tabindex="-1">${text.done}</p>`);
    app.querySelector('.note').focus();
  });
}
