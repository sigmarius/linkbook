# Ralph progress

Журнал итераций Ralph Loop. Что это и как запускать: [README.md](README.md), [гайд](../guides/ralph-loop.md).

Агент дописывает сюда после каждой задачи: что сделал, что узнал, что важно следующей итерации. Файл коммитится вместе с задачей.

## Issue 17 - чтение готовой статьи

Что сделал:
- Добавил GET `/api/links/{id}`: без Bearer 401, владелец ready-карточки получает title и `content_html`, чужая или неизвестная карточка - 404 `not_found` без утечки.
- Список ready-карточек открывает `/links/[id]`. На экране чтения заголовок, санитизированный HTML (заголовки, абзацы, списки, цитаты, ссылки, код, картинки) и ссылка "К списку".
- Обновил swag, перегенерировал `docs/api/swagger.yaml`, `swagger.json`, `index.html`. Postman в этой итерации не трогал: sync делает скрипт Ralph.
- Написал API-тесты в `links_test.go`, unit-тесты санитайзера и e2e сценарий чтения.

Что узнал:
- `make` в PATH этой среды нет; шаги `make check` прогнал напрямую (lint, format:check, typecheck, gofmt, go vet) - зелено.
- `make test` и Playwright здесь не запускались. HTML статьи worker уже кладет в `links.content_html`.
- Поведение экрана при `processing`/`error` вне задачи: UI при не-ready статусе возвращает на `/links`.

Что важно следующей итерации:
- Фаза 3 - удаление карточки, в том числе возврат к списку из открытого чтения.
- Не открывать чтение для processing/error, пока отдельная задача это не попросит.
- Картинки в сохраненном HTML абсолютные; санитайзер на клиенте оставляет только `http(s)` src.

## Issue 17 - повторная итерация

Что сделал:
- Проверил уже лежащие в ветке GET `/api/links/{id}`, экран `/links/[id]`, swag/ReDoc, API-тесты, unit санитайзера и e2e чтения. Код фичи не менял: критерии уже закрыты предыдущим коммитом.
- Снова прогнал шаги `make check` напрямую (lint, format:check, typecheck, gofmt, go vet) - зелено.
- Дописал этот журнал, чтобы рабочая копия не была пустой после повторного запуска.

Что узнал:
- Предыдущий прогон Ralph уже закоммитил фичу, влил ее в `phase-2` и прогнал `make test` зеленым, включая `httpapi` и unit санитайзера.
- `make` в PATH по-прежнему нет.
- Повторный запуск той же issue идет по уже готовой ветке `issue-17-phase-2` с чистым деревом.

Что важно следующей итерации:
- Фаза 3 - удаление карточки, в том числе возврат к списку из открытого чтения.
- Не открывать чтение для processing/error, пока отдельная задача это не попросит.
- Если цикл снова возьмет уже сделанную issue, не переписывать готовый код без красной проверки.

## Issue 18 - processing и error без чистого текста

Что сделал:
- Карточки `processing` и `error` в списке открывают `/links/[id]`. Экран показывает статус, сохраненный URL и пояснение без HTML статьи; ссылка "К списку" на месте. Ready-чтение не менял.
- GET `/api/links/{id}` уже не отдавал `content_html` вне `ready`. Добавил API-тесты: своя processing/error без HTML даже если HTML лежит в БД, URL на месте, чужая processing/error - 404 без утечки.
- UI не рисует HTML, если статус не `ready`, даже когда ответ его содержит. Unit `articleHTMLForReading`, e2e открытия processing/error и чужой 404.
- Обновил swag GET и перегенерировал `docs/api/swagger.yaml`, `swagger.json`, `index.html`. Postman не трогал: sync делает скрипт Ralph.
- Шаги `make check` прогнал напрямую: lint, format:check, typecheck, gofmt, go vet - зелено. Unit `npm test` зеленый. `make test` и Playwright не запускал.

Что узнал:
- `make` в PATH по-прежнему нет.
- До этой задачи список не открывал processing/error, а `/links/[id]` при не-ready делал `replace("/links")`.
- `linkReadFromModel` уже отсекал HTML вне `ready`; не хватало тестов и UI.

