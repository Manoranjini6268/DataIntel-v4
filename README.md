# DataIntel-v4

Connect MySQL or Elasticsearch, ask questions in chat, and get answers with charts and tables built from the real query results.

| Part | Stack | Role |
| --- | --- | --- |
| `dataintel-ui` | Angular 22, PrimeNG 21, Chart.js | Datasource management, chat (streamed answers, steps, KPIs, charts, tables, SQL) |
| `dataintel-api` | NestJS 11, Mastra, flint-chart, TypeORM | One **Datasource Agent**, chat over SSE, conversations, datasource CRUD, chart compilation |
| `dataintel-python-engine` | FastAPI, sqlglot, LanceDB | Schema manifest, schema retrieval, governed read-only query execution |

The API never connects to a datasource. It asks the engine by tenant and datasource id, and the engine resolves the credentials, validates the SQL against the manifest and runs it.

## Run locally

Prerequisites: Node 22.22+, Python 3.11 with [uv](https://docs.astral.sh/uv/), MySQL 8 on `localhost:3306`, and Docker (for the demo Elasticsearch).

1. Copy `dataintel-api/.env.example` to `.env`, and `dataintel-python-engine/.env.example` to `.env`. Use the **same** `PASSWORD_ENCRYPTION_KEY` (exactly 32 characters) and `ENGINE_API_KEY` in both. Set `OPENAI_API_KEY` in the API `.env` for chat, and optionally in the engine `.env` for vector schema retrieval (without it, retrieval falls back to keyword ranking and says so).
2. Create the app database once: `CREATE DATABASE dataintel_v4;`. The API runs its migrations on start.
3. Start the engine:

   ```powershell
   cd dataintel-python-engine; uv venv; uv pip install -e ".[dev]"; .venv\Scripts\python -m uvicorn src.main:app --port 8100
   ```

4. Start the API:

   ```powershell
   cd dataintel-api; npm install; npm run start:dev
   ```

5. Start the UI at http://localhost:4200 (proxies `/api` to port 3000):

   ```powershell
   cd dataintel-ui; npm install; npm start
   ```

### Demo data

```powershell
python scripts/seed_demo_mysql.py
```

```powershell
docker compose up -d elasticsearch; python scripts/seed_demo_es.py
```

The first creates a separate `dataintel_demo` MySQL database. The second creates a `sales-orders` index. Add them in the UI as `localhost:3306` / `dataintel_demo` and `localhost:9200`.

## Tests

```powershell
cd dataintel-api; npx jest
```

```powershell
cd dataintel-python-engine; .venv\Scripts\python -m pytest src/tests
```

## Tenancy

Datasources and conversations carry a `tenant_id`, and a default tenant (id 1) is seeded. `dataintel-api/src/common/tenant/tenant.ts` is the only place that decides a request's tenant. Replace its middleware with a JWT guard to add auth.
