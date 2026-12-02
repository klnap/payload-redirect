export function resolveTagCommit(ref: unknown, annotatedTags?: unknown[]): string;
export function assertReleaseMetadata(input: Record<string, unknown>): true;
export function verifyGitHubRelease(input: Record<string, unknown>): Promise<unknown>;
export function ensureGitHubRelease(input: Record<string, unknown>): Promise<unknown>;
