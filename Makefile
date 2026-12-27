.PHONY: up down check backend-check backend-test frontend-check e2e contract fixtures drawings accuracy accuracy-report docs dev-token
DEV_USER ?= alice
ACCURACY_DIR ?= $(CURDIR)/accuracy-data
TEST_DATABASE_URL ?= postgresql+psycopg://ballet:local-dev-only@127.0.0.1:5432/ballet
export TEST_DATABASE_URL

up: ## Start everything at http://127.0.0.1:5173
	docker compose up --build --wait web

down: ## Stop everything; database contents are kept
	docker compose down

check: backend-check backend-test frontend-check ## Run with -j3 for parallel checks

backend-check:
	cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy

backend-test: ## Needs the db service running
	cd backend && uv run pytest -q

frontend-check:
	cd frontend && npm run lint && npm test && npm run build

e2e: ## Needs `make up` first
	@cd backend && E2E_TOKEN_DESKTOP=$$(uv run python scripts/dev_token.py e2e-desktop) \
	&& E2E_TOKEN_PHONE=$$(uv run python scripts/dev_token.py e2e-phone) \
	&& export E2E_TOKEN_DESKTOP E2E_TOKEN_PHONE && cd ../frontend && npm run e2e -- $(E2E_ARGS)

contract: ## Regenerate the OpenAPI file and the TypeScript types from the API code
	cd backend && uv run python -m app.export_openapi > ../shared/contracts/openapi.json
	cd frontend && npm run gen:api

fixtures: ## Regenerate the movements that the Python and browser calculations must agree on
	cd backend && uv run python -m scripts.plie_fixtures > ../shared/test_fixtures/plie.json

drawings: ## See whether a change to the rules helps, on a drawn dancer. Needs `make up`
	@cd frontend && node scripts/measure-drawings.mjs

accuracy: ## Compare the app with your own counts: docs/accuracy-check.md. Needs `make up`
	@cd backend && uv run python -m scripts.accuracy check "$(ACCURACY_DIR)"
	@cd frontend && node scripts/measure-videos.mjs "$(ACCURACY_DIR)"
	@$(MAKE) --no-print-directory accuracy-report

accuracy-report: ## The same without measuring again, after correcting a sheet
	@cd backend && uv run python -m scripts.accuracy report "$(ACCURACY_DIR)"

dev-token: ## Print a local sign-in token: make dev-token DEV_USER=alice
	@cd backend && uv run python scripts/dev_token.py $(DEV_USER)

docs: ## Rebuild the integrated design from the topic documents
	python3 docs/technical-design/build_integrated.py
