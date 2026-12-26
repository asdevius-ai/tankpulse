// The section #/me/ratings: one card with a switch between friends (ratings.js, Phase 07.4) and all
// players (players.js, Phase 07.6). #/me/ratings/all opens all players at once.
import { loading, nextTab } from './friends.js?v=my3t23py';
import { playersRating } from './players.js?v=my3t23py';
import { REPEATS, REPEATS_ALL } from './ranking.js?v=my3t23py';
import { friendsRating, periods, put } from './ratings.js?v=my3t23py';
import { appear, play } from './ui.js?v=my3t23py';

const BOARDS = {
  friends: { tab: 'Друзі', title: 'Рейтинг друзів', path: '#/me/ratings', make: friendsRating },
  all: { tab: 'Усі гравці', title: 'Рейтинг усіх гравців', path: '#/me/ratings/all', make: playersRating },
};
const KEYS = Object.keys(BOARDS);

export function viewRatings(root, { all, signal, onSocialChange, reveal, ...options }) {
  root.innerHTML = `<section class="me-stack me-touch friends-panel ratings-panel" aria-labelledby="ratings-heading">
    <div class="me-panel"><div class="me-seg me-tabs" role="tablist" aria-label="Чий рейтинг">${KEYS.map((key) =>
    `<button id="ratings-tab-${key}" type="button" role="tab" aria-controls="ratings-tab-panel" data-board="${key}">${BOARDS[key].tab}</button>`).join('')}</div>
      <div id="ratings-tab-panel" class="rt-stack" role="tabpanel"><div class="me-sec"><h2 id="ratings-heading" tabindex="-1"></h2></div><div data-ratings-body></div></div></div>
    <p class="me-feedback friends-feedback" role="status"></p><div class="me-alert" data-friends-alert></div>
  </section>`;
  const shell = root.querySelector('.ratings-panel');
  const find = (selector) => shell.querySelector(selector);
  const parts = {
    shell, main: find('.me-panel'), heading: find('#ratings-heading'), body: find('[data-ratings-body]'),
    feedback: find('.friends-feedback'), alert: find('[data-friends-alert]'),
  };
  // Switching to and fro keeps the period and gives no new repeats.
  const ui = { window: 'd30' };
  const repeats = { friends: { used: 0, most: REPEATS }, all: { used: 0, most: REPEATS_ALL } };
  let active = null;
  let board = null;
  let own = null; // ends the requests of the board on screen

  function open(key) {
    board?.end();
    own?.abort();
    own = new AbortController();
    active = key;
    for (const button of shell.querySelectorAll('[data-board]')) {
      const selected = button.dataset.board === key;
      button.classList.toggle('on', selected);
      button.setAttribute('aria-selected', selected);
      button.tabIndex = selected ? 0 : -1;
    }
    find('#ratings-tab-panel').setAttribute('aria-labelledby', 'ratings-tab-' + key);
    find('[data-ratings-top]')?.remove();
    // A rating without friends has taken the periods away.
    find('.me-sec .me-seg')?.remove();
    find('.me-sec').insertAdjacentHTML('beforeend', periods(ui.window));
    parts.heading.textContent = BOARDS[key].title;
    parts.feedback.textContent = '';
    parts.alert.innerHTML = '';
    parts.body.shown = null;
    put(parts.body, loading('Завантажуємо рейтинг…'), false);
    const { signal: open } = own;
    board = BOARDS[key].make({ ...options, ...parts, ui, repeats: repeats[key], signal: open, onSocialChange, live: () => !open.aborted && shell.isConnected });
    void board.refresh();
  }

  function select(key) {
    // While an action runs its result decides what to show.
    if (key === active || board.busy?.()) return;
    open(key);
    play(parts.heading, appear);
    // Reloading and links from here lead to the same board; the page itself is not drawn again.
    history.replaceState(null, '', BOARDS[key].path);
  }

  shell.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.board) select(button.dataset.board);
    else board.click(button, event);
  });
  shell.addEventListener('keydown', (event) => {
    const index = KEYS.indexOf(event.target.dataset.board);
    const next = index < 0 ? null : nextTab(event.key, index, KEYS.length);
    if (next == null) return;
    event.preventDefault();
    select(KEYS[next]);
    find('#ratings-tab-' + active).focus({ preventScroll: true });
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) board.sleep(); }, { signal });
  root.refreshFriends = () => {
    if (signal.aborted || !shell.isConnected) return;
    void onSocialChange();
    return board.refresh();
  };
  signal.addEventListener('abort', () => {
    board.end();
    own.abort();
    delete root.refreshFriends;
    root.replaceChildren();
  }, { once: true });

  open(all ? 'all' : 'friends');
  reveal(root);
}
