import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { buildScopedAuditArgs, npmTarException } from "./scoped-security-audit-policy.mjs";

const manifest = JSON.parse(readFileSync("package.json", "utf8"));
const lock = readFileSync("bun.lock", "utf8");
const { args, exceptionApplied } = buildScopedAuditArgs({
  now: Date.now(),
  manifest,
  lock,
});
if (exceptionApplied) {
  console.warn(
    `Applying the temporary npm ${npmTarException.npm}/tar ${npmTarException.tar} exception through ${npmTarException.expiresAt}; all other high and critical advisories remain blocking.`,
  );
} else {
  console.log(
    "The temporary npm/tar exception is expired or no longer applies; running the full audit.",
  );
}

const result = spawnSync("bun", args, { stdio: "inherit" });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
