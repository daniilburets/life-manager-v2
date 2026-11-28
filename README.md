# Менеджер управления жизнью 2.0 (MVP)

Персональное Local-First PWA-приложение на стеке **React + TypeScript + Vite + Tailwind CSS + Dexie.js + Supabase**, подготовленное к развертыванию на **GitHub Pages + Supabase** строго по ТЗ 2.0 (MVP).

## Что внутри
- **Фронтенд (PWA, ч/б минимализм на дизайн-токенах):** `src/` — Local-First хранилище IndexedDB (`Dexie.js`), очередь синхронизации `sync_queue` (Last-Write-Wins по `updated_at`), Realtime-подписка на активный таймер, 5 активных метрик в шапке (Опыт, Сапфиры, Деньги, Физ. и Псих. здоровье), адаптивный Sidebar/Drawer и все активные модули § 3 (Дашборд, Задачи, Проекты, Микросферы, Встроенный таймер, Трекер дня/привычек со слотом под будущий виджет, Настроение с 7 HEX-цветами, Финансы с 17 счетами и «Умным чеком» без QR/OCR, Wish-лист, Склад/Расходники, Питание, Чтение, Корреляционная матрица).
- **Схема БД Supabase:** `supabase/migrations/001_initial_schema.sql` — 29 таблиц § 5, RLS (`auth.uid() = user_id`), триггеры `updated_at`, уникальный частичный индекс активного таймера, 6 SQL Views и RPC `seed_initial_user_data()` (14 сфер, 17 счетов, 5 метрик и базовые правила).
- **Edge Functions:** `supabase/functions/sync-google-calendar` (односторонняя выгрузка задач в Google Calendar) и `supabase/functions/fetch-weather-daily` (Open-Meteo по `pg_cron`).
- **Миграция из Google Sheets:** `scripts/migrate-from-sheets.mjs` (порядок загрузки по FK + режим `--dry-run`).
- **Деплой:** `.github/workflows/deploy.yml` для автоматической публикации на GitHub Pages.

---

## Пошаговое развертывание (Supabase + GitHub Pages)

### Шаг 1. Настройка Supabase
1. Откройте ваш проект в [Supabase Dashboard](https://supabase.com/dashboard).
2. Перейдите в **SQL Editor** → создайте новый запрос → вставьте содержимое файла `supabase/migrations/001_initial_schema.sql` и нажмите **Run**.
3. Перейдите в **Authentication → Providers → Email** и **отключите** публичную регистрацию (*Confirm email / Disable signups* — оставьте вход только для вручную созданного пользователя, § 1.3).
4. Перейдите в **Authentication → Users → Add user** и создайте свой единственный аккаунт владельца (email + пароль).
5. В **Project Settings → API** скопируйте:
   - `Project URL` (`VITE_SUPABASE_URL`)
   - `anon public` ключ (`VITE_SUPABASE_ANON_KEY`)

### Шаг 2. Публикация на GitHub Pages
1. Распакуйте архив и инициализируйте репозиторий:
   ```bash
   cd life-manager-v2
   git init
   git add .
   git commit -m "Initial MVP v2.0"
   git branch -M main
   git remote add origin https://github.com/<ВАШ_ЛОГИН>/<ИМЯ_РЕПОЗИТОРИЯ>.git
   git push -u origin main
   ```
2. В настройках репозитория на GitHub откройте **Settings → Secrets and variables → Actions → New repository secret** и добавьте два секрета:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
3. Откройте **Settings → Pages → Build and deployment → Source** и выберите **GitHub Actions**.
4. Запустите workflow во вкладке **Actions** (или сделайте любой push в `main`). После завершения сборки приложение станет доступно по адресу `https://<ВАШ_ЛОГИН>.github.io/<ИМЯ_РЕПОЗИТОРИЯ>/`.
5. Откройте сайт на телефоне (Safari на iOS → «Поделиться» → «На экран Домой», либо Chrome на Android → «Установить приложение»).

### Шаг 3. Локальный запуск для доработки
```bash
cp .env.example .env
# заполните VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY в .env
npm install
npm run dev
```

### Шаг 4. Подключение Edge Functions (опционально после старта)
Через [Supabase CLI](https://supabase.com/docs/guides/cli):
```bash
supabase functions deploy sync-google-calendar
supabase functions deploy fetch-weather-daily
supabase secrets set GOOGLE_SERVICE_ACCOUNT_JSON='...' TASKS_CALENDAR_ID='c3c3777eec7193e49cd74430e03b0ff41da0b9e607337ec35b238e39fe1a4c1a@group.calendar.google.com'
```
Затем в Supabase Dashboard → **Database → Webhooks** создайте триггер на таблицу `public.task` (INSERT/UPDATE) на URL функции `sync-google-calendar`, а для `fetch-weather-daily` настройте ежедневный запуск в `pg_cron`.
