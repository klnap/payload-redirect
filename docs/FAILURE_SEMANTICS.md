# Failure semantics

This guide describes cases where configuration, publication, or redirect writes are skipped or rejected. The README covers setup and the supported product boundary.

## Configuration

| Condition                                                                  | Result                                                                                       |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Plugin missing or registered more than once                                | Payload has no redirects collection/hooks, or configuration fails on duplicate registration. |
| Redirect collection slug collides with an existing Collection              | Configuration fails and identifies the collision.                                            |
| Configured Collection or Global does not exist or has no `versions.drafts` | Configuration fails before Payload starts.                                                   |
| Path options are invalid, conflicting, or refer to unknown locales         | Configuration fails with the entity or locale identified.                                    |
| No path configuration, or automatic generation is disabled                 | No publication hook is added; manual redirect management remains available.                  |
| Override changes a required redirect field incompatibly                    | Configuration fails; required fields are retained.                                           |

Existing hooks are preserved when the plugin adds its publication hook. Central `collections` or `globals` configuration replaces that entity's `custom.redirect` configuration.

## Publication lifecycle

The source is resolved from the previously published representation, not an intermediate draft.

| Operation                | Redirect effect                                                             |
| ------------------------ | --------------------------------------------------------------------------- |
| First publication        | None; there is no previous public path.                                     |
| Draft save or autosave   | None; the edited path has not been published.                               |
| Published path changes   | Create an automatic `301` from the previous published path to the new path. |
| Unchanged republication  | No redirect mutation; intentionally deleted rules are not recreated.        |
| Unpublish or delete      | Create no rule; existing rules remain.                                      |
| Restore an older version | Treat as a publication transition; reject if it creates a cycle.            |

For localized fields, path resolution disables Payload fallback. A missing locale value is skipped rather than borrowed from another locale. With Payload's experimental localized publication status, only changed published locales are processed as supported by Payload. Payload owns version retention and localized-status behavior; the plugin keeps no separate history. If the previous published version is no longer retained, the plugin does not invent its old path.

## Ownership and conflicts

| Existing rule at source                        | Operation                      | Result                                                                                |
| ---------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------- |
| None                                           | Automatic transition           | Create an enabled automatic `301`.                                                    |
| Identical automatic rule                       | Repeated transition            | Leave it unchanged.                                                                   |
| Automatic rule with another destination        | Automatic transition           | Update its destination. Automatic records do not persist document ownership.          |
| Manual rule                                    | Automatic transition           | Leave it unchanged and skip automatic creation; publication may succeed.              |
| Any rule, including disabled                   | Manual create or source change | Reject duplicate normalized source.                                                   |
| Automatic rule edited or disabled by an editor | Later automatic transition     | Editing or disabling changes origin to manual; later automatic writes leave it alone. |

The plugin does not infer that a historical automatic rule belongs to a document. If returning to an old path would create a cycle, publication fails and the conflicting rule must be resolved deliberately in the redirects collection. The plugin does not delete or reclaim historical rules.

## URL and graph validation

Sources and destinations must be non-empty site-relative paths. Absolute URLs, protocol-relative URLs, schemes, backslashes, and control characters are rejected. Path normalization trims whitespace, adds a leading slash, collapses repeated and trailing slashes, and resolves literal or percent-encoded dot segments. Paths are not generally percent-decoded.

The normalized `from` string is the global source key across Collections, Globals, and locales. Its exact query string participates in identity: parameter order, repeated parameters, empty values, and percent encoding are preserved. Sources cannot contain fragments. Destination fragments are preserved for the browser but are not part of the next server request key. Disabled rules do not participate in cycle checks but still reserve their source.

| Failure                                                                                     | Result                                                                    |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Duplicate normalized source                                                                 | Payload validation error on `from`.                                       |
| Invalid source, destination, status, or origin                                              | Payload field validation error.                                           |
| Proposed enabled forward walk returns to its source, enters a cycle, or exceeds 1,000 edges | Reject the write; traversal exhaustion is not treated as proof of safety. |
| Automatic source belongs to a manual rule                                                   | Skip the automatic write without changing the manual rule.                |
| Generated source and destination normalize to the same path                                 | Do not write a redirect.                                                  |

The 1,000-edge boundary counts the proposed edge and bounds only the forward validation walk for that write. It is not a graph-wide maximum: a downstream write can extend paths from existing predecessors beyond the boundary. The validator does not scan or repair unrelated historical corruption, application routes, external redirects, reverse proxies, or CDN rules. Chains are not compacted because changing status, query, fragment, ownership, or a cached permanent response can change behavior.

## Access and transactions

The redirects collection uses Payload's access control and field access. Anonymous access is not enabled by default. Automatic writes use trusted server-side Local API operations; ordinary REST, GraphQL, and user-scoped Local API calls remain subject to configured access rules.

On PostgreSQL, graph writes acquire a transaction-scoped advisory lock before graph and ownership checks. Automatic redirect writes receive the originating request so the redirect and publication share the active transaction. A missing transaction or isolation level other than `READ COMMITTED` fails closed. PostgreSQL releases the lock on commit, rollback, or session termination. Other adapters do not have this verified concurrent graph-write guarantee.

Validation failure rolls back the originating PostgreSQL publication and its automatic writes. This does not invalidate browser or CDN caches for previously returned `301` responses.
