const content = document.querySelector('#content');
const tabs = [...document.querySelectorAll('[data-tab]')];
const friends = [['МС', 'Марко Сокіл', 'Друзі з 14 листопада'], ['ІТ', 'Ірина Тиха', 'Друзі з 2 грудня'], ['ОВ', 'Остап Вежа', 'Друзі з 18 грудня']];
const incoming = [['ЛР', 'Леся Рись', 'Сьогодні'], ['НК', 'Назар Кремінь', 'Учора']];
const outgoing = [['ДМ', 'Данило Маяк', 'Очікує відповіді']];
const blocks = [['?', 'Профіль без імені', '20 грудня']];
const candidate = ['СВ', 'Софія Варта', ''];
const groups = { friends, incoming, outgoing, blocks, result: [candidate] };
const choices = { friends: [['remove', 'Видалити'], ['block', 'Заблокувати']], incoming: [['accept', 'Прийняти'], ['decline', 'Відхилити'], ['block', 'Заблокувати']], outgoing: [['cancel', 'Скасувати']], blocks: [['unblock', 'Розблокувати']], result: [['send', 'Надіслати запит'], ['block', 'Заблокувати']] };
let tab = 'friends';
let direction = 'incoming';
let demo = 'normal';
let code = 'A1B2-C3D4-E5F6';
let settings = { discoverability: 'code', request_policy: 'everyone' };
const feedback = document.querySelector('.feedback');
const announce = message => feedback.textContent = message;
function person(group, record, index) {
  const [initials, name, note] = record;
  const [primary, ...secondary] = choices[group];
  const button = ([key, label]) => `<button class="btn ${key === 'accept' || key === 'send' ? 'gold' : ''}" data-action="${key}" aria-label="${label} — ${name}">${label}</button>`;
  return `<li class="person" data-group="${group}" data-index="${index}"><span class="ava" aria-hidden="true">${initials}</span><div><b>${name}</b><p>${note}</p></div><div class="action-set">${button(primary)}${secondary.length ? `<details><summary class="btn" aria-label="Інші дії — ${name}">⋯</summary>${secondary.map(button).join('')}</details>` : ''}</div></li>`;
}
function list(group, empty) {
  return groups[group].length ? `<ul>${groups[group].map((record, index) => person(group, record, index)).join('')}</ul>` : `<div class="state"><b>${empty}</b></div>`;
}
function find() {
  return `<div class="find-grid">
    <section class="me-panel"><h3>Знайти профіль</h3>
      <form data-search="name"><label for="profile-name">Повне ім’я профілю</label><input id="profile-name" maxlength="64" required aria-describedby="search-hint"><p id="search-hint" class="subtle">Пошук за точним іменем серед тих, хто його увімкнув</p><button class="btn">Шукати за іменем</button></form>
      <form data-search="code"><label for="friend-code">Код друга</label><input id="friend-code" placeholder="XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false" required><button class="btn">Шукати за кодом</button></form>
      <div id="results"></div>
    </section>
    <section class="me-panel"><h3>Ваш код друга</h3><code>${code}</code>
      <div class="action-set"><button class="btn" data-copy>Копіювати</button><button class="btn" data-rotate>Новий код</button></div>
      <p class="subtle">За кодом видно ім’я й аватар, навіть якщо профіль приватний</p>
      <form class="settings" id="settings"><h3>Соціальна приватність</h3>
        <label for="discoverability">Хто може знайти мене</label><select id="discoverability"><option value="hidden">Ніхто</option><option value="code">Лише за кодом</option><option value="search">За кодом та іменем</option></select>
        <label for="requests">Хто може надсилати запити</label><select id="requests"><option value="everyone">Усі</option><option value="nobody">Ніхто</option></select><button class="btn">Зберегти</button>
      </form>
    </section></div>`;
}
function render() {
  document.querySelector('.me-sec [data-go]').classList.toggle('gold', tab === 'friends');
  tabs.forEach(button => {
    const active = button.dataset.tab === tab;
    button.setAttribute('aria-selected', active);
    button.tabIndex = active ? 0 : -1;
  });
  document.querySelector('#friend-count').textContent = friends.length;
  document.querySelectorAll('.incoming-count').forEach(counter => {
    counter.textContent = incoming.length;
    counter.hidden = !incoming.length;
    counter.setAttribute('aria-label', `Вхідних запитів: ${incoming.length}`);
  });
  const alert = document.querySelector('#header-alert');
  alert.hidden = !incoming.length;
  alert.setAttribute('aria-label', `Нових запитів: ${incoming.length}`);
  content.setAttribute('aria-labelledby', `tab-${tab}`);
  if (demo === 'loading') content.innerHTML = '<div class="state" role="status"><span>Завантажуємо список…</span><div class="sk" aria-hidden="true"></div></div>';
  else if (demo === 'error') content.innerHTML = '<div class="state"><b role="alert">Не вдалося завантажити список</b><button class="btn" data-demo="normal">Спробувати ще раз</button></div>';
  else if (demo === 'empty') content.innerHTML = '<div class="state"><b>Поки немає друзів</b><p>Поділіться кодом або знайдіть профіль</p><button class="btn" data-go="find">Знайти друга</button></div>';
  else if (tab === 'requests') content.innerHTML = `<div class="direction" aria-label="Напрямок запитів"><button class="btn" data-direction="incoming" aria-pressed="${direction === 'incoming'}">Вхідні (${incoming.length})</button><button class="btn" data-direction="outgoing" aria-pressed="${direction === 'outgoing'}">Вихідні (${outgoing.length})</button></div>${list(direction, 'Немає запитів')}`;
  else if (tab === 'blocks') content.innerHTML = list('blocks', 'Немає заблокованих профілів');
  else if (tab === 'friends') content.innerHTML = list('friends', 'Поки немає друзів');
  else {
    content.innerHTML = find();
    document.querySelector('#discoverability').value = settings.discoverability;
    document.querySelector('#requests').value = settings.request_policy;
  }
}
function select(next, focus = false) {
  tab = next;
  demo = 'normal';
  announce('');
  history.replaceState(null, '', '#' + next);
  render();
  if (focus) document.querySelector('#tab-' + tab).focus();
}
document.querySelector('#tabs').addEventListener('keydown', event => {
  const position = tabs.indexOf(event.target);
  const index = { ArrowLeft: (position + 3) % 4, ArrowRight: (position + 1) % 4, Home: 0, End: 3 }[event.key];
  if (index === undefined) return;
  event.preventDefault();
  select(tabs[index].dataset.tab, true);
});
document.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button) return;
  const { go, tab: next, demo: example, direction: requestDirection, action } = button.dataset;
  if (next || go) return select(next || go, true);
  if (example) { demo = example; announce(''); return render(); }
  if (requestDirection) { direction = requestDirection; render(); return document.querySelector(`[data-direction="${direction}"]`).focus(); }
  if ('copy' in button.dataset) {
    try { await navigator.clipboard.writeText(code); announce('Код скопійовано'); } catch { announce('Не вдалося скопіювати код'); }
  }
  if ('rotate' in button.dataset) { code = 'B8D2-E7F4-A9C1'; render(); document.querySelector('[data-rotate]').focus(); announce('Код оновлено'); }
  if (!action) return;
  const row = button.closest('li');
  const group = row.dataset.group;
  const index = Number(row.dataset.index);
  if (action === 'back') {
    row.outerHTML = person(group, groups[group][index], index);
    document.querySelector(`[data-group="${group}"][data-index="${index}"] button`).focus();
    return;
  }
  if (action === 'remove' || action === 'block') {
    row.querySelector('.action-set').innerHTML = `<span>${action === 'remove' ? 'Видалити з друзів?' : 'Заблокувати профіль?'}</span><button class="btn danger" data-action="confirm-${action}">Підтвердити</button><button class="btn" data-action="back">Назад</button>`;
    row.querySelector('button').focus();
    return;
  }
  if (action === 'accept') friends.push([...groups[group][index].slice(0, 2), 'Друзі від сьогодні']);
  if (action === 'send') {
    if (outgoing.some(record => record[1] === candidate[1])) return announce('Не вдалося виконати запит');
    outgoing.push([...candidate.slice(0, 2), 'Очікує відповіді']);
    row.querySelector('.action-set').textContent = 'Запит надіслано';
    document.querySelector('#tab-find').focus();
    return announce('Запит надіслано');
  }
  if (action === 'confirm-block') blocks.push(['?', 'Профіль без імені', 'Сьогодні']);
  if (group !== 'result') groups[group].splice(index, 1);
  render();
  (content.querySelector(`[data-index="${index}"] button`) || document.querySelector('#heading')).focus();
  announce({ accept: 'Додано в друзі', decline: 'Запит прибрано', cancel: 'Запит скасовано', unblock: 'Профіль розблоковано', 'confirm-remove': 'Видалено з друзів', 'confirm-block': 'Профіль заблоковано' }[action] ?? '');
});
document.addEventListener('submit', event => {
  event.preventDefault();
  if (event.target.id === 'settings') {
    settings = { discoverability: document.querySelector('#discoverability').value, request_policy: document.querySelector('#requests').value };
    return announce('Налаштування збережено');
  }
  const input = event.target.querySelector('input').value.trim().toLocaleLowerCase('uk');
  const match = event.target.dataset.search === 'name' ? input.replace(/\s+/g, ' ') === 'софія варта' : input.replace(/[-\s]/g, '') === 'b2c3d4e5f6a1';
  document.querySelector('#results').innerHTML = match ? list('result', '') : '<div class="state">Нікого не знайдено або профіль не приймає запити</div>';
  announce(match ? 'Знайдено один профіль' : 'Немає результатів');
});
const initial = location.hash.slice(1);
if (tabs.some(button => button.dataset.tab === initial)) tab = initial;
render();
