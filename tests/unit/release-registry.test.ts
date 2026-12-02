import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach } from "bun:test";
import {
  assertRegistryReleaseEvidence,
  fetchNpmAttestations,
} from "../../scripts/release-registry.mjs";
import { inspectChangesetsPack } from "../../scripts/release-artifact.mjs";

const sourceSha = "a".repeat(40);
const sha512 = "b".repeat(128);
const repository = "klnap/payload-redirect";
const workflowPath = ".github/workflows/release.yml";
const payload = {
  predicateType: "https://slsa.dev/provenance/v1",
  subject: [{ name: "pkg:npm/%40klnap/payload-redirect@0.4.13", digest: { sha512 } }],
  predicate: {
    buildDefinition: {
      externalParameters: {
        workflow: {
          repository: `https://github.com/${repository}`,
          path: workflowPath,
          ref: "refs/heads/main",
        },
      },
      resolvedDependencies: [
        {
          uri: `git+https://github.com/${repository}@refs/heads/main`,
          digest: { gitCommit: sourceSha },
        },
      ],
    },
  },
};
const attestation = {
  predicateType: payload.predicateType,
  bundle: { dsseEnvelope: { payload: Buffer.from(JSON.stringify(payload)).toString("base64") } },
};
const evidence = () => ({
  release: {
    name: "@klnap/payload-redirect",
    version: "0.4.13",
    sha512,
    sri: `sha512-${Buffer.from(sha512, "hex").toString("base64")}`,
  },
  registryIntegrity: `sha512-${Buffer.from(sha512, "hex").toString("base64")}`,
  attestations: [attestation],
  distTags: { latest: "0.4.13" },
  changelog: "## 0.4.13",
  repository,
  workflowPath,
  sourceSha,
});
const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("registry release evidence", () => {
  test("accepts only exact archive integrity, package provenance, source, workflow, and dist-tag", () => {
    expect(assertRegistryReleaseEvidence(evidence())).toBe(true);
  });

  test("accepts the real packed-artifact object shape from Changesets validation", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "redirect-release-registry-"));
    temporaryDirectories.push(root);
    const source = path.join(root, "source");
    const packDir = path.join(root, "pack");
    mkdirSync(path.join(source, "package"), { recursive: true });
    mkdirSync(packDir);
    writeFileSync(
      path.join(source, "package/package.json"),
      JSON.stringify({
        name: "@klnap/payload-redirect",
        version: "0.4.13",
        repository: { url: "git+https://github.com/klnap/payload-redirect.git" },
        publishConfig: { access: "public", registry: "https://registry.npmjs.org/" },
      }),
    );
    const tarballPath = path.join(packDir, "package.tgz");
    execFileSync("tar", ["-czf", tarballPath, "-C", source, "package"]);
    const tarball = readFileSync(tarballPath);
    writeFileSync(
      path.join(packDir, "publish-plan.json"),
      JSON.stringify({
        plan: [
          {
            kind: "publish",
            name: "@klnap/payload-redirect",
            version: "0.4.13",
            tarball: {
              path: "package.tgz",
              integrity: `sha256-${createHash("sha256").update(tarball).digest("base64")}`,
            },
          },
        ],
      }),
    );
    const packed = inspectChangesetsPack({ packDir });
    const statement = {
      ...payload,
      subject: [
        {
          name: "pkg:npm/%40klnap/payload-redirect@0.4.13",
          digest: { sha512: packed.sha512 },
        },
      ],
    };
    const packedAttestation = {
      predicateType: statement.predicateType,
      bundle: {
        dsseEnvelope: { payload: Buffer.from(JSON.stringify(statement)).toString("base64") },
      },
    };
    expect(
      assertRegistryReleaseEvidence({
        ...evidence(),
        release: packed,
        registryIntegrity: packed.sri,
        attestations: [packedAttestation],
      }),
    ).toBe(true);
  });

  test.each([
    ["archive integrity", { registryIntegrity: "sha512-wrong" }],
    ["dist-tag", { distTags: { latest: "0.4.12" } }],
    ["changelog", { changelog: "no release heading" }],
    ["similar changelog version", { changelog: "## 0.4.130" }],
    ["missing attestation", { attestations: [] }],
    ["source commit", { sourceSha: "c".repeat(40) }],
    ["repository", { repository: "other/package" }],
  ])("rejects mismatched %s evidence", (_name, replacement) => {
    expect(() => assertRegistryReleaseEvidence({ ...evidence(), ...replacement })).toThrow();
  });

  test("rejects external or redirecting attestation endpoints", async () => {
    const fetchImpl = async () => new Response(JSON.stringify({ attestations: [] }));
    await expect(
      fetchNpmAttestations("https://attacker.example/provenance", fetchImpl),
    ).rejects.toThrow("official registry");
    await expect(
      fetchNpmAttestations(
        "https://registry.npmjs.org/attestations",
        async () => new Response(null, { status: 302 }),
      ),
    ).rejects.toThrow("302");
  });

  test("accepts attestation JSON only from the npm registry endpoint", async () => {
    const result = await fetchNpmAttestations(
      "https://registry.npmjs.org/-/npm/v1/attestations/pkg",
      async (_url, init) => {
        expect(init?.redirect).toBe("error");
        return Response.json({ attestations: [attestation] });
      },
    );
    expect(result).toEqual([attestation]);
  });
});
