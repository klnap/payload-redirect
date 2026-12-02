import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { appendFileSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const allowedFiles = new Set([
  "package/package.json",
  "package/README.md",
  "package/CHANGELOG.md",
  "package/LICENSE",
  "package/docs/FAILURE_SEMANTICS.md",
  "package/docs/performance.md",
]);

function safePath(root, relativePath, name) {
  if (
    typeof relativePath !== "string" ||
    relativePath.length === 0 ||
    relativePath.includes("\\") ||
    relativePath.includes("\0") ||
    path.posix.isAbsolute(relativePath) ||
    path.win32.isAbsolute(relativePath) ||
    relativePath.split("/").includes("..")
  ) {
    throw new Error(`${name} must be a safe relative path.`);
  }

  const resolved = path.resolve(root, relativePath);
  const relative = path.relative(root, resolved);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`${name} escapes the artifact directory.`);
  }

  let current = root;
  for (const segment of relative.split(path.sep)) {
    current = path.join(current, segment);
    const stat = lstatSync(current);
    if (stat.isSymbolicLink()) throw new Error(`${name} must not use symbolic links.`);
  }
  const realPath = realpathSync(resolved);
  const realRelative = path.relative(root, realPath);
  if (
    realRelative === ".." ||
    realRelative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(realRelative)
  ) {
    throw new Error(`${name} resolves outside the artifact directory.`);
  }
  return resolved;
}

function listAndValidateArchive(tarball) {
  let names;
  let details;
  try {
    names = execFileSync("tar", ["--quoting-style=escape", "-tzf", tarball], {
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
    });
    details = execFileSync("tar", ["--quoting-style=escape", "-tvzf", tarball], {
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
    });
  } catch {
    throw new Error("Package archive is missing, corrupt, or not a valid gzip tarball.");
  }

  for (const line of details.split(/\r?\n/u).filter(Boolean)) {
    if (line[0] !== "-" && line[0] !== "d") {
      throw new Error("Package archive must not contain links or special files.");
    }
  }

  const files = names.split(/\r?\n/u).filter(Boolean);
  const seen = new Set();
  for (const entry of files) {
    const normalized = entry.endsWith("/") ? entry.slice(0, -1) : entry;
    if (
      normalized.includes("\\") ||
      normalized.includes("\0") ||
      path.posix.isAbsolute(normalized) ||
      path.win32.isAbsolute(normalized) ||
      normalized.split("/").includes("..")
    ) {
      throw new Error("Package archive contains an unsafe path.");
    }
    if (seen.has(normalized))
      throw new Error(`Package archive contains a duplicate path: ${normalized}`);
    seen.add(normalized);

    const isDirectory = entry.endsWith("/") || normalized === "package";
    const allowed =
      allowedFiles.has(normalized) ||
      normalized.startsWith("package/dist/") ||
      (isDirectory && ["package", "package/dist", "package/docs"].includes(normalized));
    if (!allowed) throw new Error(`Unexpected package archive entry: ${normalized}`);
  }

  return files;
}

function readPackageManifest(tarball) {
  try {
    return JSON.parse(
      execFileSync("tar", ["-xOf", tarball, "package/package.json"], { encoding: "utf8" }),
    );
  } catch {
    throw new Error("Package archive does not contain a readable package/package.json.");
  }
}

function validatePackageManifest(pkg, { name, version, repository } = {}) {
  if (typeof pkg.name !== "string" || typeof pkg.version !== "string") {
    throw new Error("Package archive has an invalid package identity.");
  }
  if (name && pkg.name !== name)
    throw new Error("Package archive name does not match the source package.");
  if (version && pkg.version !== version) {
    throw new Error("Package archive version does not match the source package.");
  }
  if (repository && pkg.repository?.url !== repository) {
    throw new Error("Package archive repository does not match the source repository.");
  }
  if (
    pkg.private === true ||
    pkg.publishConfig?.access !== "public" ||
    pkg.publishConfig?.registry !== "https://registry.npmjs.org/"
  ) {
    throw new Error("Package archive publishing metadata is unsafe.");
  }
}

export function inspectPackageTarball(tarballPath, expected = {}) {
  const absolute = path.resolve(tarballPath);
  const stat = lstatSync(absolute);
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new Error("Package archive must be a regular file, not a symbolic link.");
  }
  const tarball = realpathSync(absolute);
  const files = listAndValidateArchive(tarball);
  const pkg = readPackageManifest(tarball);
  validatePackageManifest(pkg, expected);
  const bytes = readFileSync(tarball);
  return {
    files,
    packageJson: pkg,
    sha256: createHash("sha256").update(bytes).digest("base64"),
    sha512: createHash("sha512").update(bytes).digest("hex"),
    sri: `sha512-${createHash("sha512").update(bytes).digest("base64")}`,
    tarball,
  };
}

export function inspectChangesetsPack({ packDir, expectedSha512, ...expected }) {
  const rootInput = path.resolve(packDir);
  const rootStat = lstatSync(rootInput);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error("Changesets pack directory must be a real directory.");
  }
  const root = realpathSync(rootInput);
  const planPath = safePath(root, "publish-plan.json", "Publish plan path");
  if (!lstatSync(planPath).isFile())
    throw new Error("Changesets publish plan is not a regular file.");

  let plan;
  try {
    plan = JSON.parse(readFileSync(planPath, "utf8"));
  } catch {
    throw new Error("Changesets publish plan is missing or invalid JSON.");
  }
  const releases = plan.plan?.flat?.().filter((item) => item?.kind === "publish") ?? [];
  if (releases.length !== 1) {
    throw new Error(
      `Expected one package tarball in the Changesets plan, found ${releases.length}.`,
    );
  }

  const release = releases[0];
  const tarballPath = safePath(root, release.tarball?.path, "Publish plan tarball path");
  if (!lstatSync(tarballPath).isFile())
    throw new Error("Publish plan tarball is not a regular file.");
  const inspected = inspectPackageTarball(tarballPath, expected);
  const expectedSha256 = `sha256-${inspected.sha256}`;
  if (release.tarball?.integrity !== expectedSha256) {
    throw new Error("Package archive checksum does not match the Changesets publish plan.");
  }
  if (
    release.name !== inspected.packageJson.name ||
    release.version !== inspected.packageJson.version
  ) {
    throw new Error("Package archive identity does not match the Changesets publish plan.");
  }
  if (expectedSha512 && inspected.sha512 !== expectedSha512) {
    throw new Error("Downloaded package SHA-512 does not match the verified pack artifact.");
  }

  return { ...inspected, release };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , mode, packDir, expectedSha512] = process.argv;
  if (mode !== "--pack-dir" || !packDir) {
    throw new Error("Usage: node scripts/release-artifact.mjs --pack-dir <directory> [sha512]");
  }
  const source = JSON.parse(readFileSync("package.json", "utf8"));
  const result = inspectChangesetsPack({
    packDir,
    expectedSha512,
    name: source.name,
    version: source.version,
    repository: source.repository?.url,
  });
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `tarball-sha512=${result.sha512}\n`);
  }
  console.log(
    `Verified ${result.packageJson.name}@${result.packageJson.version} SHA-512 ${result.sha512}.`,
  );
}
