import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MAX_ANNOTATED_TAG_DEPTH = 8;

function assertCommitSha(value, label) {
  if (typeof value !== "string" || !/^[0-9a-f]{40}$/iu.test(value)) {
    throw new Error(`${label} must be a full Git commit SHA.`);
  }
}

export function resolveTagCommit(ref, annotatedTags = []) {
  let object = ref?.object;
  for (let depth = 0; depth <= MAX_ANNOTATED_TAG_DEPTH; depth += 1) {
    if (object?.type === "commit") return object.sha;
    if (object?.type !== "tag") {
      throw new Error("Release tag does not resolve to a commit.");
    }
    object = annotatedTags.find((tag) => tag.sha === object.sha)?.object;
  }
  throw new Error("Release tag exceeds the supported annotated-tag depth.");
}

export function assertReleaseMetadata({ ref, annotatedTags, release, tag, sourceSha }) {
  assertCommitSha(sourceSha, "Release source");
  if (ref?.ref !== `refs/tags/${tag}`)
    throw new Error(`Tag ${tag} is missing or has the wrong ref name.`);
  if (resolveTagCommit(ref, annotatedTags) !== sourceSha) {
    throw new Error(`Tag ${tag} does not point to the verified release source commit.`);
  }
  if (
    release?.tag_name !== tag ||
    release.draft === true ||
    release.prerelease === true ||
    release.immutable !== true
  ) {
    throw new Error(
      `GitHub Release ${tag} is missing, conflicting, unpublished, or not immutable.`,
    );
  }
  return true;
}

function createGitHubApi({ apiUrl, token, fetchImpl }) {
  const origin = new URL(apiUrl);
  if (origin.protocol !== "https:" || origin.username || origin.password) {
    throw new Error("GitHub API URL must be an HTTPS URL without embedded credentials.");
  }

  return async (route, { method = "GET", body } = {}) => {
    const url = new URL(route.replace(/^\//u, ""), `${origin.origin}/`);
    const response = await fetchImpl(url, {
      method,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      redirect: "error",
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    let data;
    try {
      data = await response.json();
    } catch {
      data = undefined;
    }
    return { status: response.status, data };
  };
}

function validateInputs({ repository, tag, sourceSha }) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(repository)) {
    throw new Error("GITHUB_REPOSITORY must identify one owner and repository.");
  }
  if (!/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(tag)) {
    throw new Error("Release tag must be a version tag.");
  }
  assertCommitSha(sourceSha, "Release source");
}

async function getTagState(api, repository, tag) {
  const ref = await api(`repos/${repository}/git/ref/tags/${encodeURIComponent(tag)}`);
  if (ref.status === 404) return undefined;
  if (ref.status < 200 || ref.status >= 300) {
    throw new Error(`GitHub could not read release tag ${tag} (HTTP ${ref.status}).`);
  }

  const annotatedTags = [];
  let object = ref.data?.object;
  for (let depth = 0; object?.type === "tag" && depth <= MAX_ANNOTATED_TAG_DEPTH; depth += 1) {
    const tagObject = await api(`repos/${repository}/git/tags/${object.sha}`);
    if (tagObject.status < 200 || tagObject.status >= 300) {
      throw new Error(`GitHub could not read annotated release tag ${tag}.`);
    }
    annotatedTags.push(tagObject.data);
    object = tagObject.data?.object;
  }
  return { ref: ref.data, annotatedTags };
}

async function getRelease(api, repository, tag) {
  const result = await api(`repos/${repository}/releases/tags/${encodeURIComponent(tag)}`);
  if (result.status === 404) return undefined;
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`GitHub could not read Release ${tag} (HTTP ${result.status}).`);
  }
  return result.data;
}

export async function verifyGitHubRelease({
  repository,
  tag,
  sourceSha,
  apiUrl = "https://api.github.com",
  token,
  fetchImpl = fetch,
}) {
  validateInputs({ repository, tag, sourceSha });
  if (!token) throw new Error("GitHub API token is required.");
  const api = createGitHubApi({ apiUrl, token, fetchImpl });
  const [tagState, release] = await Promise.all([
    getTagState(api, repository, tag),
    getRelease(api, repository, tag),
  ]);
  if (!tagState || !release) throw new Error(`GitHub tag or Release ${tag} is missing.`);
  assertReleaseMetadata({ ...tagState, release, tag, sourceSha });
  return release;
}

export async function ensureGitHubRelease(options) {
  const {
    repository,
    tag,
    sourceSha,
    apiUrl = "https://api.github.com",
    token,
    fetchImpl = fetch,
  } = options;
  validateInputs({ repository, tag, sourceSha });
  if (!token) throw new Error("GitHub API token is required.");
  const api = createGitHubApi({ apiUrl, token, fetchImpl });

  let tagState = await getTagState(api, repository, tag);
  if (!tagState) {
    const created = await api(`repos/${repository}/git/refs`, {
      method: "POST",
      body: { ref: `refs/tags/${tag}`, sha: sourceSha },
    });
    if (created.status >= 200 && created.status < 300) {
      tagState = await getTagState(api, repository, tag);
    } else {
      // A concurrent run or a lost create response is safe only when the existing tag matches.
      tagState = await getTagState(api, repository, tag);
      if (!tagState) {
        throw new Error(`GitHub could not create release tag ${tag} (HTTP ${created.status}).`);
      }
    }
  }
  if (!tagState) throw new Error(`GitHub release tag ${tag} was not created.`);
  if (resolveTagCommit(tagState.ref, tagState.annotatedTags) !== sourceSha) {
    throw new Error(
      `Existing release tag ${tag} points to a different commit; refusing to change it.`,
    );
  }

  let release = await getRelease(api, repository, tag);
  if (!release) {
    const created = await api(`repos/${repository}/releases`, {
      method: "POST",
      body: {
        tag_name: tag,
        target_commitish: sourceSha,
        name: tag,
        generate_release_notes: true,
        draft: false,
        prerelease: false,
      },
    });
    if (created.status >= 200 && created.status < 300) release = created.data;
    else {
      // A lost response or competing run is accepted only when the resulting release matches.
      release = await getRelease(api, repository, tag);
      if (!release) {
        throw new Error(`GitHub could not create Release ${tag} (HTTP ${created.status}).`);
      }
    }
  }

  assertReleaseMetadata({ ...tagState, release, tag, sourceSha });
  return release;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [action, sourceSha] = process.argv.slice(2);
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  const options = {
    repository: process.env.GITHUB_REPOSITORY ?? "",
    tag: `v${pkg.version}`,
    sourceSha: sourceSha ?? process.env.RELEASE_SOURCE_SHA ?? "",
    apiUrl: process.env.GITHUB_API_URL ?? "https://api.github.com",
    token: process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN,
  };
  if (action === "create") await ensureGitHubRelease(options);
  else if (action === "verify") await verifyGitHubRelease(options);
  else throw new Error("Usage: node scripts/github-release.mjs <create|verify> <source-sha>");
  console.log(`Verified immutable GitHub Release ${options.tag}.`);
}
