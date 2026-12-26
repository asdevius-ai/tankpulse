// «Журнал» of the panel (Phase 11.4): every action the triggers of migration 0011 and the server write,
// in words. An administrator reads all but what is about themself, a moderator only the own actions.
import { KIND, daysWord, note, personName } from './moderation-decision.js?v=my3u5p0i';
import { stepWord } from './moderation-terms.js?v=my3u5p0i';
import { failure, loading } from './friends.js?v=my3u5p0i';
import { appear, emptyHtml, esc, fmtClock, fmtDate, play } from './ui.js?v=my3u5p0i';

export const logSection = { key: 'log', title: 'Журнал', admin: false, paths: ['log'], open };

const ROLE = { admin: 'Адміністратор', moderator: 'Модератор' };
const OUTCOME = { dismissed: 'Скарги відхилено', actioned: 'Людину покарано' };
const APPEAL = { kept: 'Покарання лишено', lifted: 'Покарання знято' };
const kind = (value) => KIND[value] ?? '';
const reporter = (n) => (n ? `Скаржник ${n}` : '');
// 'rule 1 step 2 forever', 'rule 4 step 1 604800s' or without a term for what is done at once.
function applied(detail) {
  const [, rule, step, term] = /^rule (\d+) step (\d+)(?: (forever|\d+s))?$/.exec(detail ?? '') ?? [];
  if (!rule) return '';
  const lasting = term === 'forever' ? ', назавжди' : term ? `, на ${daysWord(Math.max(1, Math.round(parseInt(term, 10) / 86400)))}` : '';
  return `Правило ${rule}, ${stepWord(Number(step)).toLowerCase()}${lasting}`;
}
const ACTIONS = {
  role_granted: ['Надано роль', (d) => ROLE[d]],
  role_revoked: ['Знято роль', (d) => ROLE[d]],
  case_viewed: ['Переглянуто справу'],
  case_decided: ['Вирішено справу', (d) => OUTCOME[d]],
  case_escalated: ['Справу передано адміністратору'],
  report_false: ['Скаргу позначено неправдивою', reporter],
  report_cleared: ['Знято позначку «Неправда»', reporter],
  person_searched: ['Пошук людини'],
  sanction_warning: ['Попередження', applied],
  sanction_name: ['Прибрано ім’я', applied],
  sanction_bio: ['Прибрано опис', applied],
  sanction_social: ['Обмежено запити', applied],
  sanction_suspension: ['Заблоковано', applied],
  sanction_done: ['Покарання виконано', kind],
  sanction_expired: ['Строк покарання минув', kind],
  sanction_lifted: ['Покарання знято', kind],
  sanction_replaced: ['Покарання замінено', kind],
  appeal_decided: ['Відповідь на оскарження', (d) => APPEAL[d]],
};

function open(view, { role, api, live, fail, gate, reveal }) {
  const admin = role === 'admin';
  const columns = admin ? ['Коли', 'Хто', 'Що зроблено', 'Про кого', 'Деталь'] : ['Коли', 'Що зроблено', 'Про кого', 'Деталь'];
  view.innerHTML = `<section class="me-panel"><div class="me-sec"><h2>${admin ? 'Усі дії' : 'Ваші дії'}</h2></div><div data-mod-list></div>
    ${note('lock', 'Записи не можна змінити чи видалити на сайті. Зберігаються 2 роки')}</section>`;
  const list = view.querySelector('[data-mod-list]');
  let pages = 1;
  let version = 0;
  let shown = '';

  function cells(entry) {
    const [words, detail] = ACTIONS[entry.action] ?? ['Інша дія'];
    // A false report has no person on purpose: the log must not lead to the reporter.
    const about = entry.subject === null ? '—' : personName(entry.subject);
    // Without an actor it was the site or a command of the owner; a person without a name has an empty one.
    return [['when', `${fmtDate(entry.at)}, ${fmtClock(entry.at)}`], ...(admin ? [['who', entry.actor === null ? 'Сайт або власник' : personName(entry.actor)]] : []),
      ['what', words], ['about', about], ['detail', detail?.(entry.detail) || '—']];
  }

  async function load({ quiet = false } = {}) {
    const asked = ++version;
    if (!quiet) {
      shown = '';
      list.innerHTML = loading('Завантажуємо журнал…');
    }
    try {
      const items = [];
      let more = false;
      for (let page = 0; page < pages; page++) {
        const answer = await api(`log?page=${page}`);
        items.push(...answer.items);
        more = answer.more;
        if (!more) break;
      }
      if (!live() || asked !== version) return;
      const html = !items.length ? emptyHtml('list', 'Записів немає', 'Тут з’являться дії команди')
        : `<div class="me-table mod-log" tabindex="0" role="region" aria-label="Журнал дій"><table><thead><tr>${columns.map((name) => `<th scope="col">${name}</th>`).join('')}</tr></thead>
          <tbody>${items.map((entry, i) => `<tr style="--i:${Math.min(i % 25, 9)}">${cells(entry).map(([key, cell]) => `<td class="mod-${key}${cell === '—' ? ' mod-none' : ''}">${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
          ${more ? '<button class="btn sm" type="button" data-mod-more>Показати ще</button>' : ''}`;
      if (quiet && html === shown) return;
      const scroll = list.querySelector('.me-table')?.scrollLeft ?? 0;
      shown = html;
      list.innerHTML = html;
      const table = list.querySelector('.me-table');
      if (table) table.scrollLeft = scroll;
      if (!quiet) play(list.firstElementChild, appear);
    } catch (error) {
      if (!live() || asked !== version || error.message === 'gone') return;
      if (error.message === 'staff_confirm') return gate();
      if (quiet && shown) return fail('Не вдалося оновити журнал.');
      list.innerHTML = failure('Не вдалося завантажити журнал', 'log');
      play(list.firstElementChild, appear);
    }
  }

  view.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.friendsRetry) return void load();
    if ('modMore' in button.dataset) {
      button.disabled = true;
      pages++;
      void load({ quiet: true });
    }
  });

  reveal(view);
  void load();
  return { refresh: () => load({ quiet: true }) };
}
