// What a friend sees (Phase 07.2): the rating of the viewer's friends and the page of one friend.
// Rights come from access.js as part of every statement. An answer is built from one transaction
// that ran after any refresh, never from what was read before it.
import { EVERY_FRIEND, LISTED, MAIN_GAME, ONE_FRIEND, READY_SUMS, friendShows, opened } from '../access.js';
import { EDITION, MAX_GAMES, dayOf, isCurrent, refreshRatings } from '../ratings.js';
import { AuthError, now, reply } from './common.js';
import { CARD_FIELDS, PROFILE_JOIN, PUBLIC_ID, RELATION, RELATION_JOINS, card } from './social.js';

const WINDOWS = ['d7', 'd30', 'b100'];
const IN_RATING = ['battles', 'wn8', 'wins', 'damage'];
const ON_PAGE = [...IN_RATING, 'frags', 'spotted', 'survived', 'xp'];

// Where the numbers of a game stand: null without a main account, 0 never counted, 1 out of date,
// 2 current. `day` and `edition` are the numbers of the parameters of isCurrent().
const state = (day, edition) => `CASE WHEN g.id IS NULL THEN NULL WHEN ${isCurrent('r', day, edition)} THEN 2
  ELSE COALESCE(r.edition, '') <> '' END AS state`;
const numbers = (columns) => WINDOWS.flatMap((w) => columns.map((c) => `r.${w}_${c}`)).join(', ');
const isStale = (row) => row.state !== null && row.state < 2;
// The order of a refresh: the viewer's own game first, then those counted longest ago.
const LONGEST_AGO = 'you DESC, day, last_ts';
const GAME = 'g.id AS game_id, g.account_id, u.id AS owner_id, r.day, r.last_ts';
const REFRESH = 'json_array(game_id, account_id, owner_id) AS refresh';

const FRIENDS = `SELECT 1 AS you, ${opened('stats')} AS shared, ${CARD_FIELDS}, ${state(2, 3)}, ${numbers(IN_RATING)}, ${GAME}
    FROM users u ${PROFILE_JOIN} LEFT JOIN ${MAIN_GAME} ${READY_SUMS} WHERE u.id = ?1 AND u.status = 'active'
  UNION ALL SELECT 0, NULL, ${CARD_FIELDS}, ${state(2, 3)}, ${numbers(IN_RATING)}, ${GAME}
    FROM ${EVERY_FRIEND} ${PROFILE_JOIN} JOIN ${MAIN_GAME} ${READY_SUMS} WHERE ${friendShows('stats')}`;
const COLUMNS = ['you', 'shared', 'public_id', 'display_name', 'avatar_kind', 'avatar_id', 'state',
  ...WINDOWS.flatMap((w) => IN_RATING.map((c) => `${w}_${c}`))].join(', ');
const ALL = `SELECT ${COLUMNS} FROM (${FRIENDS})`;
// Most of the CPU time of a rating is reading the rows. So the first statement of a request gives
// either only the first ?4 rows to refresh or, when nothing is out of date, the whole table.
const LATE_OR_ALL = `WITH shown AS MATERIALIZED (${FRIENDS}),
  late AS MATERIALIZED (SELECT * FROM shown WHERE state < 2 ORDER BY ${LONGEST_AGO} LIMIT ?4)
  SELECT ${COLUMNS}, ${REFRESH} FROM late
  UNION ALL SELECT ${COLUMNS}, NULL FROM shown WHERE NOT EXISTS (SELECT 1 FROM late)`;

// The page: the own numbers and those of the friend, and before them what of the two is out of date.
const own = (columns) => `SELECT ${state(3, 4)}, ${columns}
  FROM users u LEFT JOIN ${MAIN_GAME} ${READY_SUMS} WHERE u.id = ?1 AND u.status = 'active'`;
const theirs = (columns) => `SELECT ${state(3, 4)}, ${columns}
  FROM ${ONE_FRIEND} JOIN ${MAIN_GAME} ${READY_SUMS} WHERE ${friendShows('stats')}`;
const PAGE_LATE = `SELECT ${REFRESH} FROM (${own(`1 AS you, ${GAME}`)} AND EXISTS (SELECT 1 FROM ${ONE_FRIEND} WHERE ${friendShows()})
  UNION ALL ${theirs(`0, ${GAME}`)}) WHERE state < 2 ORDER BY ${LONGEST_AGO}`;
