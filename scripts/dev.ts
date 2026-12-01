import { randomBytes } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { chmod, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { resolve } from "node:path";
const root = process.cwd(),
  example = resolve(root, "example"),
  payload = resolve(example, "payload"),
  next = resolve(example, "next"),
  children: ChildProcess[] = [];
const pgPort = process.env.REDIRECT_POSTGRES_PORT ?? "55435",
  payloadPort = process.env.REDIRECT_PAYLOAD_PORT ?? "3900",
  nextPort = process.env.REDIRECT_NEXT_PORT ?? "4000";
let stopping = false;
function run(bin: string, args: string[], cwd = root, env = process.env) {
  return new Promise<void>((ok, bad) => {
    const p = spawn(bin, args, { cwd, env, stdio: "inherit" });
    p.once("error", bad);
    p.once("exit", (c) => (c === 0 ? ok() : bad(new Error(`${bin} exited ${c}`))));
  });
}
async function free(port: string) {
  const n = Number(port);
  await new Promise<void>((ok, bad) => {
    const s = createServer();
    s.once("error", () =>
      bad(
        new Error(
          `Port ${port} is occupied. Stop its owner or choose a fixed port with REDIRECT_*_PORT.`,
        ),
      ),
    );
    s.listen(n, "127.0.0.1", () => s.close(() => ok()));
  });
}
async function envFile(dir: string, exampleName: string) {
  const file = resolve(dir, ".env.local");
  try {
    return await readFile(file, "utf8");
  } catch {
    const text = await readFile(resolve(dir, exampleName), "utf8");
    await writeFile(file, text, { mode: 0o600 });
    return text;
  }
}
function launch(dir: string, port: string, config = false) {
  const p = spawn("bun", ["run", "dev"], {
    cwd: dir,
    detached: process.platform !== "win32",
    env: {
      ...process.env,
      ...(config ? { PAYLOAD_CONFIG_PATH: "src/payload.config.ts" } : {}),
      ...(config ? { REDIRECT_PAYLOAD_PORT: port } : { REDIRECT_NEXT_PORT: port }),
    },
    stdio: "inherit",
  });
  children.push(p);
  p.once("exit", (c) => {
    if (!stopping && c !== 0) stop();
  });
}
function stop() {
  if (stopping) return;
  stopping = true;
  for (const p of children)
    try {
      if (p.pid) process.kill(-p.pid, "SIGTERM");
    } catch {}
  setTimeout(() => {
    for (const p of children)
      try {
        if (p.pid) process.kill(-p.pid, "SIGKILL");
      } catch {}
  }, 5000).unref();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
try {
  await Promise.all([free(pgPort), free(payloadPort), free(nextPort)]);
  const env = await envFile(payload, ".env.example");
  await envFile(next, ".env.example");
  const configuredSecret = env.match(/^PAYLOAD_SECRET=(.*)$/m)?.[1];
  const secret =
    configuredSecret && configuredSecret !== "generate-locally"
      ? configuredSecret
      : randomBytes(32).toString("base64url");
  const secretLine = `PAYLOAD_SECRET=${secret}`;
  const envWithSecret = /^PAYLOAD_SECRET=.*$/m.test(env)
    ? env.replace(/^PAYLOAD_SECRET=.*$/m, secretLine)
    : `${env.trimEnd()}\n${secretLine}\n`;
  const current = envWithSecret
    .replace(/55435/g, pgPort)
    .replace(/4000/g, nextPort)
    .replace(/3900/g, payloadPort);
  await writeFile(resolve(payload, ".env.local"), current, { mode: 0o600 });
  await chmod(resolve(payload, ".env.local"), 0o600);
  let nextEnv = await readFile(resolve(next, ".env.local"), "utf8");
  nextEnv = nextEnv.replace(/127\.0\.0\.1:\d+/, `127.0.0.1:${payloadPort}`);
  await writeFile(resolve(next, ".env.local"), nextEnv, { mode: 0o600 });
  await chmod(resolve(next, ".env.local"), 0o600);
  await run("bun", ["install", "--frozen-lockfile"], payload);
  await run("bun", ["install", "--frozen-lockfile"], next);
  await run("docker", ["compose", "-f", "compose.yaml", "up", "-d", "--wait"], example);
  await run("bun", ["scripts/watch.ts", "--once"]);
  await run("bun", ["run", "importmap"], payload, {
    ...process.env,
    PAYLOAD_CONFIG_PATH: "src/payload.config.ts",
  });
  await run("bun", ["run", "types"], payload, {
    ...process.env,
    PAYLOAD_CONFIG_PATH: "src/payload.config.ts",
  });
  const watcher = spawn("bun", ["run", "dev:package"], {
    cwd: root,
    stdio: "inherit",
    detached: true,
  });
  children.push(watcher);
  launch(payload, payloadPort, true);
  launch(next, nextPort);
  console.info(`[redirect] Payload Admin: http://localhost:${payloadPort}/admin`);
  console.info(`[redirect] Next consumer: http://localhost:${nextPort}`);
  await new Promise<void>((ok) => children[0]?.once("exit", () => ok()));
  stop();
} catch (e) {
  console.error(`[redirect] ${e instanceof Error ? e.message : String(e)}`);
  stop();
  process.exitCode = 1;
}
