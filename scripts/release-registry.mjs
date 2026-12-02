import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inspectChangesetsPack } from "./release-artifact.mjs";

const SLSA_PROVENANCE_PREDICATE = "https://slsa.dev/provenance/v1";

function parseProvenanceAttestation(attestation) {
  if (attestation?.predicateType !== SLSA_PROVENANCE_PREDICATE) return undefined;
  const payload = attestation.bundle?.dsseEnvelope?.payload;
  if (typeof payload !== "string" || payload.length === 0) return undefined;
  try {
    return JSON.parse(Buffer.from(payload, "base64").toString("utf8"));
  } catch {
    return undefined;
  }
}

export function assertRegistryReleaseEvidence({
  release,
  registryIntegrity,
  attestations,
  distTags,
  changelog,
  repository,
  workflowPath,
  sourceSha,
}) {
  const { name, version } = release?.packageJson ?? release ?? {};
  if (typeof name !== "string" || typeof version !== "string") {
    throw new Error("Verified package identity is missing from the release plan.");
  }

  const expectedSri = release.sri;
  if (
    typeof expectedSri !== "string" ||
    !String(registryIntegrity).split(/\s+/u).includes(expectedSri)
  ) {
    throw new Error(
      `npm registry integrity for ${name}@${version} does not match the verified tarball.`,
    );
  }
  if (distTags?.latest !== version) {
    throw new Error(
      `The npm latest dist-tag points to ${distTags?.latest ?? "no version"}, not ${version}.`,
    );
  }
  if (
    typeof changelog !== "string" ||
    !changelog.split(/\r?\n/u).some((line) => line.trim() === `## ${version}`)
  ) {
    throw new Error(`CHANGELOG.md has no entry for ${version}.`);
  }
  if (!Array.isArray(attestations) || attestations.length === 0) {
    throw new Error(`npm has no attestations for ${name}@${version}.`);
  }

  const expectedSubject = `pkg:npm/${name.replace(/^@/u, "%40")}@${version}`;
  const repositoryUrl = `https://github.com/${repository}`;
  const validProvenance = attestations.some((attestation) => {
    const statement = parseProvenanceAttestation(attestation);
    if (!statement || statement.predicateType !== SLSA_PROVENANCE_PREDICATE) return false;

    const matchingSubject = statement.subject?.some(
      (subject) => subject.name === expectedSubject && subject.digest?.sha512 === release.sha512,
    );
    if (!matchingSubject) return false;

    const definition = statement.predicate?.buildDefinition;
    const workflow = definition?.externalParameters?.workflow;
    const source = definition?.resolvedDependencies?.some(
      (dependency) =>
        dependency.digest?.gitCommit === sourceSha &&
        dependency.uri === `git+${repositoryUrl}@refs/heads/main`,
    );

    return (
      workflow?.repository === repositoryUrl &&
      workflow?.path === workflowPath &&
      workflow?.ref === "refs/heads/main" &&
      source === true
    );
  });
  if (!validProvenance) {
    throw new Error(
      `npm provenance for ${name}@${version} does not identify this workflow and source commit.`,
    );
  }

  return true;
}

export async function fetchNpmAttestations(attestationUrl, fetchImpl = fetch) {
  let url;
  try {
    url = new URL(attestationUrl);
  } catch {
    throw new Error("npm returned an invalid provenance URL.");
  }
  if (url.origin !== "https://registry.npmjs.org" || url.username || url.password) {
    throw new Error("npm provenance URL must use the official registry origin.");
  }

  const response = await fetchImpl(url, { redirect: "error" });
  if (!response.ok) throw new Error(`npm provenance endpoint returned ${response.status}.`);
  const body = await response.json();
  if (!Array.isArray(body?.attestations)) throw new Error("npm provenance response is invalid.");
  return body.attestations;
}

export async function verifyRegistryPublication({
  packDir,
  expectedSha512,
  sourceSha,
  repository,
  npmCli = "npm",
}) {
  const packageJson = JSON.parse(readFileSync("package.json", "utf8"));
  const packed = inspectChangesetsPack({
    packDir,
    expectedSha512,
    name: packageJson.name,
    version: packageJson.version,
    repository: packageJson.repository?.url,
  });
  const spec = `${packageJson.name}@${packageJson.version}`;
  const view = (field) => {
    const result = JSON.parse(
      execFileSync(
        npmCli,
        ["view", spec, field, "--json", "--registry=https://registry.npmjs.org/"],
        { encoding: "utf8" },
      ),
    );
    if (!Array.isArray(result)) return result;
    if (result.length !== 1)
      throw new Error(`npm returned unexpected ${field} metadata for ${spec}.`);
    return result[0];
  };
  const metadata = view("dist.attestations");
  if (!metadata?.url) throw new Error(`npm has no provenance URL for ${spec}.`);
  const tagsOutput = JSON.parse(
    execFileSync(
      npmCli,
      ["view", packageJson.name, "dist-tags", "--json", "--registry=https://registry.npmjs.org/"],
      { encoding: "utf8" },
    ),
  );
  if (Array.isArray(tagsOutput) && tagsOutput.length !== 1) {
    throw new Error(`npm returned unexpected dist-tag metadata for ${packageJson.name}.`);
  }
  const distTags = Array.isArray(tagsOutput) ? tagsOutput[0] : tagsOutput;
  assertRegistryReleaseEvidence({
    release: packed,
    registryIntegrity: view("dist.integrity"),
    attestations: await fetchNpmAttestations(metadata.url),
    distTags,
    changelog: readFileSync("CHANGELOG.md", "utf8"),
    repository,
    workflowPath: ".github/workflows/release.yml",
    sourceSha,
  });

  const verifyDir = mkdtempSync(path.join(os.tmpdir(), "npm-release-verify-"));
  try {
    execFileSync(
      npmCli,
      [
        "install",
        "--prefix",
        verifyDir,
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
        "--registry=https://registry.npmjs.org/",
        spec,
      ],
      { stdio: "inherit" },
    );
    execFileSync(
      npmCli,
      ["audit", "signatures", "--registry=https://registry.npmjs.org/", "--prefix", verifyDir],
      { stdio: "inherit" },
    );
  } finally {
    rmSync(verifyDir, { recursive: true, force: true });
  }
  return { package: spec, sri: packed.sri, sha512: packed.sha512 };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , action, packDir, expectedSha512, sourceSha, repository] = process.argv;
  if (action !== "verify" || !packDir || !expectedSha512 || !sourceSha || !repository) {
    throw new Error(
      "Usage: node scripts/release-registry.mjs verify <pack-dir> <sha512> <source-sha> <owner/repository>",
    );
  }
  const result = await verifyRegistryPublication({
    packDir,
    expectedSha512,
    sourceSha,
    repository,
  });
  console.log(`Verified ${result.package}: ${result.sri} (SHA-512 ${result.sha512}).`);
}
