import { AuthError } from './common.js';

// Email delivery through the Resend HTTP API. Without a verified domain Resend accepts only
// its shared sender and the account owner's address, so staging also keeps an allowlist.
const TEMPLATES = {
  register: ['Підтвердіть адресу для TankPulse',
    'Щоб завершити реєстрацію в TankPulse, відкрийте посилання та встановіть пароль.'],
  link_email: ['Підтвердіть додавання адреси в TankPulse',
    'Щоб додати цю адресу як спосіб входу до свого профілю TankPulse, відкрийте посилання.'],
  reset: ['Відновлення пароля TankPulse',
    'Щоб встановити новий пароль TankPulse, відкрийте посилання. Після зміни всі сесії буде завершено.'],
  exists: ['Вхід до TankPulse',
    'Хтось намагався зареєструвати або додати цю адресу, але вона вже використовується. Увійдіть або відновіть пароль за посиланням.'],
};

const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Signing up, adding an address and recovering a password all wait for a letter. Until letters
// reach everyone (a verified domain), they stay closed unless EMAIL_SIGNUP says otherwise, and the
// refusal is the same for every address. Signing in with an existing password needs no letter.
export const signupOpen = (env) => env.EMAIL_SIGNUP === 'enabled';
export function requireMail(env) {
  if (!signupOpen(env)) throw new AuthError('email_unavailable', 403);
}

export function deliveryAllowed(env, to) {
  if (env.EMAIL_DELIVERY === 'all') return true;
  const list = (env.EMAIL_ALLOWLIST || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return list.includes(to);
}

// The one place that calls Resend. Returns 'sent' or 'failed'. JSON.stringify leaves out an absent
// `headers`, so the sign-in letters stay as they were.
async function deliver(env, { to, subject, text, html, headers, idempotencyKey }) {
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({ from: env.EMAIL_FROM || 'TankPulse <onboarding@resend.dev>', to: [to], subject, text, html, headers }),
    });
    return res.ok ? 'sent' : 'failed';
  } catch {
    return 'failed';
  }
}

// Returns 'sent', 'suppressed' or 'failed'. The caller keeps its response neutral either way.
export async function sendMail(env, { to, kind, link, idempotencyKey }) {
  if (!env.RESEND_API_KEY || !deliveryAllowed(env, to)) return 'suppressed';
  const [subject, intro] = TEMPLATES[kind];
  const expiry = kind === 'exists' ? '' : '\n\nПосилання діє 30 хвилин і працює один раз.';
  const text = `${intro}\n\n${link}${expiry}\n\nЯкщо це були не ви, просто проігноруйте лист.`;
  const html = `<p>${escapeHtml(intro)}</p><p><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`
    + (expiry ? `<p>${escapeHtml(expiry.trim())}</p>` : '')
    + '<p>Якщо це були не ви, просто проігноруйте лист.</p>';
  return deliver(env, { to, subject, text, html, idempotencyKey });
}

// Letters nobody asked for just now: a notification and an invitation (ADR-026, ADR-027). Neither
// names a person or an event, a mailbox may be shared. `stop` is the token of the way out.
const anchor = (link) => `<a href="${escapeHtml(link)}">${escapeHtml(link)}</a>`;
const LETTERS = {
  notice: ['TankPulse: нове сповіщення', ['У вас нове сповіщення.'], 'Не хочете таких листів?', 'Відкрити сповіщення можна, увійшовши на сайт.'],
  invite: ['Запрошення до TankPulse', ['Гравець TankPulse запрошує вас.',
    'TankPulse записує бої World of Tanks (EU), рахує WN8 і показує рейтинг друзів.'],
  'Більше не запрошувати:', 'Якщо ви не чекали цього листа, нічого робити не треба.'],
};
export async function sendLetter(env, { to, kind, link, stop, idempotencyKey }) {
  if (!env.RESEND_API_KEY || !deliveryAllowed(env, to)) return 'suppressed';
  const [subject, intro, refuse, note] = LETTERS[kind];
  // The link in the text keeps the token after #, out of every server log. A mail program posts to
  // the address of the header by itself (RFC 8058).
  const page = `${env.APP_ORIGIN}/#/unsubscribe/${stop}`;
  const text = `${intro.join('\n\n')}\n\n${link}\n\n${note}\n\n${refuse} ${page}`;
  const html = intro.map((line) => `<p>${escapeHtml(line)}</p>`).join('') + `<p>${anchor(link)}</p>`
    + `<p>${escapeHtml(note)}</p><p>${escapeHtml(refuse)} ${anchor(page)}</p>`;
  const headers = {
    'List-Unsubscribe': `<${env.APP_ORIGIN}/api/mail/unsubscribe?t=${stop}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
  return deliver(env, { to, subject, text, html, headers, idempotencyKey });
}
