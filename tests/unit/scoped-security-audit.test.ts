import { describe, expect, test } from "bun:test";
import {
  buildScopedAuditArgs,
  dompurifyException,
} from "../../scripts/scoped-security-audit-policy.mjs";

const dompurifyLock = [
  '"dompurify": ["dompurify@3.4.17", "", {}, "sha512-x"],',
  '"monaco-editor": ["monaco-editor@0.58.0", "", {}, "sha512-y"],',
].join("\n");

describe("temporary DOMPurify audit exception", () => {
  test("ignores only the recorded advisories for the exact monaco-editor path", () => {
    const result = buildScopedAuditArgs({
      now: Date.parse("2026-12-04T12:00:00Z"),
      lock: dompurifyLock,
    });

    expect(result.dompurifyExceptionApplied).toBe(true);
    expect(result.args).toEqual([
      "audit",
      "--audit-level=high",
      ...dompurifyException.advisories.map((advisory) => `--ignore=${advisory}`),
    ]);
  });

  test("runs the audit unfiltered after expiry or when DOMPurify or monaco-editor changes", () => {
    const now = Date.parse("2026-12-04T12:00:00Z");
    const extraDompurify = '"dompurify": ["dompurify@3.5.0", "", {}, "sha512-z"],';
    for (const input of [
      { now: Date.parse(dompurifyException.expiresAt), lock: dompurifyLock },
      { now, lock: dompurifyLock.replace("3.4.17", "3.5.0") },
      { now, lock: `${dompurifyLock}\n${extraDompurify}` },
      { now, lock: dompurifyLock.replace("monaco-editor@0.58.0", "monaco-editor@0.59.0") },
      { now, lock: "" },
    ]) {
      expect(buildScopedAuditArgs(input)).toEqual({
        args: ["audit", "--audit-level=high"],
        dompurifyExceptionApplied: false,
      });
    }
  });
});
