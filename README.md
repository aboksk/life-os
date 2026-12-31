# LIFE OS

Держит курс от большой цели к сегодняшним делам: привычки, задачи, цели с шагами, напоминания, честная статистика и AI-помощник. Интерфейс на русском и английском, светлая и тёмная темы, работает от 360 px.

## Запуск на своём компьютере

Нужны Node.js 20.19+ и PostgreSQL 15+ (или Docker).

```powershell
npm install
npm run setup        # создаёт .env с ключами web push
npm run db:local     # отдельная база в .pgdata, порт 5433. С Docker: npm run db:up
npm run build
npm run db:migrate
npm run db:seed      # по желанию: демо-аккаунт demo@lifeos.test / demo-password
npm start            # http://localhost:3000
```

`npm start` поднимает сразу три процесса: API (4000), worker напоминаний и сайт (3000). Для разработки вместо `build` и `start` есть `npm run dev`. База продолжает работать после закрытия приложения, остановить её: `npm run db:local:stop`.

## Что подключается ключами

Приложение работает и без них: неподключённое так и подписано в настройках. Ключи лежат в `.env`, после правки перезапусти приложение.

| Что | Переменные | Как получить |
|---|---|---|
| Web push | `VAPID_*` | Создаёт `npm run setup`. Вне localhost нужен HTTPS, на iPhone сайт сначала добавляют на экран «Домой» |
| AI | `ANTHROPIC_API_KEY` | [platform.claude.com](https://platform.claude.com/settings/keys). Лимиты: `AI_DAILY_LIMIT` на человека, `AI_TOTAL_DAILY_LIMIT` на сервер |
| Telegram | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` | Напиши [@BotFather](https://t.me/BotFather) `/newbot`. Имя бота без `@`. Потом «Настройки → Напоминания → Подключить» |
| WhatsApp | `WHATSAPP_*` | [docs/WHATSAPP.md](docs/WHATSAPP.md) |

## Установка на сервер

> Docker-образы не проверены в сборке: на машине разработки Docker не запускается. Проверены синтаксис compose и отдельно серверная сборка сайта, которая попадает в образ.

1. Скопируй `.env.example` в `.env`, заполни `WEB_ORIGIN=https://твой-домен`, `INVITE_CODE` (придумай), `POSTGRES_PASSWORD` (только буквы и цифры) и ключи. `VAPID_*` можно создать на своём компьютере через `npm run setup`.
2. `docker compose --profile app up -d --build`. Миграции применятся сами.
3. Поставь перед портом 3000 обратный прокси с HTTPS. Для Caddy хватит:

```
твой-домен {
  reverse_proxy 127.0.0.1:3000
}
```

- Сайт, API и база доступны только с самого сервера, наружу смотрит прокси. Не открывай порты 3000 и 4000: тогда можно подделать IP и обойти лимиты входа.
- На HTTPS без `INVITE_CODE` регистрация закрыта, чтобы чужие не тратили твой AI-ключ. Открыть всем: `OPEN_REGISTRATION=true`.
- Копия базы: `docker compose exec db pg_dump -U lifeos lifeos > backup.sql`.
- Держи один экземпляр API: счётчики попыток входа хранятся в памяти. Worker можно запустить в нескольких копиях, дублей не будет.

## Устройство

```
apps/web        Next.js: интерфейс, service worker, политика безопасности
apps/api        NestJS: REST API и отдельный процесс worker для напоминаний
packages/core   Расписания, проценты и серии. Чистые функции без базы и сети
packages/db     Схема Prisma и миграции
e2e             Сценарии Playwright
```

Почему так: [docs/SPEC.md](docs/SPEC.md). API: [docs/API.md](docs/API.md). Тесты и ограничения: [docs/TESTING.md](docs/TESTING.md).

## Проверки

```powershell
npm test             # ядро и API на настоящем PostgreSQL, базы lifeos_test_*
npm run lint
npm run typecheck
$env:PW_CHANNEL='msedge'; npm run test:e2e   # после npm run build, порты 3100 и 4100
```

Новый язык: добавь файл в `apps/web/messages`, код в `LOCALES` (`packages/core/src/contracts.ts`) и `apps/web/i18n/locales.ts`, тексты напоминаний в `apps/api/src/notifications/texts.ts`.

Дизайн сделан по методике [unslop](https://x.com/heydamir) Дамира Соколовского, CC BY 4.0.
