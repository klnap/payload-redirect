# Failure semantics — `@klnap/payload-redirect`

This document records observable configuration, validation, and publication behavior.

## Plugin configuration

| Condition                                                  | Result                                                                                          |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `redirects()` is not registered                            | Payload config has no redirects collection or automatic publication hooks.                      |
| The redirects collection slug already exists               | Plugin config throws and names the colliding slug.                                              |
| `redirects()` is registered more than once                 | Plugin config throws; register it once.                                                         |
| `overrides.fields` changes a required field type           | Plugin config throws before Payload builds. Missing required fields are restored from defaults. |
| A Collection or Global has no redirect configuration       | The entity is left unchanged; no publication hook is added.                                     |
| Central options name an unregistered Collection or Global  | Plugin configuration throws and names the entity.                                               |
| A configured Collection or Global has no `versions.drafts` | Plugin configuration throws and names the entity.                                               |
| Path config has unsupported options or multiple strategies | Plugin configuration throws before Payload builds.                                              |
| Locale map omits or adds a Payload locale                  | Plugin configuration throws and names invalid locales.                                          |
| Automatic generation is disabled                           | No automatic hook is added; manual rules remain available.                                      |
| A Global defines `custom.redirect`                         | The plugin appends its Global publication hook and preserves existing hooks.                    |

## Publication lifecycle

Automatic generation compares published representations. A draft path is not a public source path.

| Operation                         | Previous published path | Path being published | Redirect effect                                                                         |
| --------------------------------- | ----------------------- | -------------------- | --------------------------------------------------------------------------------------- |
| First publication                 | None                    | `/a`                 | No rule; there is no previous public path.                                              |
| Draft edit or autosave            | `/a`                    | Draft-only `/b`      | No rule; `/b` was not published.                                                        |
| Publish changed path              | `/a`                    | `/b`                 | Create or reconcile the automatic `/a` rule to `/b` with status `301`.                  |
| Republish unchanged path          | `/b`                    | `/b`                 | No redirect mutation; intentionally deleted rules are not recreated.                    |
| Publish one localized path change | `/fr/a`                 | `/fr/b`              | Process the changed, published locale only. Other unchanged locales get no rule.        |
| Unpublish or delete content       | Existing path           | None                 | Create no rule; keep existing redirect rules.                                           |
| Restore an older version          | Current published path  | Restored path        | Treat as a publication transition. Reject if the resulting enabled walk closes a cycle. |

For localized fields, path resolution disables Payload fallback. A missing locale slug is skipped instead of borrowing another locale's value. With Payload's experimental localized publication status enabled, only locales whose published version changes in the operation are processed. Payload owns the version and localized-status behavior; the plugin uses retained published versions and does not maintain a second history.

## Ownership and conflicts

| Existing rule                                            | Proposed operation               | Result                                                                                                  |
| -------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------- |
| No rule at source                                        | Automatic publication transition | Create an enabled automatic `301` rule.                                                                 |
| Identical automatic rule                                 | Repeated transition              | Skip the write.                                                                                         |
| Automatic rule at the same source, different destination | New automatic transition         | Update its destination and keep it automatic. Automatic records do not persist document ownership.      |
| Manual rule at the automatic source                      | Automatic publication transition | Skip automatic creation and leave the manual rule untouched. The content publication may still succeed. |
| Any rule already uses the source                         | Manual create or source change   | Reject duplicate normalized `from`; the database unique constraint reserves disabled sources too.       |
| Automatic rule edited or disabled by an editor           | Later automatic transition       | The editor action changes ownership to manual; later automatic writes leave it alone.                   |

The plugin does not infer that a historical automatic rule belongs to the current document. If an old path is redirected onward and returning to it would close a cycle, publication fails and the conflicting rule must be resolved deliberately. No historical rule is deleted or reclaimed automatically.

## Redirect collection writes

`from` and `to` must be non-empty site-relative paths. Absolute and protocol-relative URLs,
schemes, backslashes, and control characters are rejected. The plugin normalizes them before
checking duplicates and loops.

Source identity is the normalized `from` string, including its exact query string. Parameter order,
repeated parameters, and encoding are not canonicalized. A source cannot contain a fragment; a
destination fragment is preserved for the browser but removed from the next server-side request key.
Enabled rules only participate in cycle validation; disabled rules still reserve their globally
unique source.

Collection and field authorization use Payload's native defaults and consumer overrides. Trusted
automatic redirect operations use Local API `overrideAccess: true`; their request-context marker
tracks rule origin and recursion only. Ordinary REST, GraphQL, and user-scoped Local API operations
remain subject to their configured access rules.

