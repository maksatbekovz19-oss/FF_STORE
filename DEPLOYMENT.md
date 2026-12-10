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
