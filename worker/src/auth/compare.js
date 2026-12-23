// What a friend sees (Phase 07.2): the rating of the viewer's friends and the page of one friend.
// Rights come from access.js as part of every statement. An answer is built from one transaction
// that ran after any refresh, never from what was read before it.
import { EVERY_FRIEND, LISTED, MAIN_GAME, ONE_FRIEND, READY_SUMS, friendShows, opened } from '../access.js';
import { EDITION, MAX_GAMES, dayOf, isCurrent, refreshRatings } from '../ratings.js';
import { AuthError, now, reply } from './common.js';
import { CARD_FIELDS, PROFILE_JOIN, PUBLIC_ID, RELATION, RELATION_JOINS, card } from './social.js';

const WINDOWS = ['d7', 'd30', 'b100'];
const SUMS = ['battles', 'wins', 'damage', 'spotted', 'frags', 'survived', 'xp', 'wn8'];

// `day` and `edition` are the numbers of the parameters of isCurrent().
const sums = (day, edition) => `u.id AS owner_id, g.id AS game_id, g.account_id, r.day, r.last_ts,
  COALESCE(r.edition, '') <> '' AS counted, ${isCurrent('r', day, edition)} AS current,
  ${WINDOWS.flatMap((w) => SUMS.map((c) => `r.${w}_${c}`)).join(', ')}`;
const own = (day, edition) => `SELECT ${CARD_FIELDS}, 'self' AS relation, ${opened('stats')} AS shared, ${sums(day, edition)}
  FROM users u ${PROFILE_JOIN} LEFT JOIN ${MAIN_GAME} ${READY_SUMS} WHERE u.id = ?1 AND u.status = 'active'`;

const FRIENDS_SUMS = `SELECT ${CARD_FIELDS}, 'friend' AS relation, ${sums(2, 3)}
  FROM ${EVERY_FRIEND} ${PROFILE_JOIN} JOIN ${MAIN_GAME} ${READY_SUMS}
  WHERE ${friendShows('stats')}`;

const FRIEND = `SELECT ${CARD_FIELDS}, 'friend' AS relation, f.accepted_at AS since,
    CASE WHEN ${opened('profile')} THEN p.bio END AS bio
  FROM ${ONE_FRIEND} ${PROFILE_JOIN} WHERE ${friendShows()}`;
const FRIEND_SUMS = `SELECT ${sums(3, 4)} FROM ${ONE_FRIEND} JOIN ${MAIN_GAME} ${READY_SUMS} WHERE ${friendShows('stats')}`;
const FRIEND_GAMES = `SELECT pl.nickname, g.region, g.is_primary
  FROM ${ONE_FRIEND} JOIN game_accounts g ON g.user_id = u.id JOIN players pl ON pl.account_id = g.account_id
  WHERE ${friendShows('games')} ORDER BY g.is_primary DESC, g.slot`;
const FRIENDS_OF_FRIEND = `WITH friend AS (SELECT u.id FROM ${ONE_FRIEND} WHERE ${friendShows('friends')}),
  edges AS (SELECT user_hi AS id FROM friendships WHERE user_lo = (SELECT id FROM friend) AND status = 'accepted'
    UNION ALL SELECT user_lo FROM friendships WHERE user_hi = (SELECT id FROM friend) AND status = 'accepted')
  SELECT ${CARD_FIELDS}, ${RELATION} AS relation FROM edges JOIN users u ON u.id = edges.id ${PROFILE_JOIN} ${RELATION_JOINS}
  WHERE ${LISTED}`;

// Averages of one battle, winrate and survived in percent, not rounded. null when there is nothing
// to show: no main account, no battles, or a row that was never counted.
function windows(row) {
  if (!row?.b100_battles) return null;
  return Object.fromEntries(WINDOWS.map((w) => {
    const battles = row[`${w}_battles`];
    const per = (column, factor = 1) => (battles ? (factor * row[`${w}_${column}`]) / battles : null);
    return [w, { battles, wn8: row[`${w}_wn8`], winrate: per('wins', 100), damage: per('damage'), frags: per('frags'),
      spotted: per('spotted'), survived: per('survived', 100), xp: per('xp') }];
  }));
}