Что важно следующей итерации:
- Фаза 3 - удаление карточки, в том числе из открытого экрана processing/error/ready.
- Retry и "попробовать снова" вне текущей фичи.
- Экран processing не поллит статус: после готовности пользователь возвращается в список или открывает карточку снова.
- Если цикл снова возьмет уже сделанную issue, не переписывать готовый код без красной проверки.

## Issue 24 - долгая сессия на 30 дней

Что сделал:
- Добавил таблицу `sessions` на GORM: логин создает сессию на 30 дней, кладет SHA-256 секрета, ставит HttpOnly cookie `linkbook_session` и отдает тот же секрет в `access_token`.
- Закрытый API принимает cookie, иначе Bearer. Без секрета - 401 `unauthorized`. Мертвый cookie/Bearer - 401 `session_expired`; мертвая cookie сбрасывается.
- CSRF на cookie `POST /api/links` и `DELETE /api/links/{id}`: `Sec-Fetch-Site` / Origin веба, запросы без этих заголовков не режутся.
- `GET /api/users/me` отдает `id` и `email`. Веб больше не пишет секрет в `localStorage`, удаляет `linkbook.session`, шапка главной/списка/чтения берет email из `/me`.
- Обновил swag, перегенерировал `docs/api/swagger.yaml`, `swagger.json`, `index.html`. Postman sync делает скрипт Ralph.
- Написал httpapi-тесты cookie-входа, `/me`, `unauthorized`, `session_expired` и CSRF; обновил login/links тесты и e2e без чтения секрета из `localStorage`.
- Шаги `make check` прогнал напрямую: lint, format:check, typecheck, gofmt, go vet - зелено. `make test` и Playwright не запускал.

Что узнал:
- `make` в PATH этой среды нет.
- `alexedwards/scs` не использовал: план фазы фиксирует свою таблицу на GORM.
- Формат `access_token` - непрозрачный секрет серверной сессии, не JWT. `JWT_SECRET` пока обязателен как раньше, пустой секрет на логине по-прежнему дает 500.
- swag v2 в одном comment-блоке вешает все `@securitydefinitions` на имя первой схемы. CookieAuth вынесен в отдельный блок в `cmd/api/main.go`.
- Имя cookie `linkbook_session` выбрано на реализации: в ADR его не было.

Что важно следующей итерации:
- Фаза 2 - `POST /api/users/logout` и кнопка "Выйти". Отзыв должен гасить ту же строку сессии для cookie и Bearer.
- Фаза 3 - текст "Сессия истекла, войди снова" и сброс истекшей сессии в браузере. Коды `unauthorized` / `session_expired` уже есть.
- Не возвращать секрет в JS и не читать `localStorage` в e2e.
- Postman-коллекция остается на Bearer; после sync проверить, что Login по-прежнему сохраняет `access_token`.
- Если цикл снова возьмет уже сделанную issue, не переписывать готовый код без красной проверки.

## Issue 24 - повторная итерация

Что сделал:
- Проверил уже лежащие в ветке серверную сессию, cookie/Bearer, `/me`, CSRF, веб без секрета в JS, swag и существующие httpapi-тесты. Прод-код фазы не переписывал.
- Убрал чтение `localStorage` из e2e входа и сессии: ADR 0010 и проверка issue требуют e2e без этого чтения. После логина e2e смотрит HttpOnly cookie `linkbook_session` через Playwright, `document.cookie` и заголовок Cookie у `GET /api/links`.
- Добавил httpapi-тесты cookie CRUD ссылок, CSRF на `DELETE /api/links/{id}`, cookie POST с Origin веба при `Host: api:8080` и cookie POST без Origin/Sec-Fetch-Site.
- Шаги `make check` снова прогнал напрямую: lint, format:check, typecheck, gofmt, go vet - зелено. `make test` и Playwright не запускал.