| Condition                                                                       | Result                                                         |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Duplicate normalized `from`                                                     | Payload validation error on `from`.                            |
| The enabled forward validation walk from the proposed source exceeds 1,000 hops | Payload validation error on `to`.                              |
| `statusCode` is not `301` or `302`                                              | Payload field validation error.                                |
| `to` is missing or invalid                                                      | Payload field validation error.                                |
| `origin` is invalid                                                             | Payload field validation error.                                |
| A manual rule already owns an automatic source path                             | Automatic write is skipped; the manual rule remains unchanged. |
| An existing automatic rule has the same source but another destination          | The automatic rule is updated to the new destination.          |
| A rule with the same source is disabled                                         | The source is still reserved by uniqueness.                    |

Internal writes carry server-side request context and pass the originating `req` to nested Payload
operations so redirect changes share the content operation's active transaction. PostgreSQL uses
a transaction-scoped advisory lock before graph and ownership reads. This is the verified
concurrency boundary: an active Payload PostgreSQL transaction at `READ COMMITTED`. Redirect
collection create/update operations fail closed when that transaction is unavailable or has another
isolation level. The lock is released by PostgreSQL on commit, rollback, or session termination.
Other adapters do not claim the same concurrent-write guarantee.

## Published paths

Automatic rules use one of `path`, `paths`, or `getPath`, configured centrally or in
`custom.redirect`. Central configuration replaces local configuration.

| Condition                                                   | Result                                                                        |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------- |
| No matching path configuration                              | Automatic generation is not registered for that Collection or Global.         |
| Template value is missing or unsafe                         | That locale's publication transition is skipped.                              |
| `getPath` returns `null` or a non-site-relative path        | That locale's transition is skipped.                                          |
| `getPath` returns a non-string value                        | That locale's transition is skipped.                                          |
| Locale is absent                                            | A shared `path` works without a prefix map; localized `paths` cannot resolve. |
| Locale is missing from a configured prefix map              | Plugin configuration fails before Payload builds.                             |
| Generated source and destination normalize to the same path | No redirect is written.                                                       |

Draft saves, first publications, unpublishes, and deletions create no automatic rules. Existing
redirects remain when a document is unpublished or deleted.

A publication writes a rule only when it changes the published path. The source is the path of
the published version immediately before it. Republishing an unchanged path writes nothing: a rule
an editor deleted stays deleted, and an enabled rule is left as it is. Editing or disabling an
automatic rule changes its origin to `manual`, so the plugin never re-enables a rule an editor
turned off.

An automatic write skips a source path owned by a manual rule. Editing an automatic rule changes
its origin to `manual`, so later publications do not update it. A path-template change does not
migrate historical rules.

If a generated rule would close a loop, validation rejects the redirect write and the publication
fails. The collection has one globally unique `from` field and no locale or hostname scope; two
localized routes cannot own the same source path with different destinations.

If a document returns to a historical path that still has an enabled redirect, the new rule may
close a cycle. Publication then fails; the plugin does not delete or reclaim the old rule. Resolve
the conflicting rule deliberately in the redirects collection before publishing again. Removing a
301 rule from the database cannot purge a response already cached by a browser or CDN.

The 1,000-hop limit bounds the enabled forward walk from the proposed source during validation,
including the proposed edge. It does not scan every predecessor: adding a rule at the end of a chain
can lengthen paths from existing sources beyond 1,000 hops. Existing chains are not compacted:
changing status codes, queries, fragments, ownership, or cached 301 responses can make flattening a
chain observably different.

The traversal follows the same exact normalized source keys used for lookup. It detects a self-loop,
a path back to the proposed source, or a walk that enters an existing cycle. If it cannot prove the
walk valid within 1,000 edges, it rejects the write rather than treating traversal exhaustion as
evidence that the graph is safe. This guarantee covers only the managed redirect collection, not
application routes, external redirects, reverse proxies, or CDN rules.

On PostgreSQL, a publication that fails redirect validation or graph coordination rolls back with
its automatic redirect writes. This is transaction atomicity for the Payload database operation; it
does not invalidate browser/CDN caches or coordinate with external routing systems.

## Adapter boundary

PostgreSQL is the supported adapter for atomic graph validation and writes. SQLite, MongoDB, and
other adapters may provide Payload transactions, but this package does not assume their locking
semantics match PostgreSQL advisory locks.
