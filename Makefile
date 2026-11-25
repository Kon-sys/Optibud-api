.PHONY: configure install start extended stop status logs demo generate pipeline train test backup web-local

COUNT ?= 10000
SEED ?= 36
COMPOSE = docker compose

configure:
	python3 scripts/configure.py
	mkdir -p .runtime/lake .runtime/models

install: configure
	$(COMPOSE) build

start: configure
	python3 scripts/ollama.py
	$(COMPOSE) build
	python3 scripts/run_web_native.py stop
	$(COMPOSE) up -d --no-build

extended: configure
	python3 scripts/ollama.py
	SPARK_MASTER=spark://spark-master:7077 $(COMPOSE) -f docker-compose.yml -f compose.extended.yml --profile extended up -d --build

web-local: configure
	cd frontend && npm ci --no-audit --no-fund && npm run build
	python3 scripts/run_web_native.py

stop:
	python3 scripts/run_web_native.py stop
	$(COMPOSE) -f docker-compose.yml -f compose.extended.yml --profile extended stop

status:
	$(COMPOSE) ps -a

logs:
	$(COMPOSE) logs -f --tail 60

demo:
	python3 scripts/demo.py

generate:
	$(COMPOSE) run --rm --no-deps --entrypoint python3 spark /opt/optibud/generate.py /lake/synthetic-$(COUNT)/input.jsonl --count $(COUNT) --seed $(SEED)

pipeline: generate
	$(COMPOSE) run --rm --no-deps spark --master 'local[2]' --driver-memory 640m --conf spark.ui.enabled=false /opt/optibud/pipeline.py batch --input /lake/synthetic-$(COUNT)/input.jsonl --output /lake/synthetic-$(COUNT)

	python3 scripts/publish_measurements.py $(COUNT)

train:
	$(COMPOSE) exec -T backend python -m app.train $(COUNT)

test:
	$(COMPOSE) run --rm --no-deps --build backend sh -c "python -m venv /tmp/qa --system-site-packages && /tmp/qa/bin/pip install -q pytest==9.0.2 && /tmp/qa/bin/python -m pytest -q"
	cd frontend && npm run lint && npx tsc --noEmit && npm run build && npx playwright test

backup:
	python3 scripts/backup.py
