// What others see of a person: the rating of the viewer's friends and the page of one friend (Phase
// 07.2), and the rating of all players who take part (Phase 07.3).
// Rights come from access.js as part of every statement. An answer is built from one transaction
// that ran after any refresh, never from what was read before it.
import { EVERY_FRIEND, LISTED, MAIN_GAME, MEMBERS, ONE_FRIEND, READY_SUMS, friendShows, hasName, isMember, opened, statsOpen } from '../access.js';
import { progress } from '../../../docs/js/progress.js';
import { PROGRESS, PROGRESS_STATE, WEEK_SUMS, refreshProgress } from '../progress.js';
import { EDITION, MAX_GAMES, dayOf, isCurrent, refreshRatings } from '../ratings.js';
import { AuthError, now, reply } from './common.js';
import { dayOfReader, pastHalf } from './quota.js';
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
// either only the first ?4 rows to refresh or, when nothing is out of date, the whole table. Past
// half of the viewer's budget of the day only the own game is refreshed (HALF in quota.js).
const LATE_OR_ALL = `WITH shown AS MATERIALIZED (${FRIENDS}),
  late AS MATERIALIZED (SELECT * FROM shown WHERE state < 2 AND (you OR NOT ${pastHalf(5, 6)}) ORDER BY ${LONGEST_AGO} LIMIT ?4)
  SELECT ${COLUMNS}, ${REFRESH} FROM late
  UNION ALL SELECT ${COLUMNS}, NULL FROM shown WHERE NOT EXISTS (SELECT 1 FROM late)`;

// The page: the own numbers, those of the friend, and which of the two are out of date.
const own = (columns) => `SELECT ${state(3, 4)}, ${columns}
  FROM users u LEFT JOIN ${MAIN_GAME} ${READY_SUMS} WHERE u.id = ?1 AND u.status = 'active'`;
const theirs = (columns) => `SELECT ${state(3, 4)}, ${columns}
  FROM ${ONE_FRIEND} JOIN ${MAIN_GAME} ${READY_SUMS} WHERE ${friendShows('stats')}`;
const PAGE_LATE = `SELECT ${REFRESH} FROM (${own(`1 AS you, ${GAME}`)} AND EXISTS (SELECT 1 FROM ${ONE_FRIEND} WHERE ${friendShows()})
  UNION ALL ${theirs(`0, ${GAME}`)}) WHERE state < 2 AND (you OR NOT ${pastHalf(5, 6)}) ORDER BY ${LONGEST_AGO}`;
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
// numbers stay, and beyond half of it those of everybody but the viewer.
async function refresh(env, req, late, time) {
  const games = late.map((r) => JSON.parse(r.refresh)).map(([id, account_id, user_id]) => ({ id, account_id, user_id }));
  try {
    await refreshRatings(env, req, games, time);
  } catch (e) {
    if (!(e instanceof AuthError && e.reason === 'rate_limited')) throw e;
  }
}

async function rows(env, statements) {
  return (await env.DB.batch(statements)).map((r) => r.results);
}

// Refreshes at most once, and then reads everything again. Both parameters give a list of statements,
// the last of which is the rating: the first with the games to refresh, if there are any, instead.
async function rating(env, req, lateOrAll, all, time) {
  const found = await rows(env, lateOrAll());
  const last = found.at(-1);
  if (!last[0]?.refresh) return found;
  await refresh(env, req, last, time);
  return rows(env, all());
}