const FRIEND = `SELECT ${CARD_FIELDS}, 'friend' AS relation, f.accepted_at AS since,
    CASE WHEN ${opened('profile')} THEN p.bio END AS bio
  FROM ${ONE_FRIEND} ${PROFILE_JOIN} WHERE ${friendShows()}`;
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
function windows(row, more) {
  if (!row?.b100_battles) return null;
  return Object.fromEntries(WINDOWS.map((w) => {
    const battles = row[`${w}_battles`];
    const per = (column, factor = 1) => (battles ? (factor * row[`${w}_${column}`]) / battles : null);
    return [w, { battles, wn8: row[`${w}_wn8`], winrate: per('wins', 100), damage: per('damage'),
      ...(more && { frags: per('frags'), spotted: per('spotted'), survived: per('survived', 100), xp: per('xp') }) }];
  }));
}

// An order that says nothing, above all not when two people became friends. In SQL it would cost
// one more row per person.
const byId = (a, b) => (a.public_id < b.public_id ? -1 : 1);

// Computes the games that a statement above found out of date. It may name only games the viewer may
// see: the time an answer takes must not tell of others. Without a place in the read budget the old
// numbers stay.
async function refresh(env, req, late, time) {
  const games = late.map((r) => JSON.parse(r.refresh)).map(([id, account_id, user_id]) => ({ id, account_id, user_id }));
  try {
    await refreshRatings(env, req, games, time);
  } catch (e) {
    if (!(e instanceof AuthError && e.reason === 'rate_limited')) throw e;
  }
}

async function rating(env, req, viewer, time) {
  const args = [viewer, dayOf(time), EDITION];
  const { results: found } = await env.DB.prepare(LATE_OR_ALL).bind(...args, MAX_GAMES).all();
  if (!found[0]?.refresh) return found;
  await refresh(env, req, found, time);
  return (await env.DB.prepare(ALL).bind(...args).all()).results;
}

export async function friendsRating(req, env, s) {
  const time = now();
  const found = await rating(env, req, s.userId, time);
  const mine = found.find((r) => r.you);
  if (!mine) throw new AuthError('login_required', 401);
  // Friends without a battle are left out like those who closed their statistics.
  const friends = found.filter((r) => !r.you && (r.state === 0 || r.b100_battles)).sort(byId);
  return reply(200, {
    as_of: time,
    updating: found.some(isStale),
    shared: Boolean(mine.shared),
    rows: [mine, ...friends].map((r) => ({ person: { ...card(r), relation: r.you ? 'self' : 'friend' }, you: Boolean(r.you), windows: windows(r) })),
  });
}

export async function friendPage(req, env, s, _url, publicId) {
  const missing = () => new AuthError('not_found', 404);
  if (!PUBLIC_ID.test(publicId)) throw missing();
  const time = now();
  const pair = [s.userId, publicId];
  const windowed = [...pair, dayOf(time), EDITION];
  const { results: late } = await env.DB.prepare(PAGE_LATE).bind(...windowed).all();
  if (late.length) await refresh(env, req, late, time);
  const [[person], [mine], [stats], games, friends] = (await env.DB.batch([
    env.DB.prepare(FRIEND).bind(...pair),
    env.DB.prepare(own(numbers(ON_PAGE))).bind(...windowed),
    env.DB.prepare(theirs(numbers(ON_PAGE))).bind(...windowed),
    env.DB.prepare(FRIEND_GAMES).bind(...pair),
    env.DB.prepare(FRIENDS_OF_FRIEND).bind(...pair),
  ])).map((r) => r.results);
  if (!mine) throw new AuthError('login_required', 401);
  if (!person) throw missing();
  // A closed field is null, and so is an open one with nothing in it.
  return reply(200, {
    person: card(person),
    since: person.since,
    updating: isStale(mine) || Boolean(stats && isStale(stats)),
    bio: person.bio || null,
    games: games.length ? games.map((g) => ({ name: g.nickname, region: g.region, primary: Boolean(g.is_primary) })) : null,
    stats: windows(stats, true),
    friends: friends.length ? friends.sort(byId).map(card) : null,
    me: windows(mine, true),
  });
}
