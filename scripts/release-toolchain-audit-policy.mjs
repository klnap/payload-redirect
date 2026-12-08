// Temporary exception for the release toolchain only: the npm CLI that the release workflow installs
// (npm 12.2.3) bundles tar@7.5.22, which these advisories affect. The advisories are fixed only in tar 8.x,
// and no npm release bundles it. The exception applies to tar@7.5.22 inside npm@12.2.3 and nothing else.
// The first 19 IDs are the advisories of the retired npm exception (npm 12.2.3 / tar 7.5.23 record,
// f8793f8); the last 3 were approved separately for tar@7.5.22.
export const releaseToolchainException = {
  expiresAt: "2026-12-16T18:02:00Z",
  npm: "12.2.3",
  tar: "7.5.22",
  advisories: [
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
    "GHSA-9239-v992-p74f",
    "GHSA-5qxq-cgm8-6j7r",
    "GHSA-343g-5v7x-x325",
  ],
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
