# `@klnap/payload-redirect`

Automatic and manual redirects for Payload CMS. Tracks published path changes across Collections and Globals and stores redirect rules using native Payload collections.

## Features

- Automatically manages permanent `301` redirects for published path changes when prior publication history is available, while preserving manual rules.
- Provides a Payload Admin collection for manual `301` and temporary `302` rules.
- Supports Payload localization, query-specific sources, destination fragments, and custom path resolvers.
- Protects manual rules, enforces normalized source uniqueness, and validates redirect cycles.
- Uses PostgreSQL transactions and transaction-scoped coordination for atomic, concurrent graph writes.
- Has zero runtime dependencies.

## Installation

```sh
bun add @klnap/payload-redirect
# or
npm install @klnap/payload-redirect
```

Payload is a peer dependency; install `@payloadcms/db-postgres` when using PostgreSQL.

## Usage

Register `redirects()` once in `payload.config.ts`. Manual rules are then available in the Payload Admin without automatic path configuration:

```ts
import { redirects } from "@klnap/payload-redirect";
import { buildConfig } from "payload";

export default buildConfig({
  // database, collections, and other Payload options
  plugins: [redirects()],
});
```

| From         | To                           | Status | Use                     |
| ------------ | ---------------------------- | ------ | ----------------------- |
| `/old-guide` | `/guides/start#installation` | `301`  | Permanent page move     |
| `/summer`    | `/offers?utm_source=sms`     | `302`  | Temporary campaign link |

For automatic rules, configure a draft-enabled Collection or Global. This Collection-local option tracks the complete path, including category changes:

```ts
import type { CollectionConfig } from "payload";
import type { RedirectCollectionOptions } from "@klnap/payload-redirect";

const Articles: CollectionConfig = {
  slug: "articles",
  versions: { drafts: true },
  fields: [
    { name: "slug", type: "text", required: true },
    { name: "category", type: "text", required: true },
  ],
  custom: {
    redirect: {
      path: "/articles/[category]/[slug]",
    } satisfies RedirectCollectionOptions<"articles">,
  },
};
```

Configure a Global the same way with `GlobalConfig`:

```ts
import type { GlobalConfig } from "payload";
import type { RedirectGlobalOptions } from "@klnap/payload-redirect";

const About: GlobalConfig = {
  slug: "about",
  versions: { drafts: true },
  fields: [{ name: "slug", type: "text" }],
  custom: { redirect: { path: "/[slug]" } satisfies RedirectGlobalOptions<"about"> },
};
```

Alternatively, configure Collections and Globals centrally; a central entry replaces that entity's `custom.redirect`:

```ts
plugins: [redirects({
  collections: { articles: { path: "/articles/[slug]" } },
  globals: { about: { path: "/[slug]" } },
})],
```

Enable Payload localization, localize the route fields, and use `paths` for locale-specific templates. Both `paths` and any `localePrefixes` must cover every configured locale:

```ts
redirects({
  localePrefixes: { en: "", fr: "/fr" },
  collections: {
    articles: {
      paths: {
        en: "/articles/[slug]",
        fr: "/articles/[slug]",
      },
    },
  },
});
```

Payload fallback values are not used to invent a missing locale path. See [configuration options](#configuration) for `path`, `paths`, and `getPath`.

## Configuration

| Option                   | Description                                                                               |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| `collections`, `globals` | Automatic path configuration by entity slug. Choose one of `path`, `paths`, or `getPath`. |
| `localePrefixes`         | Optional per-locale prefixes for templates.                                               |
| `overrides`              | Customize the generated redirects collection.                                             |

`path` is a template such as `/articles/[slug]`; `paths` maps locale codes to templates; `getPath` resolves a path from the document and locale. Central configuration takes precedence over `custom.redirect`.

Customize the generated redirects collection using `overrides`. This follows Payload plugin conventions; `overrides` is not a native `CollectionConfig` property.

```ts
redirects({
  overrides: {
    slug: "url-redirects",
    fields: ({ defaultFields }) => [...defaultFields, { name: "note", type: "textarea" }],
  },
});
```

The collection uses Payload access control; anonymous access is disabled by default. Keep lookups server-side unless public reads are required.

Published transitions compare the prior published path with the new published path. First publication, draft saves, unchanged republication, unpublishing, and deletion create no automatic rule. If a source is already occupied by a manual rule, the plugin leaves it unchanged and skips automatic creation; graph conflicts such as cycles are rejected without reclaiming historical rules. Editing or disabling an automatic rule makes it manual; later publication does not overwrite that editorial choice. Generated redirects share the content transaction; on PostgreSQL, rejected graph validation rolls back the publication. Graph writes require an active PostgreSQL transaction at `READ COMMITTED`; other adapters do not have the same verified concurrency guarantee.

Normalized source paths are globally unique, including disabled rules. Enabled rules are checked for cycles on each write. The 1,000-edge limit bounds the proposed source's forward validation walk; it is not a graph-wide depth limit. Conflicts that cannot be resolved safely are rejected without reclaiming historical rules. See [failure semantics](./docs/FAILURE_SEMANTICS.md) for exact behavior.

## Application integration

The library stores and validates rules; it does not match requests or send HTTP responses. Redirect sources and destinations must be site-relative paths; external URLs are not supported. The consuming application looks up enabled rules by exact normalized source and applies the stored destination and status; slash and dot segments are normalized, while query order, repetition, empty values, and encoding remain exact. Destination fragments are preserved. Request methods, route matching, locale prefixes, and browser or CDN caching remain application responsibilities; see the [executable Next.js reference](https://github.com/klnap/payload-redirect/blob/main/example/next/src/proxy.ts).

## Compatibility

| Requirement                 | Supported or verified                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------- |
| Node.js                     | `>=22.23.5 <23`, `>=24.22.3 <25`, or `>=26.13.1`                                      |
| Payload                     | `>=3.94.1 <4`                                                                         |
| PostgreSQL adapter          | `@payloadcms/db-postgres >=3.94.1 <4`; graph coordination requires `READ COMMITTED`   |
| Representative verification | Payload 3.94.1–3.94.2; PostgreSQL 16–17; Next.js 16.4.6 production build and Chromium |

Other database adapters and every version in the declared ranges have not been exhaustively tested. Payload's experimental localized publication status follows the behavior provided by Payload.

## Documentation

- [Failure semantics](./docs/FAILURE_SEMANTICS.md): publication, ownership, validation, and transaction details.
- [Performance profile](./docs/performance.md): indexed exact-source lookups, bounded mutation measurements, and limitations.
- [Playground](https://github.com/klnap/payload-redirect/tree/main/example): local Payload and Next.js example.
- [Contributing](./CONTRIBUTING.md) · [Security policy](./SECURITY.md) · [Changelog](./CHANGELOG.md)
- [Payload plugins](https://payloadcms.com/docs/plugins/overview) · [Payload localization](https://payloadcms.com/docs/configuration/localization)

## License

MIT. See [LICENSE](./LICENSE).