// An order that says nothing, above all not when two people became friends. In SQL it would cost
// one more row per person.
const byId = (a, b) => (a.public_id < b.public_id ? -1 : 1);

const isStale = (row) => row.game_id !== null && !row.current;

// Computes up to MAX_GAMES of the rows that are out of date: the viewer's own first, then those
// counted longest ago. Give it only rows the viewer may see: the time an answer takes must not tell
// of others. Without a place in the read budget the old numbers stay.
async function refresh(env, req, mine, others, time) {
  const stale = [mine, ...others.toSorted((a, b) => a.day - b.day || a.last_ts - b.last_ts)].filter(isStale).slice(0, MAX_GAMES);
  if (!stale.length) return false;
  try {
    await refreshRatings(env, req, stale.map((r) => ({ id: r.game_id, account_id: r.account_id, user_id: r.owner_id })), time);
  } catch (e) {
    if (!(e instanceof AuthError && e.reason === 'rate_limited')) throw e;
  }
  return true;
}

async function rows(env, statements) {
  return (await env.DB.batch(statements)).map((r) => r.results);
}

export async function friendsRating(req, env, s) {
  const time = now();
  const read = async () => {
    const args = [s.userId, dayOf(time), EDITION];
    const [[mine], friends] = await rows(env, [env.DB.prepare(own(2, 3)).bind(...args), env.DB.prepare(FRIENDS_SUMS).bind(...args)]);
    if (!mine) throw new AuthError('login_required', 401);
    return { mine, friends };
  };
  let { mine, friends } = await read();
  if (await refresh(env, req, mine, friends, time)) ({ mine, friends } = await read());
  // Friends without a battle are left out like those who closed their statistics.
  const shown = [mine, ...friends.filter((r) => !r.counted || r.b100_battles).sort(byId)];
  return reply(200, {
    as_of: time,
    updating: [mine, ...friends].some(isStale),
    shared: Boolean(mine.shared),
    rows: shown.map((r) => ({ person: card(r), you: r === mine, windows: windows(r) })),
  });
}

export async function friendPage(req, env, s, _url, publicId) {
  const missing = () => new AuthError('not_found', 404);
  if (!PUBLIC_ID.test(publicId)) throw missing();
  const time = now();
  const pair = [s.userId, publicId];
  const windowed = [...pair, dayOf(time), EDITION];
  const numbers = () => [env.DB.prepare(FRIEND).bind(...pair), env.DB.prepare(own(3, 4)).bind(...windowed),
    env.DB.prepare(FRIEND_SUMS).bind(...windowed)];
  // Only finds out what to refresh. The whole page is read and decided on again after it.
  const [[friend], [me], stats] = await rows(env, numbers());
  if (!friend) throw missing();
  if (me) await refresh(env, req, me, stats, time);
  const [[person], [mine], [theirs], games, friends] = await rows(env, [...numbers(),
    env.DB.prepare(FRIEND_GAMES).bind(...pair), env.DB.prepare(FRIENDS_OF_FRIEND).bind(...pair)]);
  if (!mine) throw new AuthError('login_required', 401);
  if (!person) throw missing();
  // A closed field is null, and so is an open one with nothing in it.
  return reply(200, {
    person: card(person),
    since: person.since,
    updating: isStale(mine) || Boolean(theirs && isStale(theirs)),
    bio: person.bio || null,
    games: games.length ? games.map((g) => ({ name: g.nickname, region: g.region, primary: Boolean(g.is_primary) })) : null,
    stats: windows(theirs),
    friends: friends.length ? friends.sort(byId).map(card) : null,
    me: windows(mine),
  });
}
