# Payload Redirect playground

A native Payload Admin producer and a separate Next.js App Router consumer. The producer demonstrates published slug changes, localized routes, collection and global redirects, nested route templates, and manually managed 301/302 rules. The consumer reads the plugin-owned `redirects` collection for each request and returns the stored HTTP status.

## Prerequisites and startup

Use Node.js compatible with the package and Bun 1.4.5+, with Docker available for PostgreSQL only.

```sh
bun install
bun run dev
```

| App           | URL                           | Port                             |
| ------------- | ----------------------------- | -------------------------------- |
| Payload Admin | `http://localhost:3900/admin` | `REDIRECT_PAYLOAD_PORT` (3900)   |
| Next consumer | `http://localhost:4000`       | `REDIRECT_NEXT_PORT` (4000)      |
| PostgreSQL    | localhost                     | `REDIRECT_POSTGRES_PORT` (55435) |

The Compose project is `payload-redirect-playground`; PostgreSQL 16.6 uses its dedicated persistent volume and database `payload_redirect_dev`. Only the database runs in Docker. Development credentials are local to this playground. The startup command checks port conflicts and prints a resolution hint.

## Fixture flow

Run `bun run seed` to add synthetic English and French articles and an About global without replacing existing records.

1. Open the initial article in Payload Admin and publish it.
2. Change its English or French slug and publish again; the plugin records the previous full path in the `redirects` collection.
3. Request the old path on the Next consumer and inspect the actual 301 response and new `Location` header. French paths include `/fr` prefix is applied by the plugin.
4. Open the `redirects` collection to inspect automatic and manual rules. Add a temporary manual redirect with status 302 and request its source on Next.
5. Edit and publish the About global with a changed slug to inspect global path handling.

The consumer lookup reads the public rule fields from Payload's REST API and delegates path creation and old-path tracking to the plugin. It demonstrates the package's stored redirect contract; this package does not ship a Next adapter.

## Local package and watch mode

The Payload app links the local package with Bun's `link:../..` protocol. The Next.js app consumes the Payload REST API and does not depend on the plugin package. `bun run dev` installs each app from its own frozen lockfile, builds initial package artifacts, generates Payload's import map and types, starts a staged distribution watcher, and runs both Next applications on the host. Failed builds retain the last successful `dist`; fixes automatically trigger a new build. The repository remains a single-package Changesets project. The package has no stylesheet pipeline.

Press Ctrl-C to stop both applications and the watcher. Stop PostgreSQL separately with `bun run db:down`; its named volume persists. `bun run db:up` starts only this playground's database. No reset command is provided.

Known limitation: the playground exercises standard Payload publication and redirect behavior through local requests; external CDN or browser cache layers are outside this setup.
