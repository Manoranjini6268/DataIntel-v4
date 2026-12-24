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

### Sample workspace

New accounts can open Brightcup, a made-up coffee equipment shop with a finished chat and a dashboard. Each person gets a private copy of the workspace; all of them read one sample database. To offer it, set `SAMPLE_DB_PASSWORD` in `dataintel-api/.env`, then run:

```powershell
cd dataintel-api; npm run sample:setup
```

This creates the `dataintel_sample` database and a MySQL login that can only read it. The login in `DB_USER` must be allowed to create databases, users and events. An hourly MySQL event moves the dates forward so the shop always looks current. Without `SAMPLE_DB_PASSWORD`, the sample is not offered.

If the sample database is on localhost or a private network, the engine also needs `ENGINE_ALLOW_PRIVATE_HOSTS=true`.

### Token usage and cost

DataIntel can send the tokens of every model call to [Langfuse](https://langfuse.com/self-hosting/deployment/docker-compose), which works out what each answer, conversation, user and workspace costs.

1. In your Langfuse (`http://localhost:3100` here), create a project for DataIntel alone, then create an API key in its settings.
2. Put both keys in `dataintel-api/.env` as `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY`.
3. Check the keys and add the model's price if Langfuse does not know it:

```powershell
cd dataintel-api; npm run langfuse:setup
```

4. Restart the API.

Users, workspaces and conversations appear as ids, such as `user-42`, under the environment `dataintel-development` or `dataintel-production`. Questions, answers, queries and rows are not recorded unless `LANGFUSE_RECORD_CONTENT=true`, which is meant for debugging. Prices are those of the day an answer was given; when OpenAI changes them, update the model in Langfuse. Chat keeps working when Langfuse is down, but those answers may not be counted.

## Tests

GitHub runs these, the integration tests and the UI build on every pull request (`.github/workflows/checks.yml`).

```powershell
cd dataintel-api; npx jest
```

```powershell
cd dataintel-python-engine; .venv\Scripts\python -m pytest src/tests
```

## Accounts and workspaces

Every API route needs a session unless it is marked `@Public()`; `dataintel-api/src/common/auth/session.guard.ts` decides who a request acts as. Sessions are rows in the database behind an httpOnly cookie, so any of them can be ended at once.

- A **workspace** is a `tenant` row. Registering creates one, except the first account, which takes over the seeded workspace (id 1) and everything in it.
- Datasources and dashboards are shared in a workspace. **Conversations are private** to the user who started them.
- Owners and admins manage datasources; members use them.
- Owners and admins invite people by email. The invite link goes only to that inbox: opening it proves the address, so new people join without a code.
- Without `SMTP_HOST`, emails are written to `dataintel-api/.outbox/` instead of being sent.

Existing installs need two new settings: `AUTH_SECRET` in the API `.env`, and `ENGINE_ALLOW_PRIVATE_HOSTS=true` in the engine `.env` if your datasources are on localhost or a private network.

The account flows have integration tests that need MySQL. Each file creates and drops its own `dataintel_v4_*_test` database:

```powershell
cd dataintel-api; npm run test:int
```
