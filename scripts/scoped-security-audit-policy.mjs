export const npmTarException = {
  expiresAt: "2026-12-16T18:02:00Z",
  npm: "12.2.3",
  tar: "7.5.23",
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
  ],
};

export function buildScopedAuditArgs({ now, manifest, lock }) {
  const isExceptionApplicable =
    now < Date.parse(npmTarException.expiresAt) &&
    manifest.devDependencies?.npm === npmTarException.npm &&
    lock.includes(`"npm": ["npm@${npmTarException.npm}"`) &&
    lock.includes(`"npm/tar": ["tar@${npmTarException.tar}"`) &&
    [
      '"npm/libnpmdiff": ["libnpmdiff@9.0.5"',
      '"npm/node-gyp": ["node-gyp@13.1.0"',
      '"npm/pacote": ["pacote@22.0.1"',
    ].every((dependency) => lock.includes(dependency));

  const args = ["audit", "--audit-level=high"];
  if (isExceptionApplicable) {
    for (const advisory of npmTarException.advisories) args.push(`--ignore=${advisory}`);
  }

  return { args, exceptionApplied: isExceptionApplicable };
}
