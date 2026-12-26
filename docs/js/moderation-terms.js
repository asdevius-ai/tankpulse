// Words about a sanction and its appeal, the same for the person («Від модерації» and #/suspended) and for
// the team. `s` is a sanction of project-docs/MODERATION_API.md.
import { RULES } from './rules.js?v=my3u5p0i';
import { esc, fmtDate, fmtTime } from './ui.js?v=my3u5p0i';

export const APPEAL_MAX = 1000;
const STEPS = ['Уперше', 'Удруге', 'Утретє'];
// Its answers go into markup: nothing but a number gets there.
export const stepWord = (n) => STEPS[n - 1] ?? `Уже ${Number(n)}-й раз`;
export const ruleName = (n) => RULES.find((r) => r.n === n)?.name ?? 'Інше';
export const day = (at) => esc(fmtDate(at).replaceAll(' ', '\u00a0'));
export const ruleLink = (s) => `<a class="link-b mod-rule" href="#/rules/${Number(s.rule)}">Правило ${Number(s.rule)}. ${esc(ruleName(s.rule))}</a>`;
// Until when a suspension lasts, to the minute.
export const untilWords = (s) => (s.ends_at === null ? 'Без строку' : `До ${fmtDate(s.ends_at)}, ${fmtTime(s.ends_at).split(', ').at(-1)}`);

const ANSWER = { kept: 'покарання лишено', lifted: 'покарання знято' };

// What has become of an appeal, or why there is none.
export function appealHtml(s) {
  if (s.final) return '<p class="muted small">Рішення адміністратора остаточне, оскаржити його не можна</p>';
  if (!s.appeal) return '';
  if (s.appeal.answer) return `<p class="small">Відповідь на оскарження ${day(s.appeal.answered_at)}: <b>${ANSWER[s.appeal.answer] ?? ''}</b></p>`;
  return `<p class="muted small">Оскарження надіслано ${day(s.appeal.created_at)}, чекає відповіді адміністратора</p>`;
}

export const appealFormHtml = (code, { title = '', cancel = true, text = '' } = {}) => `<form class="me-form" data-appeal-form="${esc(code)}">${title ? `<h2>${title}</h2>` : ''}
  <label class="me-lab">Чому рішення помилкове<span class="small">до ${APPEAL_MAX} символів, один раз. Відповідає адміністратор</span><textarea name="text" rows="4" maxlength="${APPEAL_MAX}" required>${esc(text)}</textarea><em class="me-count">${text.length}/${APPEAL_MAX}</em></label>
  <div class="me-form-foot"><button class="btn gold" type="submit">Надіслати оскарження</button>${cancel ? '<button class="btn" type="button" data-appeal-cancel>Скасувати</button>' : ''}</div></form>`;

export function countAppeal({ target }) {
  const counter = target.parentElement.querySelector('.me-count');
  if (counter) counter.textContent = `${target.value.length}/${APPEAL_MAX}`;
}

export const APPEAL_LOST = 'Не вдалося підтвердити, чи оскарження надіслано.';
// A refusal that ends the matter: the form has nothing more to do.
export const appealOver = (problem) => problem === 'decision_final' || problem === 'appeal_closed';
export const appealProblem = (problem) => ({
  decision_final: 'Це рішення адміністратора, його не оскаржують.', appeal_closed: 'Оскаржити це вже не можна.',
  rate_limited: 'Забагато спроб. Спробуйте пізніше.', unavailable: `${APPEAL_LOST} Спробуйте ще раз.`,
}[problem] ?? 'Не вдалося надіслати оскарження. Спробуйте ще раз.');
