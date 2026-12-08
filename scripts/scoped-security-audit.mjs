import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { buildScopedAuditArgs, dompurifyException } from "./scoped-security-audit-policy.mjs";

const lock = readFileSync("bun.lock", "utf8");
const { args, dompurifyExceptionApplied } = buildScopedAuditArgs({
  now: Date.now(),
  lock,
});
if (dompurifyExceptionApplied) {
  console.warn(
    `Applying the temporary DOMPurify ${dompurifyException.dompurify} exception (monaco-editor ${dompurifyException.monaco}) through ${dompurifyException.expiresAt}; all other high and critical advisories remain blocking.`,
  );
}

const result = spawnSync("bun", args, { stdio: "inherit" });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
