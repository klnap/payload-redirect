import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  lstatSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test } from "bun:test";
import { inspectChangesetsPack, inspectPackageTarball } from "../../scripts/release-artifact.mjs";

const temporaryDirectories: string[] = [];

function fixture(entries: Record<string, string>, planPath = "package.tgz") {
  const root = mkdtempSync(path.join(os.tmpdir(), "redirect-release-artifact-"));
  temporaryDirectories.push(root);
  const source = path.join(root, "source");
  const pack = path.join(root, "pack");
  mkdirSync(source);
  mkdirSync(pack);
  for (const [file, contents] of Object.entries(entries)) {
    const target = path.join(source, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, contents);
  }
  const tarball = path.join(pack, "package.tgz");
  execFileSync("tar", ["-czf", tarball, "-C", source, "package"]);
  const bytes = readFileSync(tarball);
  writeFileSync(
    path.join(pack, "publish-plan.json"),
    JSON.stringify({
      plan: [
        {
          kind: "publish",
          name: "@klnap/payload-redirect",
          version: "0.4.13",
          tarball: {
            path: planPath,
            integrity: `sha256-${createHash("sha256").update(bytes).digest("base64")}`,
          },
        },
      ],
    }),
  );
  return { root, source, pack, tarball };
}

const manifest = JSON.stringify({
  name: "@klnap/payload-redirect",
  version: "0.4.13",
  repository: { url: "git+https://github.com/klnap/payload-redirect.git" },
  publishConfig: { access: "public", registry: "https://registry.npmjs.org/" },
});

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("release artifact validation", () => {
  test("accepts the exact package in a Changesets plan and returns immutable digests", () => {
    const sample = fixture({
      "package/package.json": manifest,
      "package/dist/index.js": "export {};",
    });
    const inspected = inspectChangesetsPack({
      packDir: sample.pack,
      name: "@klnap/payload-redirect",
      version: "0.4.13",
      repository: "git+https://github.com/klnap/payload-redirect.git",
    });
    expect(inspected.sha512).toMatch(/^[a-f0-9]{128}$/u);
    expect(inspected.sri).toBe(`sha512-${Buffer.from(inspected.sha512, "hex").toString("base64")}`);
    expect(inspectPackageTarball(sample.tarball).packageJson.version).toBe("0.4.13");
  });

  test("rejects a missing or malformed Changesets plan", () => {
    const sample = fixture({ "package/package.json": manifest });
    expect(() => inspectChangesetsPack({ packDir: path.join(sample.root, "missing") })).toThrow();
    writeFileSync(path.join(sample.pack, "publish-plan.json"), "not json");
    expect(() => inspectChangesetsPack({ packDir: sample.pack })).toThrow("invalid JSON");
  });

  test("rejects missing, corrupt, and checksum-mismatched archives", () => {
    const sample = fixture({ "package/package.json": manifest });
    expect(() => inspectPackageTarball(path.join(sample.pack, "missing.tgz"))).toThrow();
    writeFileSync(sample.tarball, "not a gzip archive");
    expect(() => inspectPackageTarball(sample.tarball)).toThrow("corrupt");
    const corrupt = fixture({ "package/package.json": manifest });
    writeFileSync(`${corrupt.pack}/publish-plan.json`, JSON.stringify({ plan: [] }));
    writeFileSync(
      `${corrupt.pack}/publish-plan.json`,
      JSON.stringify({
        plan: [
          {
            kind: "publish",
            name: "@klnap/payload-redirect",
            version: "0.4.13",
            tarball: { path: "package.tgz", integrity: "sha256-invalid" },
          },
        ],
      }),
    );
    expect(() => inspectChangesetsPack({ packDir: corrupt.pack })).toThrow(
      "checksum does not match",
    );
  });

  test("rejects wrong identity, version, repository, and downloaded digest", () => {
    const sample = fixture({ "package/package.json": manifest });
    expect(() => inspectChangesetsPack({ packDir: sample.pack, name: "wrong" })).toThrow(
      "name does not match",
    );
    expect(() => inspectChangesetsPack({ packDir: sample.pack, version: "9.9.9" })).toThrow(
      "version does not match",
    );
    expect(() => inspectChangesetsPack({ packDir: sample.pack, repository: "wrong" })).toThrow(
      "repository does not match",
    );
    expect(() =>
      inspectChangesetsPack({ packDir: sample.pack, expectedSha512: "0".repeat(128) }),
    ).toThrow("SHA-512");
  });

  test("rejects traversal, absolute paths, and symlinks in artifact paths", () => {
    const sample = fixture({ "package/package.json": manifest }, "../outside.tgz");
    expect(() => inspectChangesetsPack({ packDir: sample.pack })).toThrow("safe relative path");
    const outside = path.join(sample.root, "outside.tgz");
    symlinkSync(sample.tarball, outside);
    writeFileSync(
      path.join(sample.pack, "publish-plan.json"),
      JSON.stringify({
        plan: [
          {
            kind: "publish",
            name: "@klnap/payload-redirect",
            version: "0.4.13",
            tarball: { path: "../outside.tgz", integrity: "x" },
          },
        ],
      }),
    );
    expect(() => inspectChangesetsPack({ packDir: sample.pack })).toThrow("safe relative path");
    expect(lstatSync(outside).isSymbolicLink()).toBe(true);

    const linked = fixture({ "package/package.json": manifest });
    symlinkSync(linked.tarball, path.join(linked.pack, "alias.tgz"));
    writeFileSync(
      path.join(linked.pack, "publish-plan.json"),
      JSON.stringify({
        plan: [
          {
            kind: "publish",
            name: "@klnap/payload-redirect",
            version: "0.4.13",
            tarball: { path: "alias.tgz", integrity: "sha256-invalid" },
          },
        ],
      }),
    );
    expect(() => inspectChangesetsPack({ packDir: linked.pack })).toThrow("symbolic links");
  });

  test("rejects symbolic links and unsafe or unexpected archive entries", () => {
    const linked = fixture({ "package/package.json": manifest });
    const linkedEntry = path.join(linked.source, "package", "dist", "linked.js");
    mkdirSync(path.dirname(linkedEntry), { recursive: true });
    symlinkSync("index.js", linkedEntry);
    execFileSync("tar", ["-czf", linked.tarball, "-C", linked.source, "package"]);
    expect(() => inspectPackageTarball(linked.tarball)).toThrow("links or special files");

    const unsafe = fixture({ "package/package.json": manifest });
    writeFileSync(path.join(unsafe.source, "package", "escape"), "bad");
    execFileSync(
      "tar",
      [
        "-czf",
        unsafe.tarball,
        "--transform=s|package/escape|../escape|",
        "-C",
        unsafe.source,
        "package",
      ],
      { stdio: "ignore" },
    );
    expect(() => inspectPackageTarball(unsafe.tarball)).toThrow("unsafe path");
    const unexpected = fixture({ "package/package.json": manifest, "package/private.txt": "bad" });
    expect(() => inspectPackageTarball(unexpected.tarball)).toThrow(
      "Unexpected package archive entry",
    );
  });
});