export async function friendsRating(req, env, s) {
  const time = now();
  const args = [s.userId, dayOf(time), EDITION];
  const budget = await dayOfReader(env, req);
  const [found] = await rating(env, req, () => [env.DB.prepare(LATE_OR_ALL).bind(...args, MAX_GAMES, ...budget)], () => [env.DB.prepare(ALL).bind(...args)], time);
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

// --- all players ------------------------------------------------------------------------------

// The windows with the fewest battles for a place, and what the table can be sorted by. Nothing of
// the request gets into SQL, it only chooses from these two.
const MINIMUM = { d7: 50, d30: 100, b100: 100 };
const SORTS = {
  wn8: (w) => `r.${w}_wn8`,
  winrate: (w) => `r.${w}_wins / r.${w}_battles`,
  damage: (w) => `r.${w}_damage / r.${w}_battles`,
  battles: (w) => `r.${w}_battles`,
};
const TOP = 100;
const LAST_BATTLE = 30 * 86400;

// Whether the viewer takes part: the terms of access.js without the account, so that a person whose
// account is not linked now can still take the consent back.
const JOINED = `SELECT EXISTS (SELECT 1 FROM user_privacy b WHERE b.user_id = u.id
    AND b.category = 'leaderboard' AND b.level = 'public') AND ${statsOpen('u.id')} AND ${hasName('u.id')} AS joined
  FROM users u WHERE u.id = ?1 AND u.status = 'active'`;

// Three kinds of rows: the first TOP places, the row of the viewer (you = 1, also when it is among
// the others) with the number of members above, or the members to refresh. `value` is what the table
// is sorted by, null without a place. The numbers of members who have no place leave the database
// for nobody but themselves.
//
// Refreshed are the viewer, then in turn a member of the shown places and one of the others, in both
// groups those counted longest ago: the top is right soon, and nobody waits for ever.
// public_id is for reports from this table (moderation.js) and is never part of the answer.
const CELLS = 'public_id, display_name, avatar_kind, avatar_id, battles, wn8, wins, damage, value';
function globalSql(w, sort, late) {
  return `WITH board AS MATERIALIZED (SELECT u.id = ?1 AS you, u.public_id, p.display_name, p.avatar_kind, p.avatar_id, ${state(2, 3)},
      ${IN_RATING.map((c) => `r.${w}_${c} AS ${c}`).join(', ')}, ${GAME},
      CASE WHEN r.${w}_battles >= ${MINIMUM[w]} AND r.last_ts >= ?4 THEN ${SORTS[sort](w)} END AS value
    FROM ${MEMBERS} ${READY_SUMS} WHERE ${isMember}),
  top AS NOT MATERIALIZED (SELECT * FROM board WHERE value IS NOT NULL ORDER BY value DESC, public_id LIMIT ${TOP}),
  mine AS MATERIALIZED (SELECT ${CELLS} FROM (SELECT u.id = ?1 AS you, u.public_id, p.display_name, p.avatar_kind, p.avatar_id,
      ${IN_RATING.map((c) => `r.${w}_${c} AS ${c}`).join(', ')},
      CASE WHEN r.${w}_battles >= ${MINIMUM[w]} AND r.last_ts >= ?4 THEN ${SORTS[sort](w)} END AS value
    FROM ${MEMBERS} ${READY_SUMS} WHERE b.user_id = ?1 AND ${isMember})),
  total AS MATERIALIZED (SELECT COALESCE(max(state < 2), 0) AS updating, count(CASE WHEN value > (SELECT value FROM mine) THEN 1 END) AS above FROM board)
  ${late ? `, late AS MATERIALIZED (SELECT * FROM (SELECT *, row_number() OVER (PARTITION BY shown ORDER BY day, last_ts) AS turn
      FROM (SELECT board.*, game_id IN (SELECT game_id FROM top) AS shown FROM total CROSS JOIN board WHERE updating AND state < 2 AND (you OR NOT ${pastHalf(6, 7)})))
    ORDER BY you DESC, turn, shown DESC LIMIT ?5)
  SELECT NULL AS kind, ${CELLS}, NULL AS above, NULL AS updating, ${REFRESH} FROM late UNION ALL` : ''}
  SELECT 'total' AS kind, ${CELLS}, above, updating, NULL FROM total LEFT JOIN mine ${late ? 'WHERE NOT EXISTS (SELECT 1 FROM late)' : ''}
  UNION ALL SELECT CASE WHEN you THEN 'you' END, ${CELLS}, NULL, NULL, NULL FROM top ${late ? 'WHERE NOT EXISTS (SELECT 1 FROM late)' : ''}`;
}

// Equal values share a place, and the next one is left out.
function places(top) {
  let place = 0;
  return top.map((r, i) => ({ ...r, place: place = i && r.value === top[i - 1].value ? place : i + 1 }));
}

export const isBoard = (window, sort) => Object.hasOwn(MINIMUM, window) && Object.hasOwn(SORTS, sort);

// The table as globalRating shows it, with the public id of each row, for a report about a name in it:
// the same statement, without a refresh, so that it reads what the page read last. The own row of the
// viewer is added when it stands below the shown places.
export async function boardRows(env, userId, window, sort, time) {
  const { results: [total, ...top] } = await env.DB.prepare(globalSql(window, sort, false))
    .bind(userId, dayOf(time), EDITION, time - LAST_BATTLE).all();
  const rows = places(top);
  if (total.value !== null && !rows.some((r) => r.kind === 'you')) rows.push({ ...total, kind: 'you', place: total.above + 1 });
  return rows;
}

export async function globalRating(req, env, s, url) {
  const window = url.searchParams.get('window') ?? 'd30';
  const sort = url.searchParams.get('sort') ?? 'wn8';
  if (!isBoard(window, sort)
    || [...url.searchParams.keys()].sort().some((k, i, all) => !['window', 'sort'].includes(k) || k === all[i - 1])) throw new AuthError('bad_request');
  const time = now();
  const args = [s.userId, dayOf(time), EDITION, time - LAST_BATTLE];
  const budget = await dayOfReader(env, req);
  const joined = () => env.DB.prepare(JOINED).bind(s.userId);
  const [[viewer], found] = await rating(env, req,
    () => [joined(), env.DB.prepare(globalSql(window, sort, true)).bind(...args, MAX_GAMES, ...budget)],
    () => [joined(), env.DB.prepare(globalSql(window, sort, false)).bind(...args)], time);
  if (!viewer) throw new AuthError('login_required', 401);
  const [total, ...top] = found;
  const row = (r, place, you) => {
    const { name, initials, avatar } = card(r);
    return { place, name, initials, avatar, you, battles: r.battles, wn8: r.wn8,
      winrate: r.battles ? (100 * r.wins) / r.battles : null, damage: r.battles ? r.damage / r.battles : null };
  };
  return reply(200, {
    as_of: time,
    updating: Boolean(total.updating),
    joined: Boolean(viewer.joined),
    minimum: MINIMUM[window],
    rows: places(top).map((r) => row(r, r.place, r.kind === 'you')),
    you: total.display_name === null ? null : row(total, total.value === null ? null : total.above + 1, true),
  });
}

export async function friendPage(req, env, s, _url, publicId) {
  const missing = () => new AuthError('not_found', 404);
  if (!PUBLIC_ID.test(publicId)) throw missing();
  const time = now();
  const pair = [s.userId, publicId];
  const windowed = [...pair, dayOf(time), EDITION];
  const budget = await dayOfReader(env, req);
  const read = () => rows(env, [
    env.DB.prepare(FRIEND).bind(...pair),
    env.DB.prepare(own(numbers(ON_PAGE))).bind(...windowed),
    env.DB.prepare(theirs(numbers(ON_PAGE))).bind(...windowed),
    env.DB.prepare(FRIEND_GAMES).bind(...pair),
    env.DB.prepare(FRIENDS_OF_FRIEND).bind(...pair),
    env.DB.prepare(PAGE_LATE).bind(...windowed, ...budget),
  ]);
  let found = await read();
  const late = found.at(-1);
  if (late.length) {
    await refresh(env, req, late, time);
    found = await read();
  }
  const [[person], [mine], [stats], games, friends] = found;
  if (!person) throw missing();
  if (!mine) throw new AuthError('login_required', 401);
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

// --- the badges of a friend -------------------------------------------------------------------

// The level and the steps of the badges, never the numbers behind them: XP, sums, weeks and best
// battles would tell what closed statistics or a closed history hide (ADR-029).
const IS_FRIEND = `SELECT 1 FROM ${ONE_FRIEND} WHERE ${friendShows()}`;
const OPEN_PROGRESS = `FROM ${ONE_FRIEND} JOIN ${MAIN_GAME} ${PROGRESS} WHERE ${friendShows('achievements')}`;
const FRIEND_WEEKS = `SELECT ${WEEK_SUMS} FROM ${ONE_FRIEND} JOIN ${MAIN_GAME} JOIN progress_weeks w ON w.game_id = g.id
  WHERE ${friendShows('achievements')} ORDER BY w.week`;

export async function friendAchievements(req, env, s, _url, publicId) {
  const missing = () => new AuthError('not_found', 404);
  if (!PUBLIC_ID.test(publicId)) throw missing();
  const time = now();
  const pair = [s.userId, publicId];
  const read = async () => {
    const [[friend], [game], weeks] = await rows(env, [
      env.DB.prepare(IS_FRIEND).bind(...pair),
      env.DB.prepare(`SELECT ${PROGRESS_STATE(3)}, pl.rec_battles AS played ${OPEN_PROGRESS}`).bind(...pair, time),
      env.DB.prepare(FRIEND_WEEKS).bind(...pair),
    ]);
    if (!friend) throw missing();
    return { game, weeks };
  };
  let found = await read();
  // A closed category and an open one without battles end here alike: nothing is computed, written or
  // taken from the budget of the viewer.
  if (found.game?.played && !found.game.fresh) {
    try {
      await refreshProgress(env, req, found.game, { own: false, time });
    } catch (e) {
      if (!(e instanceof AuthError && e.reason === 'rate_limited')) throw e;
    }
    // Also without a refresh: waiting for a place takes time, and the right may have ended meanwhile.
    found = await read();
  }
  const { level, badges, weeks } = progress(found.weeks);
  return reply(200, { achievements: weeks.length
    ? { level, badges: badges.filter((b) => b.tier).map(({ code, tier }) => ({ code, tier })) } : null });
}
