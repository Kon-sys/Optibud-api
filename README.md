# OptiBud

OptiBud ведёт семейный бюджет в BYN. Веб-клиент Next.js обращается к FastAPI и PostgreSQL. Операции поступают через Transactional Outbox и Kafka в Spark Structured Streaming, а аналитические слои сохраняются в Parquet. Категоризация, прогноз и выявление аномалий используют ML Service. Помощник обращается к локальной Ollama.

## Подготовка MacBook

- Нужен Apple Silicon, macOS, Git, Make, Python 3 и Docker Desktop с Compose v2 или новее. Git и Make можно установить через `xcode-select --install`. Проверьте наличие команд `git --version`, `make --version` и `python3 --version`. [Git для macOS](https://git-scm.com/install/mac)
- Установите Docker Desktop для Apple Silicon и откройте его. Дождитесь, пока `docker info` начнёт возвращать сведения о сервере. Интернет нужен при первом скачивании контейнеров, зависимостей и модели Ollama. Освободите место для образов, кэша сборки и данных. [Docker Desktop для Mac](https://docs.docker.com/desktop/setup/install/mac-install/)
- Установите Ollama и убедитесь, что `ollama --version` выполняется в терминале. Модель `qwen3:4b-instruct` занимает около 2,5 ГБ на диске. [Ollama для macOS](https://ollama.com/download/mac) · [Модель](https://ollama.com/library/qwen3:4b-instruct)
- Проверочный профиль поддерживает ARM64. Для полного локального стека с Docker Desktop, Spark, Ollama и браузером ориентируйтесь на Mac с 16 ГБ RAM. На M2 с 8 ГБ сборка и локальный ответ модели могут замедлиться из-за нехватки памяти. Для проверки используйте обычный профиль `make start` и небольшой пакет Spark.

Node.js и Python-пакеты приложения устанавливаются в контейнерах. Хостовый Node.js нужен для локальных frontend-тестов и режима `make web-local`.

## Быстрый запуск из GitHub

В следующем блоке уже предполагается, что Docker Desktop открыт и CLI Ollama установлен. Выполняйте команды в новой директории клона.

```sh
git clone --branch product-completion --single-branch https://github.com/Kon-sys/Optibud-api.git
cd Optibud-api
make configure
shasum -a 256 -c deployment/SHA256SUMS
cp -n deployment/models/* .runtime/models/
python3 scripts/ollama.py
until curl -fsS http://127.0.0.1:11434/api/tags >/dev/null 2>&1; do sleep 1; done
ollama pull qwen3:4b-instruct
make start
docker compose up -d --no-build --wait --wait-timeout 180
make demo
open http://127.0.0.1:3300/app/overview
```

`make configure` создаёт локальные каталоги и закрытый `.env` с уникальными секретами. `.env.example` показывает имена переменных. Если вы готовите конфигурацию вручную, заполните четыре обязательных секрета. `make configure` сохраняет существующий `.env`.

`make start` собирает образы и запускает Compose. Сервис `migrate` ждёт PostgreSQL, выполняет `alembic upgrade head` и загружает начальные справочники через `app.seed`. `Exited (0)` у `migrate` означает успешное завершение. После подготовки новый пользователь может зарегистрироваться, получить письмо подтверждения в Mailpit и войти.

| Сервис | Адрес |
|---|---|
| Веб-приложение | [127.0.0.1:3300](http://127.0.0.1:3300/) |
| Backend и готовность БД | [127.0.0.1:8804/health/ready](http://127.0.0.1:8804/health/ready) |
| Swagger | [127.0.0.1:8804/docs](http://127.0.0.1:8804/docs) |
| Mailpit | [127.0.0.1:8825](http://127.0.0.1:8825/) |
| Админка | [127.0.0.1:3300/app/admin](http://127.0.0.1:3300/app/admin) |
| Ollama | [127.0.0.1:11434/api/tags](http://127.0.0.1:11434/api/tags) |

Внутри сети Compose используются `postgres:5432`, `kafka:9092`, `ml:8001` и `mail:1025` для SMTP. Админка доступна демонстрационному аккаунту при стандартном `ENABLE_LOCAL_DEMO_ADMIN=1`.

## Демо, ML и помощник

`make demo` создаёт синтетическую семью, историю доходов и расходов, бюджет, цели и согласие на помощника. Войдите как `demo@optibud.local`. Пароль генерируется на вашем компьютере и хранится в `.runtime/demo-password`. После генерации истории откройте «Аналитика → Прогноз» и нажмите «Пересчитать». Аномалии, рекомендации и графики рассчитываются по созданным данным. Потоковый снимок Spark может появиться позже сводки PostgreSQL.

В `deployment/models/` сохранены готовые версии классификатора `categorization-eccc226b715e`, Isolation Forest `isolation-28dd1bed7252` и кластеризации `clusters-02e6010a88a2`. Файлы `.joblib` содержат обученные на синтетических данных объекты и метаданные, соседние `.json` содержат настройки и фактические метрики. Скопируйте их до первого запуска, как показано выше. При повторном запуске `.runtime/models` уже содержит модели. Прогноз строится по месячным данным при запросе к ML Service.

```sh
docker compose exec -T ml python -c 'from urllib.request import urlopen; print(urlopen("http://127.0.0.1:8001/health").read().decode())'
ollama list
python3 scripts/check_live.py --ai
```

Последняя команда проверяет демо-вход, потоковый снимок, прогноз, аномалии, рекомендации, состояние сервисов и ответ Ollama. Доступность классификатора можно проверить в панели «Система → Модели» и на новой операции «прокат коньков» с автоматической категорией. Помощник также доступен в «Помощник» кабинета. Backend в Docker обращается к `http://host.docker.internal:11434` с моделью `OLLAMA_MODEL=qwen3:4b-instruct`. Если Ollama уже запущена из приложения macOS, `python3 scripts/ollama.py` использует существующий процесс. Вручную сервер можно запустить командой `ollama serve` в отдельном терминале.

## Обработка данных

```sh
make pipeline COUNT=1000
```

Команда генерирует небольшой синтетический JSONL и запускает пакетную обработку. Метрики и Parquet сохраняются в `.runtime/lake/synthetic-1000`. Spark Streaming параллельно читает события Kafka и сохраняет свой checkpoint в `.runtime/lake`. Готовые замеры экспериментов лежат в [deployment/benchmarks](deployment/benchmarks/) для 10 000, 100 000 и 1 000 000 строк. Они получены на Spark 3.5.3 `local[2]`, а контейнер текущего стенда использует Spark 3.5.8.

По необходимости существующие команды `make pipeline COUNT=10000` и `make train COUNT=10000` создают новый синтетический набор и обучают модели. Обучение меняет активные локальные артефакты, поэтому для простого запуска используйте опубликованные модели. `make extended` запускает дополнительный профиль Spark master и два worker для отдельных экспериментов.

## Состояние, остановка и повторный запуск

```sh
make status
curl -fsS http://127.0.0.1:8804/health/ready
make stop
make start
```

`make logs` открывает журналы, `make backup` сохраняет закрытую резервную копию PostgreSQL в `.runtime/backups`. Остановка сохраняет тома, Parquet и модели. Этот Compose предназначен для локального использования. Для внешнего размещения нужны отдельные TLS, SMTP, защита секретов и настройка эксплуатации.

## Проверки разработки

При запущенном стенде и созданном демо-аккаунте подготовьте браузер и зависимости. Установите Node.js 22 для локального запуска этих проверок.

```sh
cd frontend
npm ci
npx playwright install chromium
cd ..
make test
```

Если Docker не может скачать зависимости Frontend из npm, существующий запасной способ использует `docker compose up -d postgres migrate backend mail kafka worker spark ml` и `make web-local`. При таком запуске сборка Frontend выполняется хостовым Node.js.
