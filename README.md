# OptiBud

Семейные финансы в BYN. Веб-клиент Next.js, FastAPI/PostgreSQL, SMTP через Mailpit, Kafka KRaft, Spark Structured Streaming и Parquet, сервис ML и локальная Ollama.

## Локальный запуск

Требуются Docker Desktop, Make и Python 3. Для помощника установите Ollama и загрузите модель командой `ollama pull qwen3:4b-instruct`.

```sh
make start
make status
make demo
make pipeline COUNT=10000
make train COUNT=10000
```

Если образ frontend не собрался из-за доступа к npm из Docker, запустите внутренние сервисы через `docker compose up -d postgres migrate backend mail kafka worker spark ml`, затем `make web-local`.

Веб-приложение — http://127.0.0.1:3300. Swagger — http://127.0.0.1:8804/docs. Почтовый ящик — http://127.0.0.1:8825. Доступ выдан только на loopback. После `make demo` вход под `demo@optibud.local`, пароль в `.runtime/demo-password`. Для пересчёта истории откройте «Аналитика → Прогноз → Пересчитать». Синтетические наборы отделены от рабочего потока.

`make extended` добавляет Spark master и два executor-узла. На машине с 16 ГБ убедитесь, что хватает ресурсов Docker. `make stop` останавливает сервисы, сохраняя данные. `make logs` показывает состояние. `make backup` создаёт архив PostgreSQL с приватными правами. Для размещения вне localhost нужны TLS, production SMTP, внешние секреты и отдельная настройка эксплуатации.

## Проверки

`cd frontend && npm ci && npx playwright install chromium`, затем `make test` при запущенных сервисах и созданном демо-аккаунте. Для локальных экспериментов укажите `COUNT=10000`, `100000`, `1000000` либо произвольный размер. Spark записывает фактическую статистику в `.runtime/lake/synthetic-<COUNT>/metrics.json`.
