# Передача роботи

## Метадані сесії
2026-12-21 · Codex · codex/tankpulse-foundation · база 4afe2f4 · Phase 01 · погодження рішень · COMPLETED

## Мета
Передати погоджені межі 02 без змін трекера.

## Виконано
Перевірено чисту main і різницю з origin/main (оновлення популярності). Гілку створено від origin/main 11176d6. Завершено 00 і 01, зафіксовано контракти, схему, ризики та план переходу.

## У роботі
Нічого. Phase 02 не розпочато.

## Залишилось
Фази 02–12 за [планом](project-docs/USER_SYSTEM_ROADMAP.md). При переході звір локальний HEAD з origin/codex/tankpulse-foundation.

## Змінені файли
AGENTS.md і CLAUDE.md — правила, PROGRESS.md і HANDOFF.md — стан, DECISIONS.md — ADR, project-docs/ — TESTING і USER_SYSTEM_ROADMAP, аудит, модель даних та план міграції (посилання нижче).

Уточнення після аудиту охоплюють AGENTS, DECISIONS, PROGRESS, HANDOFF та чотири USER_SYSTEM_*.md. База 4afe2f4, актуальний SHA взяти з Git.

## Перевірки
Git перевірено, node --test tests/*.test.mjs — 48/48. Python 2.7 — offline, sender, core_stub пройшли. Логічно перевірено відновлення за AGENTS → PROGRESS → HANDOFF → Git → ADR та план. Інший агент і рендер Mermaid не запускались, mmdc відсутній. Перевірено відносні посилання, структуру Mermaid, diff і шаблони секретів. Live, браузер, WG-вхід та міграції не перевірялися в межах документаційної сесії.

## Відомі проблеми
Деактивація не приховує історію. Глобальна унікальність WG ID невідома.

## Рішення
[ADR-001–007 ACCEPTED](DECISIONS.md).

Почати лише з EU, ключ (region,account_id), два спільні слоти. Після доказу WG автоматично активувати чинний збір з окремими паузами. BattleSync не доказ. Незалежні правила приватності на сервері до відкриття прив’язок. До 03 перевірити Pages/Workers і попередити про потребу домену. Деталі PROPOSED перевіряти окремо.

## Середовище
PowerShell, Node 26.15.0. Доступ до production не перевірявся.

## Наступна дія
Після нової команди «Продовжуй» звірити запропоновані обмеження ядра з worker/schema.sql перед підготовкою тестів Phase 02.

## Потрібні файли
[Архітектура](project-docs/USER_SYSTEM_ARCHITECTURE.md) · [БД](project-docs/USER_SYSTEM_DATABASE.md) · [Міграція](project-docs/USER_SYSTEM_MIGRATION.md) · [Тести](project-docs/TESTING.md).
