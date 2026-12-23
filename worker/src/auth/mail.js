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

// Returns 'sent', 'suppressed' or 'failed'. The caller keeps its response neutral either way.
export async function sendMail(env, { to, kind, link, idempotencyKey }) {
  if (!env.RESEND_API_KEY || !deliveryAllowed(env, to)) return 'suppressed';
  const [subject, intro] = TEMPLATES[kind];
  const expiry = kind === 'exists' ? '' : '\n\nПосилання діє 30 хвилин і працює один раз.';
  const text = `${intro}\n\n${link}${expiry}\n\nЯкщо це були не ви, просто проігноруйте лист.`;
  const html = `<p>${escapeHtml(intro)}</p><p><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`
    + (expiry ? `<p>${escapeHtml(expiry.trim())}</p>` : '')
    + '<p>Якщо це були не ви, просто проігноруйте лист.</p>';
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({ from: env.EMAIL_FROM || 'TankPulse <onboarding@resend.dev>', to: [to], subject, text, html }),
    });
    return res.ok ? 'sent' : 'failed';
  } catch {
    return 'failed';
  }
}
