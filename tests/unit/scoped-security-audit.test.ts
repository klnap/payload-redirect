import { describe, expect, test } from "bun:test";
import {
  buildScopedAuditArgs,
  dompurifyException,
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
const dompurifyLock = [
  '"dompurify": ["dompurify@3.4.17", "", {}, "sha512-x"],',
  '"monaco-editor": ["monaco-editor@0.58.0", "", {}, "sha512-y"],',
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
    ).toEqual({
      args: ["audit", "--audit-level=high"],
      exceptionApplied: false,
      dompurifyExceptionApplied: false,
    });
  });

  test("ignores only the recorded DOMPurify advisories for the exact monaco-editor path", () => {
    const result = buildScopedAuditArgs({
      now: Date.parse("2026-12-04T12:00:00Z"),
      manifest,
      lock: `${lock}\n${dompurifyLock}`,
    });

    expect(result.dompurifyExceptionApplied).toBe(true);
    expect(result.args).toEqual([
      "audit",
      "--audit-level=high",
      ...npmTarException.advisories.map((advisory) => `--ignore=${advisory}`),
      ...dompurifyException.advisories.map((advisory) => `--ignore=${advisory}`),
    ]);
  });

  test("runs the DOMPurify check unfiltered after expiry or when DOMPurify changes", () => {
    const now = Date.parse("2026-12-04T12:00:00Z");
    const extraDompurify = '"dompurify": ["dompurify@3.5.0", "", {}, "sha512-z"],';
    for (const input of [
      { now: Date.parse(dompurifyException.expiresAt), lock: `${lock}\n${dompurifyLock}` },
      { now, lock: `${lock}\n${dompurifyLock.replace("3.4.17", "3.5.0")}` },
      { now, lock: `${lock}\n${dompurifyLock}\n${extraDompurify}` },
      {
        now,
        lock: `${lock}\n${dompurifyLock.replace("monaco-editor@0.58.0", "monaco-editor@0.59.0")}`,
      },
    ]) {
      const result = buildScopedAuditArgs({ manifest, ...input });
      expect(result.dompurifyExceptionApplied).toBe(false);
      expect(
        result.args.some(
          (arg) => arg.startsWith("--ignore=GHSA-hrxw") || arg.startsWith("--ignore=GHSA-qm7q"),
        ),
      ).toBe(false);
    }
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
        dompurifyExceptionApplied: false,
      });
    }
  });
});
