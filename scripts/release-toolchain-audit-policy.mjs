// Temporary exception for the release toolchain only: the npm CLI that the release workflow installs
// (npm 12.2.3) bundles tar@7.5.22, which these advisories affect. The advisories are fixed only in tar 8.x,
// and no npm release bundles it. The exception applies to tar@7.5.22 inside npm@12.2.3 and nothing else.
export const releaseToolchainException = {
  expiresAt: "2026-12-16T18:02:00Z",
  npm: "12.2.3",
  tar: "7.5.22",
  advisories: ["GHSA-9239-v992-p74f", "GHSA-5qxq-cgm8-6j7r", "GHSA-343g-5v7x-x325"],
};

const BLOCKING_SEVERITIES = new Set(["high", "critical"]);

/**
 * Applies the exception to `npm audit --json` output for the installed release toolchain.
 * Advisories of high or critical severity fail unless the exception applies to them. Lower
 * severities are reported and do not fail.
 */
export function evaluateReleaseToolchainAudit({ now, npmVersion, tarVersion, audit }) {
  const exceptionApplies =
    now < Date.parse(releaseToolchainException.expiresAt) &&
    npmVersion === releaseToolchainException.npm &&
    tarVersion === releaseToolchainException.tar;

  const failures = new Set();
  const approved = new Set();
  const reported = new Set();
  for (const [packageName, vulnerability] of Object.entries(audit.vulnerabilities ?? {})) {
    for (const advisory of vulnerability.via ?? []) {
      // A string names a dependency that carries an advisory listed elsewhere, so it adds no finding.
      if (typeof advisory !== "object") continue;
      const id = advisory.url?.split("/").pop() ?? `unidentified advisory in ${packageName}`;
      const name = advisory.name ?? packageName;
      const label = `${id} ${name}@${advisory.range ?? "*"} (${advisory.severity})`;
      if (!BLOCKING_SEVERITIES.has(advisory.severity)) {
        reported.add(label);
        continue;
      }
      const isApproved =
        exceptionApplies && name === "tar" && releaseToolchainException.advisories.includes(id);
      if (isApproved) approved.add(label);
      else failures.add(`${label}: ${advisory.title ?? "no title"}`);
    }
  }

  return {
    exceptionApplies,
    approved: [...approved],
    failures: [...failures],
    reported: [...reported],
  };
}
