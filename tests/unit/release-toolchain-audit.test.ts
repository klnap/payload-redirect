import { describe, expect, test } from "bun:test";
import {
  evaluateReleaseToolchainAudit,
  releaseToolchainException,
} from "../../scripts/release-toolchain-audit-policy.mjs";

const advisory = (id: string, severity: string, name = "tar") => ({
  source: 1,
  name,
  title: `title ${id}`,
  url: `https://github.com/advisories/${id}`,
  severity,
  range: "<8.0.0",
});

const audit = (...via: unknown[]) => ({
  vulnerabilities: { tar: { via } },
});

const approved = releaseToolchainException.advisories.map((id) => advisory(id, "high"));
const now = Date.parse("2026-12-10T00:00:00Z");
const base = { now, npmVersion: "12.2.3", tarVersion: "7.5.22" };

describe("release toolchain audit exception", () => {
  test("passes when only the approved tar advisories are present", () => {
    const result = evaluateReleaseToolchainAudit({ ...base, audit: audit(...approved) });

    expect(result.exceptionApplies).toBe(true);
    expect(result.failures).toEqual([]);
    expect(result.approved).toHaveLength(3);
  });

  test("fails on an unapproved high tar advisory", () => {
    const result = evaluateReleaseToolchainAudit({
      ...base,
      audit: audit(...approved, advisory("GHSA-unlisted-0000", "high")),
    });

    expect(result.failures.join("\n")).toContain("GHSA-unlisted-0000");
    expect(result.failures).toHaveLength(1);
  });

  test("fails on any other package's high advisory, even with approved tar advisories", () => {
    const result = evaluateReleaseToolchainAudit({
      ...base,
      audit: {
        vulnerabilities: {
          tar: { via: approved },
          undici: { via: [advisory("GHSA-qrxm-fqhp-jwvm", "high", "undici")] },
        },
      },
    });

    expect(result.failures.join("\n")).toContain("GHSA-qrxm-fqhp-jwvm");
  });

  test("does not apply an approved ID to a different package", () => {
    const result = evaluateReleaseToolchainAudit({
      ...base,
      audit: {
        vulnerabilities: {
          other: { via: [advisory("GHSA-9239-v992-p74f", "high", "other")] },
        },
      },
    });

    expect(result.failures).toHaveLength(1);
  });

  test("fails all tar advisories after expiry", () => {
    const result = evaluateReleaseToolchainAudit({
      ...base,
      now: Date.parse(releaseToolchainException.expiresAt),
      audit: audit(...approved),
    });

    expect(result.exceptionApplies).toBe(false);
    expect(result.failures).toHaveLength(3);
  });

  test("fails all tar advisories when the installed npm or tar version changes", () => {
    for (const change of [
      { npmVersion: "12.2.4" },
      { tarVersion: "7.5.23" },
      { tarVersion: "8.1.5" },
    ]) {
      const result = evaluateReleaseToolchainAudit({
        ...base,
        ...change,
        audit: audit(...approved),
      });

      expect(result.exceptionApplies).toBe(false);
      expect(result.failures).toHaveLength(3);
    }
  });

  test("reports moderate advisories without failing", () => {
    const result = evaluateReleaseToolchainAudit({
      ...base,
      audit: audit(...approved, advisory("GHSA-moderate-0000", "moderate")),
    });

    expect(result.failures).toEqual([]);
    expect(result.reported.join("\n")).toContain("GHSA-moderate-0000");
  });

  test("ignores string entries that name a dependency with its own advisory", () => {
    const result = evaluateReleaseToolchainAudit({
      ...base,
      audit: { vulnerabilities: { npm: { via: ["tar"] }, tar: { via: approved } } },
    });

    expect(result.failures).toEqual([]);
  });

  test("fails closed on a high advisory without an identifying URL", () => {
    const result = evaluateReleaseToolchainAudit({
      ...base,
      audit: audit({ name: "tar", severity: "high", title: "no url" }),
    });

    expect(result.failures).toHaveLength(1);
  });
});
