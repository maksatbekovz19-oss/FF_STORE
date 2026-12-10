# Production deployment preparation

## Vercel compatibility

- Vercel recognizes `src/server.js` as an Express entry point. Its `app.listen()` startup pattern is supported; Vercel runs the Express app as a Node.js Function.
- Static files must live under the project-root `public/` directory. The project assets are kept there; `express.static()` continues to serve them during local development.
- `package.json` pins the runtime to Node.js `24.x`, matching the runtime used during local development. Vercel also supports newer Node.js majors; upgrade only after checking native dependencies such as `bcrypt`.
- `vercel.json` selects the Express framework and explicitly includes the EJS templates in the function bundle. No Vercel account, project link, or deployment was created. A separate `vercel dev`/Preview check is still needed before production.

## Vercel environment variables

Set these in Vercel Project Settings for Preview and Production separately:

| Variable | Required | Purpose |
| --- | --- | --- |
| `NODE_ENV` | Yes | Set to `production` for production deployments. |
| `DATABASE_URL` | Yes | PostgreSQL connection string. Prefer the provider's pooled URL for Vercel Functions. |
| `SESSION_SECRET` | Yes | Long, randomly generated secret used to sign session cookies. Use a different value for Preview and Production. |
| `PG_POOL_MAX` | Optional | Per-function PostgreSQL pool limit; defaults to `3` on Vercel. |

Vercel provides the port at runtime; `PORT` is only needed for local/self-hosted runs. `CSRF_SECRET` is not used by this app and should not be configured. Payment webhook secrets are not needed while the webhook is disabled.

Do not commit `.env`, `.env.local`, or production env files. `.env.example` contains placeholders only. Vercel's Express deployment serves static files from `public/`; Express `express.static()` alone is not sufficient there.

## PostgreSQL connection and migration

### Render

- Set `NODE_ENV=production` and configure `DATABASE_URL` from the Render Postgres instance connected to this service. Keep the web service and database in the same region and use the database's internal URL.
- Render's internal Postgres endpoint can use TLS with a self-signed certificate. Set `DATABASE_SSL_MODE=require` to keep TLS encryption while accepting that endpoint's certificate. This mode is only for Render's internal URL. For an external URL, use `DATABASE_SSL_MODE=verify-full` so Node verifies the certificate chain and hostname.
- The web service start command is `npm start`; it does not run migrations. From the Render service Shell, first run `npm run migration:status`. It reports the connected database name, missing core tables, and migration ledger without printing connection credentials. Confirm the database name and expected migration state before proceeding.
- Take a Render database backup before changing the schema. Then run `npm run migrate` once from the same service Shell so it uses the service's `DATABASE_URL`. The runner applies numbered migrations in order, transactionally, under an advisory lock. It refuses ambiguous partial legacy schemas and checksum mismatches. If it refuses, stop and inspect the schema; do not use `npm run seed` as a repair step.
- Do not wire migrations into every application start or an automatic deploy hook. Run them deliberately after reviewing the migration and backup, then check `npm run migration:status` and the service health endpoint.
- If the Free plan has no Shell, temporarily set `MIGRATION_STATUS_TOKEN` to a random value with at least 32 characters and deploy the app. A plain browser GET intentionally returns `{"error":"Not found"}` because it cannot supply the bearer token. From a trusted local terminal, send `GET /_ops/migration-status` over HTTPS with `Authorization: Bearer <token>`, for example `curl -H "Authorization: Bearer ${MIGRATION_STATUS_TOKEN}" "https://<render-service>.onrender.com/_ops/migration-status"`; never put the token in the URL or literal command text. The endpoint is rate-limited, runs before session middleware, performs read-only queries, and returns only the database name, applied/pending/mismatched migration filenames, and missing core tables. It returns 404 when the token is absent/invalid. Remove `MIGRATION_STATUS_TOKEN` and redeploy as soon as the check is complete.

- Use a managed PostgreSQL service reachable from Vercel, with TLS certificate verification enabled and a connection pooler if the provider offers one. For Fluid compute, consider Vercel's `attachDatabasePool` helper as an additional idle-connection safeguard.
- Place the Vercel Function in a region close to the PostgreSQL provider. The database provider must allow inbound connections from the deployment, or offer a supported private connection.
- Back up the source database before migration. To move data, use a consistent PostgreSQL dump/restore (`pg_dump`/`pg_restore`) into a separate target database, compare table counts and key order/product relationships, then point Preview at that target first. Keep the source intact until cutover is verified. Do not run `npm run seed` against a database containing production data.
- `npm run migrate` now records filenames and SHA-256 checksums in `public.schema_migrations`, takes a PostgreSQL advisory lock, and applies each file with its ledger row in one transaction. A complete legacy schema is baselined only when its known migration state can be verified; ambiguous or partial schemas stop without running SQL. Do not configure it as an automatic deploy hook; review and test each production migration after a backup.
- `sessions` is part of the schema; it must exist before Production traffic starts because production sessions use PostgreSQL.

## Remaining pre-launch checks

1. Create the Vercel project and a managed PostgreSQL database when authorized.
2. Add the environment variables above without placing their values in Git.
3. Restore or provision the database and verify schema, data counts, extensions, and session storage.
4. Run a Preview deployment and verify static assets, login/session persistence across invocations, checkout, admin status updates, and health checks.
5. Configure backups, database connection limits, monitoring, and a rollback path before Production promotion.
