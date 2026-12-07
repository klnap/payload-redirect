// Upstream-blocked: monaco-editor@0.58.0 vendors DOMPurify 3.4.17 (no runtime import of the npm package).
// Remove when monaco-editor ships a stable release vendoring DOMPurify >= 3.5.0.
export const dompurifyException = {
  expiresAt: "2026-12-18T00:00:00Z",
  dompurify: "3.4.17",
  monaco: "0.58.0",
  advisories: ["GHSA-hrxw-jjj6-2g2j", "GHSA-qm7q-q8h9-jg8q"],
};

export function buildScopedAuditArgs({ now, lock }) {
  const isDompurifyExceptionApplicable =
    now < Date.parse(dompurifyException.expiresAt) &&
    lock.split(`"dompurify": ["dompurify@`).length === 2 &&
    lock.includes(`"dompurify": ["dompurify@${dompurifyException.dompurify}"`) &&
    lock.includes(`"monaco-editor": ["monaco-editor@${dompurifyException.monaco}"`);

  const args = ["audit", "--audit-level=high"];
  if (isDompurifyExceptionApplicable) {
    for (const advisory of dompurifyException.advisories) args.push(`--ignore=${advisory}`);
  }

  return {
    args,
    dompurifyExceptionApplied: isDompurifyExceptionApplicable,
  };
}
