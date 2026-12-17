import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, matchTitle, normName, parseChapters } from '../scripts/korben-lib.mjs';

const idx = buildIndex([
  [1, 'Kolczatka'],
  [2, 'T110E4'],
  [3, 'Объект 452К'],
  [3, 'Об. 452К'],
  [4, 'T26E5'],
  [5, 'T26E5 Patriot'],
  [6, 'ИС-7'],
  [7, 'Объект 279 (р)'],
  [8, 'AMX 50 Foch B'],
  [9, '8,8 cm Pak 43 Jagdtiger'],
  [10, 'Jagdtiger'],
  [11, 'KB-52'],
  [12, 'leKpz Borkenkäfer'],
  [12, 'Borkenkäfer'],
  [13, 'E 100'],
]);

test('normName treats look-alike Cyrillic letters and diacritics as Latin', () => {
  assert.equal(normName('Т110Е4'), normName('T110E4'));
  assert.equal(normName('KБ-52'), normName('КБ-52'));
  assert.equal(normName('ОБЪЕКТ 279 Р'), normName('Объект 279 (р)'));
  assert.equal(normName('Borkenkäfer'), 'borkenkafer');
});

test('matchTitle finds the tank after the slogan', () => {
  assert.deepEqual(matchTitle('ДУРЯТ ТАНКИСТОВ МНОГО ЛЕТ - Kolczatka', idx), [1]);
  assert.deepEqual(matchTitle('ЭТО НЕ ТРЕУГОЛЬНИК - Т110Е4', idx), [2]);
  assert.deepEqual(matchTitle('КРАСИВЫЙ АППАРАТ - ОБЪЕКТ 452К', idx), [3]);
  assert.deepEqual(matchTitle('ГЛАВНОЕ ПОЗОРИЩЕ - ОБЪЕКТ 279 Р', idx), [7]);
  assert.deepEqual(matchTitle('ЕГО АПНУЛИ ИЛИ ПОНЕРФИЛИ? - Borkenkäfer - ЛЕГКИЙ ТАНК 11 УРОВНЯ', idx), [12]);
});

test('matchTitle prefers the longest exact name and falls back to the first part', () => {
  assert.deepEqual(matchTitle('КАК Я ЕГО ЛЮБИЛ - Т26Е5 - T26E5 Patriot', idx), [5]);
  assert.deepEqual(matchTitle('ИС-7 - САМАЯ БРАКОВАННАЯ РАКЕТА', idx), [6]);
});

test('matchTitle fallback accepts close names but not other models', () => {
  assert.deepEqual(matchTitle('УЛЬТРА ЖИР, ОТВЕЧАЮ - FOCH B', idx).length, 0); // "foch b" is too short a share of the name
  assert.deepEqual(matchTitle('ВОТ ЭТО ДАПАЭМ! - Jagdtiger 8,8', idx), []);
  assert.deepEqual(matchTitle('ПРОГРЕВ ТАНКИСТА - Waffenträger auf E 100', idx), []);
  assert.deepEqual(matchTitle('С НОВЫМ ГОДОМ!', idx), []);
});

test('parseChapters reads build timecodes from a description', () => {
  const desc = 'Таймкоды\n0:00 - Приветствие, немного о танке\n2:27 - Оборудование\n2:54 - Полевая модернизация\n3:17 - Перки экипажа\n3:57 - Полный разбор брони\n4:28 - Плюсы и минусы танка\n1:05:30 - Второй бой';
  assert.deepEqual(parseChapters(desc), { eq: 147, fm: 174, cr: 197, ar: 237, pc: 268 });
  assert.deepEqual(parseChapters('без таймкодов'), {});
});

test('matchTitle tells tanks apart by hyphens when their names normalize alike', () => {
  const twins = buildIndex([[1, 'T-34'], [2849, 'T34'], [3873, 'T29'], [47873, 'T-29']]);
  assert.deepEqual(matchTitle('ЛЕГЕНДАРНЫЙ КУСОК - T34', twins), [2849]);
  assert.deepEqual(matchTitle('КУСОК НАВСЕГДА - Т34', twins), [2849]);
  assert.deepEqual(matchTitle('ЛУЧШИЙ ТАНК 7 УРОВНЯ - Т29 - ГАЙД', twins), [3873]);
  assert.deepEqual(matchTitle('СТАРИЧОК - Т-34', twins), [1]);
});
