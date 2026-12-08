import { describe, expect, test } from "bun:test";
import {
  evaluateReleaseToolchainAudit,
  releaseToolchainException,
} from "../../scripts/release-toolchain-audit-policy.mjs";

// The 19 advisories of the retired npm exception (f8793f8, scripts/scoped-security-audit-policy.mjs).
const RETIRED_19 = [
  "GHSA-25mm-r35j-6hgm",
  "GHSA-wpwg-r92p-fjjh",
  "GHSA-rgjp-p5j7-w36x",
  "GHSA-qv2w-fc3h-pm27",
  "GHSA-mpg7-vg3p-wc3m",
  "GHSA-mhqm-9wj8-w7r4",
  "GHSA-jmj2-9c5q-vw73",
  "GHSA-hqgx-p3r3-2cfg",
  "GHSA-gvrf-jx37-rjv5",
  "GHSA-6wwr-g865-f46r",
  "GHSA-4pf9-5fpx-xmr6",
  "GHSA-3wwj-8j6r-q339",
  "GHSA-98v3-7xjr-fg83",
  "GHSA-ffhw-4r4q-5cwv",
  "GHSA-7c32-79xj-j3jp",
  "GHSA-72fp-85cc-g945",
  "GHSA-ph3c-p786-j4rp",
  "GHSA-xm6h-2993-3ch9",
  "GHSA-9hmx-4f52-v64x",
];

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
  test("covers exactly the 22 confirmed advisories and no others", () => {
    expect([...releaseToolchainException.advisories].sort()).toEqual(
      ["GHSA-343g-5v7x-x325", "GHSA-5qxq-cgm8-6j7r", "GHSA-9239-v992-p74f", ...RETIRED_19].sort(),
    );
    expect(releaseToolchainException).toMatchObject({
      expiresAt: "2026-12-16T18:02:00Z",
      npm: "12.2.3",
      tar: "7.5.22",
    });
  });

  test("passes when only the approved tar advisories are present", () => {
    const result = evaluateReleaseToolchainAudit({ ...base, audit: audit(...approved) });

    expect(result.exceptionApplies).toBe(true);
    expect(result.failures).toEqual([]);
    expect(result.approved).toHaveLength(releaseToolchainException.advisories.length);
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
    expect(result.failures).toHaveLength(approved.length);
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
      expect(result.failures).toHaveLength(approved.length);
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
