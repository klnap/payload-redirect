# Security policy

Report vulnerabilities through the repository's **Private vulnerability reporting** page:

`https://github.com/klnap/payload-redirect/security/advisories/new`

Do not open a public issue for an unpatched vulnerability.

## Dependency boundaries

- **Published package and runtime:** the package has no runtime dependencies. `payload` and
  `@payloadcms/db-postgres` are peer dependencies. None of the advisories below reach it.
- **Development dependencies:** CI runs `bun audit --audit-level=high` on the frozen lockfile through
  `bun run audit:security`. Its only exception is the DOMPurify one in
  `scripts/scoped-security-audit-policy.mjs`, which expires on its recorded date.
- **Release toolchain:** the npm CLI that CI and the release workflow install outside the project, checked
  by `bun run audit:release-toolchain`. It is not in the lockfile, so `bun audit` does not see it.

## Release toolchain: npm CLI and bundled packages

CI and release jobs install `npm@12.2.3` from the lockfile in `release-toolchain/`, a separate package outside the
project and the published package, and put that copy first on `PATH`. The project has no npm devDependency. `bun run audit:release-toolchain` audits that
installed tree with `npm audit` and fails on any high or critical advisory that the exception does not cover.

Installed versions, checked against the registry tarballs:

- npm 12.2.3 bundles `tar@7.5.22`, `undici@6.29.1` and `brace-expansion@5.0.12`.
- npm 11.19.1 (the npm that ships with Node.js 24.22.3) bundles `tar@7.5.22`, `undici@6.28.0` and
  `brace-expansion@5.0.9`. The release workflow no longer uses it. Its `undici` and `brace-expansion`
  advisories are fixed in npm 12.2.3.
- Fixes for the `tar` advisories need `tar` 8.x. No npm release bundles `tar` 8.x. The earlier npm
  exception recorded `tar@7.5.23`, but the bundled copy was `tar@7.5.22`; the lockfile had understated it.

Temporary exception (`scripts/release-toolchain-audit-policy.mjs`), expiring **2026-12-16 18:02 UTC**:

| Advisory            | Affected package                       | Scope                                |
| ------------------- | -------------------------------------- | ------------------------------------ |
| GHSA-25mm-r35j-6hgm | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-wpwg-r92p-fjjh | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-rgjp-p5j7-w36x | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-qv2w-fc3h-pm27 | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-mpg7-vg3p-wc3m | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-mhqm-9wj8-w7r4 | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-jmj2-9c5q-vw73 | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-hqgx-p3r3-2cfg | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-gvrf-jx37-rjv5 | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-6wwr-g865-f46r | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-4pf9-5fpx-xmr6 | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-3wwj-8j6r-q339 | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-98v3-7xjr-fg83 | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-ffhw-4r4q-5cwv | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-7c32-79xj-j3jp | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-72fp-85cc-g945 | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-ph3c-p786-j4rp | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-xm6h-2993-3ch9 | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-9hmx-4f52-v64x | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-9239-v992-p74f | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-5qxq-cgm8-6j7r | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |
| GHSA-343g-5v7x-x325 | `tar@7.5.22` (bundled in `npm@12.2.3`) | environment npm → bundled `tar` only |

The 19 first advisories were recorded under the retired npm exception, whose record named `tar@7.5.23`; the installed bundled copy was `tar@7.5.22`. The exception applies only to the 22 listed IDs.

The exception applies only while npm is exactly 12.2.3 and bundled `tar` is exactly 7.5.22. Any other
high or critical advisory fails the gate. So does any change in version, or the expiry date.

Applicability to the release workflow:

- npm extracts only this repository's own packed tarball, the published package, and registry archives for
  the consumer install. Install scripts are off (`--ignore-scripts`).
- The publish job holds the OIDC identity and is separate from the pack and verification jobs. SHA-512 is
  checked before publication, and integrity, signature and provenance are checked afterward.

Remaining risk: a crafted archive reaching npm through the registry could exploit parser, symlink or
memory-exhaustion defects in `tar`. The controls reduce exposure but do not remove the vulnerable code.
Reassess when npm ships `tar` 8 or newer.
