// Where every address leads (docs/js/navigation.js, ADR-034): also the old ones, which are in letters, in
// answers of the server and in bookmarks. And what the search may tell Wargaming (docs/js/search.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { place, titleOf } from '../docs/js/navigation.js';
import { codeLike, codeStart, findTanks, nickLike } from '../docs/js/search.js';

const PERSON = { auth: true, guest: false, signedIn: true };
const GUEST = { auth: true, guest: true };
const NO_SIGN_IN = { auth: false, guest: false }; // the site before profiles are switched on
const UNKNOWN = { auth: true, guest: false, signedIn: false }; // the check of the session has failed
const FRIEND = '4b1c3f0a-7d52-4e5e-9a55-0c5d2f6a1b7e';
// view, tab, section, page — or the new address
const told = (hash, who) => {
  const { to, view, tab, section, page } = place(hash, who);
  return to ?? [view, tab, section, page].map((part) => part ?? '-').join(' ');
};

test('the same for everybody: open pages, sign-in, letters', () => {
  for (const who of [PERSON, GUEST, NO_SIGN_IN, UNKNOWN]) {
    for (const [hash, expected] of [
      ['#/player/501', 'player ratings - -'], ['#/overall/501', 'overall ratings - -'], ['#/overall', '#/'], ['#/battle/501/77', 'battle ratings - -'],
      ['#/ratings', 'open ratings open -'], ['#/services', '#/marks'], ['#/marks', 'marks tanks marks -'], ['#/mastery', 'mastery tanks mastery -'],
      ['#/pm', 'pm tanks pm -'], ['#/tank', 'tank tanks tank -'], ['#/tank/1', 'tank tanks tank -'], ['#/mods', 'mods mod - -'], ['#/account', '#/me/security'],
      ['#/auth/login', 'auth - - -'], ['#/auth/register', 'auth - - -'], ['#/auth/verify/token', 'auth - - -'], ['#/invite/abcd', 'invite - - -'],
      ['#/unsubscribe/token', 'unsubscribe - - -'], ['#/rules', 'rules - - -'], ['#/rules/3', 'rules - - -'], ['#/suspended', 'suspended - - -'],
    ]) assert.equal(told(hash, who), expected, `${hash} ${JSON.stringify(who)}`);
  }
  assert.deepEqual([place('#/battle/501/77', GUEST).arg, place('#/battle/501/77', GUEST).arena], ['501', '77']);
  assert.equal(place('#/overall', PERSON).find, true);
});

test('somebody signed in: every address of the profile keeps its page', () => {
  for (const [hash, expected] of [
    ['', '#/me/overview'], ['#/', '#/me/overview'], ['#/nothing', '#/me/overview'], ['#/constructor', '#/me/overview'],
    ['#/me', 'me me overview overview'], ['#/me/overview', 'me me overview overview'], ['#/me/stats/501', 'me me stats stats'], ['#/me/battles', 'me me battles battles'],
    ['#/me/achievements/501', 'me me overview achievements'], ['#/me/constructor', 'me me overview overview'],
    ['#/me/friends', 'me friends friends friends'], ['#/me/friends/requests', 'me friends requests friends'], ['#/me/friends/find', 'me friends find friends'],
    ['#/me/friends/blocks', 'me friends blocks friends'], [`#/me/friends/${FRIEND}`, 'me friends friends friends'], ['#/me/friends/501', 'me friends friends friends'],
    ['#/me/ratings', 'me ratings friends ratings'], ['#/me/ratings/all', 'me ratings all ratings'],
    ['#/me/settings', 'me account settings settings'], ['#/me/games', 'me account games games'], ['#/me/security', 'me account security security'],
    ['#/me/notifications', 'me bell notifications notifications'], ['#/me/moderation/cases', 'me account moderation moderation'],
  ]) assert.equal(told(hash, PERSON), expected, hash);
  assert.equal(place('#/me/stats/501', PERSON).arg, '501');
  assert.equal(place(`#/me/friends/${FRIEND}`, PERSON).person, FRIEND);
  for (const own of ['friends', 'requests', 'find', 'blocks', '501']) assert.equal(place('#/me/friends/' + own, PERSON).person, '');
});

