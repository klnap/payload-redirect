import { describe, expect, test } from "bun:test";
import {
  buildScopedAuditArgs,
  npmTarException,
} from "../../scripts/scoped-security-audit-policy.mjs";

const manifest = { devDependencies: { npm: "12.2.3" } };
const lock = [
  '"npm": ["npm@12.2.3"',
  '"npm/tar": ["tar@7.5.23"',
  '"npm/libnpmdiff": ["libnpmdiff@9.0.5"',
  '"npm/node-gyp": ["node-gyp@13.1.0"',
  '"npm/pacote": ["pacote@22.0.1"',
].join("\n");

describe("temporary npm/tar audit exception", () => {
  test("ignores only the recorded advisories while the exact dependency paths match", () => {
    const result = buildScopedAuditArgs({
      now: Date.parse("2026-12-02T18:02:01Z"),
      manifest,
      lock,
    });

    expect(result.exceptionApplied).toBe(true);
    expect(result.args).toEqual([
      "audit",
      "--audit-level=high",
      ...npmTarException.advisories.map((advisory) => `--ignore=${advisory}`),
    ]);
  });

  test("runs the unfiltered audit after expiry", () => {
    expect(
      buildScopedAuditArgs({
        now: Date.parse(npmTarException.expiresAt),
        manifest,
        lock,
      }),
    ).toEqual({ args: ["audit", "--audit-level=high"], exceptionApplied: false });
  });

  test("runs the unfiltered audit when npm, tar, or a recorded path changes", () => {
    for (const input of [
      { manifest: { devDependencies: { npm: "12.2.4" } }, lock },
      { manifest, lock: lock.replace("tar@7.5.23", "tar@8.0.5") },
      {
        manifest,
        lock: lock.replace('"npm/pacote": ["pacote@22.0.1"', '"npm/pacote": ["pacote@23.0.0"'),
      },
    ]) {
      expect(buildScopedAuditArgs({ now: Date.parse("2026-12-02T18:02:01Z"), ...input })).toEqual({
        args: ["audit", "--audit-level=high"],
        exceptionApplied: false,
      });
    }
  });
});
