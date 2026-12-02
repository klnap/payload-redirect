# Releasing

This repository uses Changesets and npm Trusted Publishing. Do not publish manually or create
release tags by hand.

## Release lifecycle

1. Add a changeset for a consumer-visible change with `bun run changeset`.
2. Merge the pull request to `main` after the `verify` status check passes.
3. The Release workflow opens or updates a Release PR with the package version and changelog.
4. Review and merge the Release PR.
5. The workflow builds, packs, and verifies the tarball before publishing that exact artifact to npm.
6. After registry integrity, provenance, signatures, and the `latest` dist-tag match the verified
   archive, the workflow creates or verifies the matching `vX.Y.Z` tag and GitHub Release.

The version job uses its job-scoped `GITHUB_TOKEN`. GitHub may hold workflows triggered by its
Release PR for maintainer approval; approve those runs without bypassing required checks.

Use patch for compatible changes and minor for breaking changes while the package remains below
`1.0.0`. Internal, test-only, or documentation-only changes need no changeset unless they alter
published files or behavior.

## One-time external configuration

- Configure the GitHub `npm` environment to allow deployments from `main`. Do not add environment
  reviewers.
- Allow GitHub Actions to create and approve pull requests. Keep default workflow token permissions
  read-only, allow full-SHA-pinned actions, and require SHA pinning.
- Protect `main` with a squash-only pull-request ruleset, required `verify` status check, linear
  history, and deletion/non-fast-forward restrictions.
- Protect `v*` tags from updates and deletion, and enable immutable releases.
- Enable the dependency graph, vulnerability alerts, secret scanning, push protection, and private
  vulnerability reporting.
- Install the Renovate GitHub App if automated dependency updates are wanted.
- Bind npm Trusted Publishing to GitHub owner `klnap`, repository `payload-redirect`, workflow
  `release.yml`, and environment `npm`. Do not configure an npm token.
- Verify an existing publisher before changing it:

  ```sh
  npm trust list @klnap/payload-redirect
  ```

npm Trusted Publishing requires npm CLI `11.5.1+` and Node.js `22.14.0+`. The workflow pins npm
`12.2.3` and runs on Node.js 24. npm creates provenance automatically for trusted publications.
After verifying the first OIDC publication, enable “Require two-factor authentication and disallow
tokens” in npm publishing access settings.

Never replace an existing Trusted Publisher or weaken repository protections without explicit
maintainer approval. Repository and npm settings are external to this source tree.

## Partial-publication recovery

The release workflow verifies the exact Changesets archive before publication. If the npm publish
action reports an error after npm may have accepted the package, the workflow independently checks
that version against the retained archive, registry integrity, npm provenance, signatures, and
`latest` dist-tag before it creates GitHub release metadata.

Do not rerun or manually invoke publication for a version that may already exist on npm. npm package versions are immutable. If `verify-publication` fails, do not use **Re-run all jobs** or a failed-job rerun: either can execute the publisher again.

## Verify an uncertain publication

Use the failed workflow run, its `Verify the exact packed release artifact` log, and the same retained pack artifact. Obtain the expected SHA-512, source commit, Changesets pack artifact ID, repository and package version from that run. Download the artifact by ID while it remains available:

```sh
set -eu
RUN_ID=123456789
ARTIFACT_ID=987654321
EXPECTED_SHA512=replace-with-the-logged-128-character-hex-digest
SOURCE_SHA=replace-with-the-logged-source-commit
REPOSITORY=klnap/payload-redirect
PACK_ROOT="$(mktemp -d)"
ARCHIVE="$PACK_ROOT/changesets-pack.zip"

gh api "repos/$REPOSITORY/actions/artifacts/$ARTIFACT_ID/zip" > "$ARCHIVE"
mkdir "$PACK_ROOT/unpacked"
unzip -q "$ARCHIVE" -d "$PACK_ROOT/unpacked"
PACK_DIR="$(find "$PACK_ROOT/unpacked" -name publish-plan.json -type f -print -quit | xargs -r dirname)"
test -n "$PACK_DIR"
node scripts/await-registry.mjs
node scripts/release-artifact.mjs --pack-dir "$PACK_DIR" "$EXPECTED_SHA512"
node scripts/release-registry.mjs verify "$PACK_DIR" "$EXPECTED_SHA512" "$SOURCE_SHA" "$REPOSITORY"
```

Run the commands from a checkout of the exact source commit used by the release. The verification command checks the package identity and version in that checkout, the Changesets plan checksum, exact archive SHA-512, registry integrity, provenance source and workflow, changelog heading, `latest` dist-tag, and npm signatures. It installs the published package with lifecycle scripts disabled. A successful result establishes that the immutable registry version matches the verified candidate; it does not publish anything.

If the registry has not finished serving the version or attestations, wait and rerun only these read-only verification commands. Do not retry publication.

If the artifact expired or its digest cannot be established, stop. Do not rebuild a replacement and treat it as the original release artifact. Preserve the failed run and ask a maintainer to decide how to proceed.

## Repair GitHub release metadata

Only after registry verification succeeds, inspect or create the tag and release metadata at the verified source commit:

```sh
GH_TOKEN="$(gh auth token)" RELEASE_SOURCE_SHA="$SOURCE_SHA" node scripts/github-release.mjs verify "$SOURCE_SHA"
```

If verification reports that tag or release metadata is absent, review the run and registry evidence, then an authorized maintainer may run:

```sh
GH_TOKEN="$(gh auth token)" node scripts/github-release.mjs create "$SOURCE_SHA"
GH_TOKEN="$(gh auth token)" node scripts/github-release.mjs verify "$SOURCE_SHA"
```

The helper creates only missing metadata. It refuses to move a conflicting tag or accept a release that is a draft, prerelease, points to another tag, or is not immutable. It never publishes to npm. If metadata creation fails, repeat verification first; the helper accepts an existing result only after checking its exact target and release state.

The normal workflow performs registry verification before metadata creation and performs a final read-only verification afterward. These local recovery commands do not establish that GitHub-hosted Trusted Publishing accepted a future workflow configuration; only an authorized hosted release run can establish that.
