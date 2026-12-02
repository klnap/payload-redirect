export type PackageArchive = {
  files: string[];
  packageJson: Record<string, unknown>;
  sha256: string;
  sha512: string;
  sri: string;
  tarball: string;
};

export function inspectPackageTarball(
  tarballPath: string,
  expected?: { name?: string; version?: string; repository?: string },
): PackageArchive;

export function inspectChangesetsPack(options: {
  packDir: string;
  expectedSha512?: string;
  name?: string;
  version?: string;
  repository?: string;
}): PackageArchive & { release: Record<string, unknown> };
