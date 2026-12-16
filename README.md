# Hopsnop

Hopsnop is a small text-first social network built around the security and privacy of its users' data. It is the practical part of my Computer Engineering diploma project at Vistula University.

## Stack

- Backend: Python 3.12, FastAPI, SQLAlchemy 2.0, Alembic, PostgreSQL 17
- Frontend: Next.js 16, React 19, TypeScript, Tailwind CSS

## Running it locally

You need Docker, Python 3.12 and Node.js 22. Start the database and the API from `backend/`:

```bash
docker compose up -d
cp .env.example .env
python3 -m venv .venv && source .venv/bin/activate
pip install --require-hashes -r requirements-dev.txt
alembic upgrade head
uvicorn app.main:app --reload
```

Then the frontend from `frontend/`, in another terminal:

```bash
cp .env.example .env.local
npm install
npm run dev
```

Open http://localhost:3000. Use localhost, not 127.0.0.1, or the session cookie isn't sent. In development the email links are printed in the API's log instead of being sent.

## Tests

The backend tests need their own empty database. Create it once, then run them from `backend/`:

```bash
docker exec hopsnop-postgres createdb -U hopsnop hopsnop_test
DATABASE_URL=postgresql+psycopg://hopsnop:hopsnop@localhost:5433/hopsnop_test alembic upgrade head
DATABASE_URL=postgresql+psycopg://hopsnop:hopsnop@localhost:5433/hopsnop_test pytest
```

Frontend checks and the browser tests, from `frontend/`. The browser tests need the database container and, once, `npx playwright install chromium`.

```bash
npm run lint && npx next typegen && npx tsc --noEmit && npm test && npm run build
npm run e2e
```

## API types

After changing anything the API accepts or returns, regenerate the schema and the frontend types and commit both. CI fails if they are out of date.

```bash
cd backend && python -m app.openapi > openapi.json
cd ../frontend && npm run api:types && npx tsc --noEmit
```

Deploying to the server is described in [deploy/README.md](deploy/README.md). The code is MIT licensed, see [LICENSE](LICENSE).