test('a guest gets the open rating, an explanation, or the sign-in', () => {
  for (const hash of ['', '#/', '#/nothing', '#/constructor']) assert.equal(told(hash, GUEST), 'open ratings open -', hash);
  assert.equal(place('#/', GUEST).home, true);
  for (const [hash, tab] of [['#/me', 'me'], ['#/me/overview', 'me'], ['#/me/stats', 'me'], ['#/me/achievements/501', 'me'], ['#/me/friends', 'friends'],
    ['#/me/friends/find', 'friends'], [`#/me/friends/${FRIEND}`, 'friends'], ['#/me/ratings', 'ratings'], ['#/me/ratings/all', 'ratings']]) {
    assert.equal(told(hash, GUEST), `guest ${tab} - -`, hash);
  }
  for (const page of ['settings', 'games', 'security', 'notifications', 'moderation']) assert.equal(told('#/me/' + page, GUEST), '#/auth/login', page);
});

test('a session that could not be checked opens nothing personal by itself, and keeps the address of a page', () => {
  assert.equal(told('#/', UNKNOWN), 'open ratings open -');
  assert.equal(told('#/me/moderation/case/1', UNKNOWN), 'me account moderation moderation');
});

test('without a sign-in on the server the first page is the open rating', () => {
  assert.equal(told('#/', NO_SIGN_IN), 'open ratings open -');
  assert.equal(place('#/', NO_SIGN_IN).home, true);
});

test('every new home of an address is final', () => {
  for (const who of [PERSON, GUEST, NO_SIGN_IN, UNKNOWN]) {
    for (const hash of ['#/', '#/overall', '#/services', '#/account', '#/me/settings', '#/me/notifications']) {
      let next = place(hash, who), steps = 0;
      while (next.to && steps++ < 5) next = place(next.to, who);
      assert.ok(!next.to, hash);
    }
  }
});

test('the title of the tab names the section and the place', () => {
  const title = (hash, who = PERSON) => titleOf(place(hash, who));
  assert.equal(title('#/me/friends/requests'), 'Запити · Друзі · TankPulse');
  assert.equal(title('#/me/ratings'), 'Друзі · Рейтинги · TankPulse');
  assert.equal(title('#/me/notifications'), 'Сповіщення · TankPulse');
  assert.equal(title('#/me/overview'), 'Огляд · Мій профіль · TankPulse');
  assert.equal(title('#/marks'), 'Позначки · TankPulse');
  assert.equal(title('#/me/friends', GUEST), 'Друзі · TankPulse');
  assert.equal(title('#/', GUEST), 'TankPulse — статистика World of Tanks');
});

test('Wargaming gets only what can be a nick, never a friend code', () => {
  for (const nick of ['abc', 'Tank_ist_1', 'DEADBEEFCAFE', 'x'.repeat(24)]) assert.ok(nickLike(nick), nick);
  for (const no of ['ab', 'x'.repeat(25), 'два слова', 'a b c', 'Північ', '1a2b-3c4d-5e6f', '1a2b 3c4d 5e6f', '1a2b3c4d5e6f', '1A2B–3C4D–5E6F']) assert.ok(!nickLike(no), no);
  assert.ok(codeLike('1a2b-3c4d-5e6f'));
  // Letter by letter a code is a nick for a while.
  for (let n = 1; n < 12; n++) assert.ok(codeStart('1a2b3c4d5e6f'.slice(0, n)));
  for (const nick of ['Aster', 'tank_1', 'S11']) assert.ok(!codeStart(nick));
  assert.ok(!codeLike('T-34-85'));
});

test('tanks are found by the name, the exact one first, also typed with other letters', () => {
  const veh = { 1: { n: 'IS-7', t: 10 }, 2: { n: 'IS', t: 7 }, 3: { n: 'Obj. 907', t: 10 }, 4: { n: 'Maus', fn: 'Pz.Kpfw. VIII Maus', t: 10 } };
  assert.deepEqual(findTanks(veh, 'is', 4)[0], '2');
  assert.deepEqual(findTanks(veh, 'ис 7', 4), ['1']);
  assert.deepEqual(findTanks(veh, 'kpfw', 4), ['4']);
  assert.deepEqual(findTanks(veh, 'i', 4), []);
});
