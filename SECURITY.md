# Security policy

Report vulnerabilities through the repository's **Private vulnerability reporting** page:

`https://github.com/klnap/payload-redirect/security/advisories/new`

Do not open a public issue for an unpatched vulnerability.

## Dependency boundaries

- **Published package and runtime:** the package has no runtime dependencies. `payload` and
  `@payloadcms/db-postgres` are peer dependencies. None of the advisories below reach it.
- **Development dependencies:** CI and the release workflow run `bun audit --audit-level=high` on the
  frozen lockfile. The only active audit exception is the DOMPurify one in
  `scripts/scoped-security-audit-policy.mjs`, which expires on its recorded date.
- **Release toolchain:** the Node.js `npm` CLI, described next. It is not in the lockfile, so `bun audit`
  does not see it.

## Release toolchain: npm bundled `tar`

CI and release jobs use the npm that ships with the pinned Node.js version (24.22.3, npm 11.19.1) and
log the Node.js, npm and bundled `tar` versions. The repository no longer depends on the `npm` package.
That dependency was a second copy of the same bundled code and its removal is a simplification, not a
fix: the vulnerable `tar` is still the one npm runs.

- Every current npm release bundles `tar` 7.x: 11.19.1 and 11.20.0 bundle `tar@7.5.22`, and 12.2.3
  declares `^7.5.22`. The npm CLI default branch has no `tar` 8 change.
- Fixes for 22 published `node-tar` high-severity advisories require `tar` 8.x (GHSA-7c32-79xj-j3jp
  needs 8.0.2). `tar@7.5.22` is in the affected range of every one of them, so no patched npm exists.
- The previous `npm@12.2.3` devDependency was recorded in `bun.lock` as `tar@7.5.23`, but the installed
  bundled copy was `tar@7.5.22`. Lockfile metadata understated the installed version. A `tar` override
  only changed the lockfile entry and left the bundled code untouched, so it was not used.

Applicability to the release workflow:

- npm packs this repository's own source into a tarball, and extracts only archives from this
  repository's own release (`npm install` of the tarball, and of the published package after release).
- `verify-tarball.mjs` also installs the pinned peer packages and their registry dependencies into a
  throwaway consumer directory. Those registry archives are extracted by npm's `tar` and are not covered
  by the lockfile. Registry integrity checks are the only control for them.
- Installs use `--ignore-scripts`. The own-package audit uses `--legacy-peer-deps`.
- The publish job is separate from the verification jobs and holds the OIDC identity. SHA-512 is checked
  before publication, and integrity, signature and provenance are checked afterward.

Remaining risk: a crafted archive that reaches npm through the registry could exploit the parser,
symlink or memory-exhaustion defects in `tar`. The controls reduce exposure and do not remove the
vulnerable code. No exception is configured for this risk and none can waive it. Reassess when npm ships
`tar` 8 or newer.
