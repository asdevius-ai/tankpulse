// The rules of moderation as data, used by the Worker and by the pages. The words and the table are those of
// project-docs/MODERATION_RULES.md, and the limits of a moderator are repeated by the trigger sanction_scale of
// migration 0011: tests/moderation-rules.test.mjs holds the three together.

// A measure is [kind, days]: 0 days is something done once, null is without a term. 'text' stands for the name,
// the description or both, whichever broke the rule.
export const RULES = [
  { n: 1, name: 'Непристойне ім’я чи опис', short: 'Мат, образа, сексуальний вміст або реклама в імені чи описі',
    what: 'Мат, зокрема замаскований цифрами чи крапками. Образа іншої людини. Сексуальний вміст. Реклама, продаж акаунтів, золота чи прокачки',
    words: ['Прибрати й попередити', 'Прибрати, 30 днів не можна змінити', 'Блокування 7 днів'],
    steps: [[['text', 0], ['warning', 0]], [['text', 30]], [['suspension', 7]]] },
  { n: 2, name: 'Видавання себе за іншого', short: 'Прикидається командою сайту, Wargaming або іншим гравцем',
    what: 'Ім’я чи опис, за яким людину приймуть за команду TankPulse, працівника Wargaming або іншого справжнього гравця чи стримера',
    words: ['Прибрати ім’я й попередити', 'Блокування 30 днів', 'Назавжди'],
    steps: [[['text', 0], ['warning', 0]], [['suspension', 30]], [['suspension', null]]] },
  { n: 3, name: 'Набридання запитами', short: 'Знову й знову надсилає запити в друзі',
    what: 'За 30 днів на запити поскаржились троє різних людей, або хтось поскаржився знову після попередження. Одна перша скарга — лише попередження',
    words: ['Без нових запитів 7 днів', 'Без нових запитів 30 днів', 'Блокування 30 днів'],
    steps: [[['social', 7]], [['social', 30]], [['suspension', 30]]] },
  { n: 4, name: 'Погрози й ненависть', short: 'Погрожує насильством або принижує за походження, віру, стать',
    what: 'Погроза насильством людині чи її близьким. Приниження за національність, расу, віру, стать, орієнтацію чи інвалідність. Нацистські символи й гасла. Заклик до насильства',
    words: ['Блокування 30 днів', 'Назавжди', '—'],
    steps: [[['suspension', 30]], [['suspension', null]]] },
  { n: 5, name: 'Шахрайство', short: 'Випрошує пароль, код чи гроші, дає підроблене посилання',
    what: 'Випрошування пароля, коду чи грошей. Посилання на підроблений сайт',
    words: ['Назавжди', '—', '—'], steps: [[['suspension', null]]] },
  { n: 6, name: 'Фальшиві профілі', short: 'Обходить блокування або розсилає запити з багатьох профілів',
    what: 'Профілі, створені, щоб обійти блокування, набридати людям чи накручувати рейтинг. Масова розсилка запитів чи запрошень',
    words: ['Назавжди', '—', '—'], steps: [[['suspension', null]]] },
  { n: 7, name: 'Злам і підробка', short: 'Намагається зламати сайт або підробляє бої',
    what: 'Спроба зламати сайт чи зайти в чужий профіль. Підроблені бої або статистика',
    words: ['Назавжди', '—', '—'], steps: [[['suspension', null]]] },
  // By itself, without a decision and without a sanction: see report_insert in migration 0011.
  { n: 8, name: 'Неправдиві скарги', short: '', automatic: true,
    what: 'Три скарги за рік, які команда позначила завідомо неправдивими',
    words: ['30 днів без скарг', 'Так само', 'Так само'], steps: [] },
];
export const OTHER = 0; // a report about something that no rule names
export const KINDS = ['warning', 'name', 'bio', 'social', 'suspension'];
export const MODERATOR_SUSPENSION = 7;
export const MODERATOR_DAYS = 30;
export const rule = (n) => RULES.find((r) => r.n === n && !r.automatic);

// What the table says for the step-th time. After its last column the last one stays. `ready` is for rule 3:
// three different people within 30 days, or somebody again after a warning.
export function table(n, step, ready = true) {
  if (n === 3 && !ready) return [['warning', 0]];
  const { steps } = rule(n);
  return steps[Math.min(step, steps.length) - 1];
}

// Whether the table asks for more than a moderator may do alone: then the case goes to the administrator.
export const beyond = (n, step, ready = true) => table(n, step, ready)
  .some(([kind, days]) => kind === 'suspension' && (days === null || days > MODERATOR_SUSPENSION));

// What a moderator may do: exactly what the table says, or milder. `passing` is together with handing the case over.
export function moderatorMay(n, step, [kind, days], { ready = true, passing = false } = {}) {
  if (kind === 'suspension') {
    return days !== null && days > 0 && days <= MODERATOR_SUSPENSION
      && (beyond(n, step, ready) ? passing : n === 1 && step >= 3);
  }
  if (passing) return false;
  if (kind === 'warning') return days === 0;
  if (kind === 'social') {
    const most = n === 3 ? (ready ? (step === 1 ? 7 : 30) : 0) : n > 3 ? 30 : 0;
    return days !== null && days > 0 && days <= most;
  }
  if (n === 3 || days === null) return false;
  return days === 0 || (days <= MODERATOR_DAYS && (n > 3 || step >= 2));
}