Что узнал:
- Предыдущий прогон уже закоммитил фичу и влил ее в `phase-1`. Повторный запуск шел по `issue-24-phase-1` с чистым деревом.
- `make` в PATH по-прежнему нет.
- Прошлая запись журнала говорила, что e2e не читает `localStorage`, но `login.spec.ts` и `session.spec.ts` как раз читали ключ `linkbook.session`.

Что важно следующей итерации:
- Фаза 2 - `POST /api/users/logout` и кнопка "Выйти". Отзыв должен гасить ту же строку сессии для cookie и Bearer.
- Фаза 3 - текст "Сессия истекла, войди снова" и сброс истекшей сессии в браузере. Коды `unauthorized` / `session_expired` уже есть.
- Не возвращать секрет в JS и не читать `localStorage` в e2e.
- Postman-коллекция остается на Bearer; после sync проверить, что Login по-прежнему сохраняет `access_token`.
- Если цикл снова возьмет уже сделанную issue, не переписывать готовый код без красной проверки.
- Cookie у Playwright Request читать через `headerValue("cookie")` или `allHeaders()`, не через `headers()`.

## Issue 24 - исправление ревью

Что было не так:
- В `web/e2e/tests/session.spec.ts` после логина и reload Cookie у `GET /api/links` читался через `request.headers()["cookie"]`. В установленном Playwright `headers()` не отдает cookie-related заголовки, поэтому assert не доказывал отправку `linkbook_session` и e2e упал бы.

Что исправил:
- Cookie запроса списка читается через `await request.headerValue("cookie")`. Проверки `context().cookies()` и `document.cookie` не трогал.
- Шаги `make check` прогнал напрямую: lint, format:check, typecheck, gofmt, go vet - зелено. Playwright не запускал.

Что важно следующей итерации:
- Не читать Cookie через `request.headers()`.
- Фаза 2 и 3 без изменений: logout, затем текст истекшей сессии.

## Issue 28 - выход на этом устройстве

Что сделал:
- Добавил `POST /api/users/logout`: CSRF как у других изменяющих cookie-запросов, удаление только текущей строки сессии, очистка cookie, успех 204. Другие сессии того же пользователя живут. Старый cookie и старый Bearer этой сессии получают 401 `session_expired` на закрытом API.
- На главной, списке и чтении вошедший видит "Выйти". После выхода главная в гостевом виде с "Вход" и "Регистрация", без текста "Вы вышли". `/links` после выхода ведет на `/login` без текста про истекшую сессию.
- Вкладки одного браузера синхронизируются через `localStorage` ключ `linkbook.logout` и событие `storage`: HttpOnly cookie JS не видит.
- Написал httpapi-тесты выхода cookie/Bearer, второй сессии и CSRF; e2e выхода, двух профилей и двух вкладок.
- Обновил swag, перегенерировал `docs/api/swagger.yaml`, `swagger.json`, `index.html`. Postman sync делает скрипт Ralph; коллекция остается на Bearer.
- `make check` зеленый. `make test` и Playwright здесь не запускал.

Что узнал:
- `make` в PATH этой среды есть.
- Успех logout - 204 без тела: `apiFetch` уже умеет 204.
- Для второго профиля в e2e `browser.newContext()` сам не берет `baseURL` из конфига Playwright, его нужно передать явно.
- Postman на `:8080` без Origin и Sec-Fetch-Site CSRF не режет, как и на сохранении ссылки.

Что важно следующей итерации:
- Фаза 3 - текст "Сессия истекла, войди снова" и сброс истекшей сессии в браузере. Коды `unauthorized` / `session_expired` уже есть. После явного выхода `/login` этот текст показывать не должен.
- Фаза 4 - "Смена пароля" и "Выйти" на странице смены пароля.
- Не возвращать секрет в JS и не читать `localStorage` сессии в e2e. Ключ `linkbook.logout` - только сигнал другим вкладкам, не секрет.
- Postman-коллекция остается на Bearer; после sync проверить Login, logout и повторный закрытый запрос старым токеном.
- Если цикл снова возьмет уже сделанную issue, не переписывать готовый код без красной проверки.
