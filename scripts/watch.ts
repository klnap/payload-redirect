import { spawn } from "node:child_process";
import { watch } from "node:fs";
import { cp, mkdir, readdir, rename, rm } from "node:fs/promises";
import { join, relative } from "node:path";
const root = process.cwd(),
  stage = join(root, ".dist-development"),
  dist = join(root, "dist");
let building = false,
  pending = false,
  stopped = false,
  timer: ReturnType<typeof setTimeout> | undefined;
async function list(dir: string): Promise<string[]> {
  return (
    await Promise.all(
      (
        await readdir(dir, { withFileTypes: true })
      ).map((x) => (x.isDirectory() ? list(join(dir, x.name)) : [join(dir, x.name)])),
    )
  ).flat();
}
async function run(bin: string, args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const p = spawn(bin, args, { cwd: root, stdio: "inherit" });
    p.once("error", reject);
    p.once("exit", (c) => (c === 0 ? resolve() : reject(new Error(`${bin} exited ${c}`))));
  });
}
async function build() {
  if (stopped) return;
  if (building) {
    pending = true;
    return;
  }
  building = true;
  pending = false;
  try {
    await rm(stage, { recursive: true, force: true });
    await run("bunx", ["tsc", "-p", "tsconfig.build.json", "--outDir", ".dist-development"]);
    await run("bunx", [
      "tsc-alias",
      "-p",
      "tsconfig.build.json",
      "--outDir",
      ".dist-development",
      "-f",
      "-fe",
      ".js",
    ]);
    await mkdir(dist, { recursive: true });
    const files = await list(stage),
      names = new Set(files.map((f) => relative(stage, f)));
    for (const f of files) {
      const rel = relative(stage, f),
        target = join(dist, rel);
      await mkdir(join(target, ".."), { recursive: true });
      await cp(f, `${target}.next`);
      await rename(`${target}.next`, target);
    }
    for (const f of await list(dist))
      if (!names.has(relative(dist, f))) await rm(f, { force: true });
    console.info("[redirect] Package distribution updated.");
  } catch (e) {
    console.error("[redirect] Build failed; keeping previous distribution.", String(e));
  } finally {
    building = false;
    if (pending) void build();
  }
}
await build();
if (process.argv.includes("--once")) process.exit(0);
const watcher = watch(join(root, "src"), { recursive: true }, (_, name) => {
  if (name?.toString().startsWith(".")) return;
  pending = true;
  clearTimeout(timer);
  timer = setTimeout(() => void build(), 150);
});
function stop() {
  stopped = true;
  clearTimeout(timer);
  watcher.close();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
console.info("[redirect] Watching package source.");
