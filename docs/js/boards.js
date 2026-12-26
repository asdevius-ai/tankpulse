// The page #/me/ratings: the rating of friends (ratings.js, Phase 07.4) and of all players (players.js,
// Phase 07.6) in one card. #/me/ratings/all opens all players. The way between them is in navigation.js.
import { loading } from './friends.js?v=my4d1ng4';
import { playersRating } from './players.js?v=my4d1ng4';
import { REPEATS, REPEATS_ALL } from './ranking.js?v=my4d1ng4';
import { friendsRating, periods, put } from './ratings.js?v=my4d1ng4';
import { appear, play } from './ui.js?v=my4d1ng4';

const BOARDS = {
  friends: { title: 'Рейтинг друзів', make: friendsRating },
  all: { title: 'Рейтинг усіх гравців', make: playersRating },
};

export function viewRatings(root, { section, signal, onSocialChange, reveal, ...options }) {
  root.innerHTML = `<section class="me-stack me-touch friends-panel ratings-panel" aria-labelledby="ratings-heading">
    <div class="me-panel"><div class="rt-stack"><div class="me-sec"><h2 id="ratings-heading" tabindex="-1"></h2></div><div data-ratings-body></div></div></div>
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

  // While an action runs its result decides what to show, so the page is read anew then.
  root.openSection = (key) => {
    if (board.busy?.() || signal.aborted || !shell.isConnected) return false;
    if (key === active) return true;
    const held = shell.contains(document.activeElement);
    open(key);
    play(parts.heading, appear);
    if (held) parts.heading.focus({ preventScroll: true });
    return true;
  };

  shell.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (button) board.click(button, event);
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
    delete root.openSection;
    root.replaceChildren();
  }, { once: true });

  open(section);
  reveal(root);
}
