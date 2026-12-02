export function assertRegistryReleaseEvidence(input: Record<string, unknown>): true;
export function fetchNpmAttestations(
  attestationUrl: string,
  fetchImpl?: (input: URL | string, init?: RequestInit) => Promise<Response>,
): Promise<unknown[]>;
export function verifyRegistryPublication(input: {
  packDir: string;
  expectedSha512: string;
  sourceSha: string;
  repository: string;
  npmCli?: string;
}): Promise<{ package: string; sri: string; sha512: string }>;
