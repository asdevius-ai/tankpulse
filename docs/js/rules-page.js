// The page «Правила» at #/rules (Phase 11.2), open to everybody: it asks the server nothing. The words are
// those of project-docs/MODERATION_RULES.md, the table comes from rules.js. #/rules/<n> marks rule n.
import { reveal } from './profile.js?v=my4brhta';
import { RULES } from './rules.js?v=my4brhta';

const COLUMNS = ['№', 'Правило', 'Що саме', 'Уперше', 'Удруге', 'Утретє'];
const MAIN = [
  '<strong>Рішення адміністратора остаточне й не обговорюється.</strong> Він може покарати м’якше чи суворіше, ніж у таблиці, і сам вирішує випадки, яких тут немає.',
  'Рішення модератора можна оскаржити один раз. Відповідь адміністратора остаточна.',
  'Рахується лише те, що сталося на TankPulse: ім’я, опис, запити в друзі, запрошення, скарги, спроби зламати сайт. Чат, бої та поведінка в самій грі — справа Wargaming.',
  'Повторення рахується окремо за кожним правилом. Через рік порушення забувається.',
  'Якщо порушено кілька правил одразу, діє найсуворіше покарання.',
];
const ALLOWED = [
  'Слабка статистика, низький WN8, програні бої.',
  'Відмова дружити, видалення з друзів, блокування.',
  'Ім’я, яке просто не подобається.',
  'Сварка чи образа в чаті гри.',
  'Другий профіль, якщо він нікому не шкодить і не обходить блокування.',
];
const DECIDING = [
  'Модератор обирає номер правила. Без номера покарати не можна.',
  'Сайт сам показує покарання з таблиці з урахуванням минулих порушень.',
  'Модератор застосовує його або м’якше. Суворіше — лише адміністратор.',
  'Блокувати довше ніж на 7 днів може лише адміністратор. Модератор блокує на 7 днів і передає справу.',
  'Доказу немає або випадок не підходить під жодне правило — модератор відхиляє скаргу чи передає адміністратору.',
  'Людина бачить номер правила, причину і строк. Хто поскаржився, не бачить ніхто, навіть адміністратор.',
];

const card = (title, html) => `<section class="me-panel"><div class="me-sec"><h2>${title}</h2></div>${html}</section>`;
const list = (tag, items) => `<${tag}>${items.map((item) => `<li>${item}</li>`).join('')}</${tag}>`;
const row = (rule) => `<tr id="rule-${rule.n}" tabindex="-1"><td><a class="rules-n" href="#/rules/${rule.n}" aria-label="Правило ${rule.n}">${rule.n}</a></td>
  <th scope="row">${rule.name}</th><td>${rule.what}</td>${rule.words.map((words, i) => `<td data-label="${COLUMNS[3 + i]}"${words === '—' ? ' class="none"' : ''}>${words}</td>`).join('')}</tr>`;

function mark(page, number) {
  page.querySelector('tr.on')?.classList.remove('on');
  page.querySelector('tr[aria-current]')?.removeAttribute('aria-current');
  const target = /^\d+$/.test(number ?? '') && page.querySelector('#rule-' + number);
  if (!target) return;
  target.classList.add('on');
  target.setAttribute('aria-current', 'true');
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'center' });
}

export function viewRules(app, number) {
  let page = app.querySelector('.rules-page');
  if (!page) {
    page = document.createElement('div');
    page.className = 'me-view rules-page';
    page.innerHTML = `<div class="page-head rise"><div><h1>Правила TankPulse</h1></div></div>
      <div class="me-stack me-touch">
        ${card('Головне', list('ol', MAIN))}
        ${card('Що заборонено', `<div class="me-table"><table><thead><tr>${COLUMNS.map((name) => `<th scope="col">${name}</th>`).join('')}</tr></thead>
          <tbody>${RULES.map(row).join('')}</tbody></table></div>`)}
        ${card('Що не є порушенням', list('ul', ALLOWED))}
        ${card('Як приймають рішення', list('ol', DECIDING))}
      </div>`;
    app.replaceChildren(page);
    reveal(page);
  }
  mark(page, number);
}
