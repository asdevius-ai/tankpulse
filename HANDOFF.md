# Передача роботи

## Метадані сесії
2026-12-21 · Codex · codex/tankpulse-foundation · база ba1aa2f · Phase 01 · аудит і проєктування · COMPLETED

## Мета
Описати архітектуру без зміни трекера.

## Виконано
Перевірено чисту main і різницю з origin/main (оновлення популярності). Гілку створено від origin/main 11176d6. Завершено 00 і 01, зафіксовано контракти, схему, ризики та план переходу.

## У роботі
Нічого. Phase 02 не розпочато.

## Залишилось
Фази 02–12 за [планом](project-docs/USER_SYSTEM_ROADMAP.md). Для іншого середовища потрібна дозволена синхронізація гілки, push не виконувався.

## Змінені файли
AGENTS.md і CLAUDE.md — правила, PROGRESS.md і HANDOFF.md — стан, DECISIONS.md — ADR, project-docs/ — TESTING і USER_SYSTEM_ROADMAP, аудит, модель даних та план міграції (посилання нижче).

## Перевірки
Git перевірено, node --test tests/*.test.mjs — 48/48. Python 2.7 — offline, sender, core_stub пройшли. Логічно перевірено відновлення за AGENTS → PROGRESS → HANDOFF → Git → ADR та план. Інший агент і рендер Mermaid не запускались, mmdc відсутній. Перевірено відносні посилання, структуру Mermaid, diff і шаблони секретів. Live, браузер, WG-вхід та міграції не перевірялися в межах документаційної сесії.

## Відомі проблеми
Деактивація не приховує історію. Глобальна унікальність WG ID невідома.

## Рішення
[ADR-001–003 ACCEPTED, ADR-004 PROPOSED](DECISIONS.md).

## Середовище
PowerShell, Node 26.15.0. Доступ до production не перевірявся.

## Наступна дія
Після нової команди «Продовжуй» звірити запропоновані обмеження ядра з worker/schema.sql перед підготовкою тестів Phase 02.

## Потрібні файли
[Архітектура](project-docs/USER_SYSTEM_ARCHITECTURE.md) · [БД](project-docs/USER_SYSTEM_DATABASE.md) · [Міграція](project-docs/USER_SYSTEM_MIGRATION.md) · [Тести](project-docs/TESTING.md).
