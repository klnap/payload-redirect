import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import type { CollectionConfig } from "payload";
import { Client } from "pg";
import {
  createRedirectIntPayload,
  draftVersions,
  intDatabaseConfigured,
  type RedirectIntHandle,
} from "../helpers/payload-harness";
import {
  getTransactionBackendPid,
  waitForAdvisoryLockWait,
} from "../helpers/wait-for-advisory-lock";

const articles: CollectionConfig = {
  slug: "articles",
  versions: draftVersions,
  fields: [
    { name: "slug", type: "text", required: true },
    { name: "title", type: "text" },
  ],
  custom: { redirect: { path: "/articles/[slug]" } },
};

const quantile = (values: number[], fraction: number): number => {
  const value = [...values].sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];
  if (value === undefined) throw new Error("Cannot compute a quantile without samples");
  return value;
};
const summary = (values: number[]) => ({
  samples: values.length,
  medianMs: Number(quantile(values, 0.5).toFixed(2)),
  p95Ms: Number(quantile(values, 0.95).toFixed(2)),
  p99Ms: Number(quantile(values, 0.99).toFixed(2)),
});
const counts = (queries: string[]) => ({
  total: queries.length,
  content: queries.filter((query) => query.includes('"articles"')).length,
  versions: queries.filter((query) => query.includes('"_articles_v"')).length,
  redirects: queries.filter((query) => query.includes('"redirects"')).length,
  advisoryLocks: queries.filter((query) => query.includes("pg_advisory_xact_lock")).length,
  isolationChecks: queries.filter((query) => query.includes("transaction_isolation")).length,
});
const memoryMiB = () => {
  const memory = process.memoryUsage();
  return {
    rss: Number((memory.rss / 1024 / 1024).toFixed(1)),
    heap: Number((memory.heapUsed / 1024 / 1024).toFixed(1)),
  };
};

describe.skipIf(!intDatabaseConfigured)("redirect mutation performance profile (postgres)", () => {
  let native: RedirectIntHandle;
  let plugin: RedirectIntHandle;
  const nativeSQL: string[] = [];
  const pluginSQL: string[] = [];

  beforeAll(async () => {
    native = await createRedirectIntPayload({
      collections: [articles],
      redirectPlugin: false,
      queryLog: (query) => nativeSQL.push(query.replace(/\s+/g, " ").trim()),
    });
    plugin = await createRedirectIntPayload({
      collections: [articles],
      queryLog: (query) => pluginSQL.push(query.replace(/\s+/g, " ").trim()),
    });
  }, 120_000);

  afterAll(async () => {
    await plugin.destroy();
    await native.destroy();
  });

  it("profiles native and plugin workloads at 1k and 10k redirects", async () => {
    const nativeDoc = await native.payload.create({
      collection: "articles",
      data: { slug: "native-before", title: "Initial", _status: "published" },
      overrideAccess: true,
    });
    const pluginDoc = await plugin.payload.create({
      collection: "articles",
      data: { slug: "plugin-before", title: "Initial", _status: "published" },
      overrideAccess: true,
    });
    const pg = new Client({ connectionString: plugin.connectionString });
    await pg.connect();
    const output = [];
    try {
      let seeded = 0;
      for (const inventory of [1_000, 10_000]) {
        const add = inventory - seeded;
        await pg.query(
          `insert into redirects (id, "from", "to", status_code, enabled, origin, created_at, updated_at)
           select id, '/inventory/' || ($2::int + n), '/inventory-destination/' || ($2::int + n), '301', true, 'manual', now(), now()
           from unnest($1::uuid[]) with ordinality as rows(id, n)`,
          [Array.from({ length: add }, () => randomUUID()), seeded],
        );
        seeded = inventory;

        const planRows = await pg.query(
          `explain (analyze, buffers, format text)
           select id from redirects where "from" = $1 limit 1`,
          [`/inventory/${inventory}`],
        );
        const plan = planRows.rows.map((row) => row["QUERY PLAN"]).join("\n");
        expect(plan).toMatch(/Index Scan|Index Only Scan/i);
        expect(plan).not.toMatch(/Seq Scan/i);

        const times = {
          nativeUnchanged: [] as number[],
          pluginUnchanged: [] as number[],
          nativeTransition: [] as number[],
          pluginTransition: [] as number[],
          manualCreate: [] as number[],
          manualUpdate: [] as number[],
          indexedHit: [] as number[],
          indexedMiss: [] as number[],
          chain10: [] as number[],
          concurrentCyclePair: [] as number[],
          forcedLockWait: [] as number[],
          forcedLockTransaction: [] as number[],
        };
        const sql = {
          nativeUnchanged: [] as number[],
          pluginUnchanged: [] as number[],
          nativeTransition: [] as number[],
          pluginTransition: [] as number[],
          manualCreate: [] as number[],
          manualUpdate: [] as number[],
          indexedHit: [] as number[],
          indexedMiss: [] as number[],
          chain10: [] as number[],
          concurrentCyclePair: [] as number[],
          forcedLockWait: [] as number[],
          forcedLockTransaction: [] as number[],
        };
        const querySamples: Record<string, string[]> = {};
        const runUpdate = async (
          handle: RedirectIntHandle,
          log: string[],
          id: string | number,
          data: Record<string, unknown>,
        ) => {
          log.length = 0;
          const start = performance.now();
          await handle.payload.update({ collection: "articles", id, data, overrideAccess: true });
          const statements = log.splice(0);
          return {
            ms: performance.now() - start,
            count: statements.length,
            categories: counts(statements),
            statements,
          };
        };
        const pair = async (i: number, save: boolean) => {
          const run = async (
            handle: RedirectIntHandle,
            log: string[],
            id: string | number,
            data: Record<string, unknown>,
            key: keyof typeof times,
          ) => {
            const result = await runUpdate(handle, log, id, data);
            if (save) {
              times[key].push(result.ms);
              sql[key].push(result.count);
            }
            if (save && key === "pluginUnchanged" && (i === 2_000 || i === 2_029)) {
              querySamples[i === 2_000 ? "pluginUnchangedEarly" : "pluginUnchangedLate"] =
                result.statements;
            }
            return result;
          };
          if (i % 2 === 0) {
            await run(
              native,
              nativeSQL,
              nativeDoc.id,
              { title: `Native ${inventory} ${i}` },
              "nativeUnchanged",
            );
            const unchanged = await run(
              plugin,
              pluginSQL,
              pluginDoc.id,
              { title: `Plugin ${inventory} ${i}` },
              "pluginUnchanged",
            );
            if (save) expect(unchanged.categories.redirects).toBe(0);
            await run(
              native,
              nativeSQL,
              nativeDoc.id,
              { slug: `native-${inventory}-${i}` },
              "nativeTransition",
            );
            await run(
              plugin,
              pluginSQL,
              pluginDoc.id,
              { slug: `plugin-${inventory}-${i}` },
              "pluginTransition",
            );
          } else {
            const unchanged = await run(
              plugin,
              pluginSQL,
              pluginDoc.id,
              { title: `Plugin ${inventory} ${i}` },
              "pluginUnchanged",
            );
            if (save) expect(unchanged.categories.redirects).toBe(0);
            await run(
              native,
              nativeSQL,
              nativeDoc.id,
              { title: `Native ${inventory} ${i}` },
              "nativeUnchanged",
            );
            await run(
              plugin,
              pluginSQL,
              pluginDoc.id,
              { slug: `plugin-${inventory}-${i}` },
              "pluginTransition",
            );
            await run(
              native,
              nativeSQL,
              nativeDoc.id,
              { slug: `native-${inventory}-${i}` },
              "nativeTransition",
            );
          }
        };

        for (let i = 0; i < 5; i += 1) await pair(i + 1_000, false);
        Bun.gc(true);
        const memoryBefore = memoryMiB();
        for (let i = 0; i < 30; i += 1) await pair(i + 2_000, true);

        for (let i = 0; i < 20; i += 1) {
          const from = `/manual-bench/${inventory}/${i}`;
          pluginSQL.length = 0;
          let start = performance.now();
          const created = await plugin.payload.create({
            collection: "redirects",
            overrideAccess: true,
            data: {
              from,
              to: `/manual-target/${inventory}/${i}`,
              statusCode: "301",
              enabled: true,
            },
          });
          times.manualCreate.push(performance.now() - start);
          sql.manualCreate.push(pluginSQL.length);
          pluginSQL.length = 0;
          start = performance.now();
          await plugin.payload.update({
            collection: "redirects",
            id: created.id,
            overrideAccess: true,
            data: { statusCode: "302" },
          });
          times.manualUpdate.push(performance.now() - start);
          sql.manualUpdate.push(pluginSQL.length);
        }

        for (const [kind, from] of [
          ["indexedHit", `/inventory/${inventory}`],
          ["indexedMiss", `/inventory-missing/${inventory}`],
        ] as const) {
          for (let i = 0; i < 3; i += 1) {
            await plugin.payload.find({
              collection: "redirects",
              where: { from: { equals: from } },
              limit: 1,
              pagination: false,
              depth: 0,
              overrideAccess: true,
            });
          }
          for (let i = 0; i < 30; i += 1) {
            pluginSQL.length = 0;
            const start = performance.now();
            const result = await plugin.payload.find({
              collection: "redirects",
              where: { from: { equals: from } },
              limit: 1,
              pagination: false,
              depth: 0,
              overrideAccess: true,
            });
            times[kind].push(performance.now() - start);
            sql[kind].push(pluginSQL.length);
            if (kind === "indexedHit") expect(result.docs[0]?.from).toBe(from);
            else expect(result.docs).toHaveLength(0);
          }
        }

        for (let sample = 0; sample < 8; sample += 1) {
          const prefix = `/chain-bench/${inventory}/${sample}`;
          for (let hop = 0; hop < 10; hop += 1) {
            await plugin.payload.create({
              collection: "redirects",
              overrideAccess: true,
              data: {
                from: `${prefix}/${hop}`,
                to: `${prefix}/${hop + 1}`,
                statusCode: "301",
                enabled: true,
              },
            });
          }
          pluginSQL.length = 0;
          const start = performance.now();
          await plugin.payload.create({
            collection: "redirects",
            overrideAccess: true,
            data: { from: `${prefix}/start`, to: `${prefix}/0`, statusCode: "301", enabled: true },
          });
          times.chain10.push(performance.now() - start);
          sql.chain10.push(pluginSQL.length);
        }

        for (let sample = 0; sample < 8; sample += 1) {
          const a = `/concurrent-bench/${inventory}/${sample}/a`;
          const b = `/concurrent-bench/${inventory}/${sample}/b`;
          pluginSQL.length = 0;
          const start = performance.now();
          const outcomes = await Promise.allSettled([
            plugin.payload.create({
              collection: "redirects",
              overrideAccess: true,
              data: { from: a, to: b, statusCode: "301", enabled: true },
            }),
            plugin.payload.create({
              collection: "redirects",
              overrideAccess: true,
              data: { from: b, to: a, statusCode: "301", enabled: true },
            }),
          ]);
          times.concurrentCyclePair.push(performance.now() - start);
          sql.concurrentCyclePair.push(pluginSQL.length);
          expect(outcomes.filter((item) => item.status === "fulfilled")).toHaveLength(1);
          expect(outcomes.filter((item) => item.status === "rejected")).toHaveLength(1);
        }

        const lockDb = plugin.payload.db as unknown as {
          beginTransaction: () => Promise<string | number | null>;
          commitTransaction: (id: string | number) => Promise<void>;
          rollbackTransaction: (id: string | number) => Promise<void>;
        };
        const holder = await lockDb.beginTransaction();
        const waiter = await lockDb.beginTransaction();
        if (holder == null || waiter == null)
          throw new Error("PostgreSQL transactions unavailable");
        const holderPid = await getTransactionBackendPid(plugin.payload, holder);
        const waiterPid = await getTransactionBackendPid(plugin.payload, waiter);
        try {
          await plugin.payload.create({
            collection: "redirects",
            overrideAccess: true,
            data: {
              from: `/lock-bench/${inventory}/holder`,
              to: "/lock-terminal",
              statusCode: "301",
              enabled: true,
            },
            req: { transactionID: holder } as never,
          });
          pluginSQL.length = 0;
          const transactionStart = performance.now();
          const blockedWriter = plugin.payload.create({
            collection: "redirects",
            overrideAccess: true,
            data: {
              from: `/lock-bench/${inventory}/waiter`,
              to: "/lock-terminal-2",
              statusCode: "301",
              enabled: true,
            },
            req: { transactionID: waiter } as never,
          });
          await waitForAdvisoryLockWait(plugin.payload, {
            expectedHoldingPid: holderPid,
            expectedWaitingPid: waiterPid,
          });
          const waitObservedAt = performance.now();
          await new Promise((resolve) => setTimeout(resolve, 25));
          const releaseAt = performance.now();
          await lockDb.commitTransaction(holder);
          await blockedWriter;
          await lockDb.commitTransaction(waiter);
          const completedAt = performance.now();
          times.forcedLockTransaction.push(completedAt - transactionStart);
          sql.forcedLockTransaction.push(pluginSQL.length);
          times.forcedLockWait.push(releaseAt - waitObservedAt);
        } finally {
          await lockDb.rollbackTransaction(holder).catch(() => undefined);
          await lockDb.rollbackTransaction(waiter).catch(() => undefined);
        }

        Bun.gc(true);
        const memoryAfter = memoryMiB();
        const memorySettling = [];
        for (let batch = 0; batch < 3; batch += 1) {
          await plugin.payload.update({
            collection: "articles",
            id: pluginDoc.id,
            data: { title: `Memory settle ${inventory} ${batch}` },
            overrideAccess: true,
          });
          await plugin.payload.find({
            collection: "redirects",
            where: { from: { equals: `/inventory/${inventory}` } },
            limit: 1,
            pagination: false,
            depth: 0,
            overrideAccess: true,
          });
          Bun.gc(true);
          memorySettling.push(memoryMiB());
        }
        const explainMiss = await pg.query(
          `explain (analyze, buffers, format text) select id from redirects where "from" = $1 limit 1`,
          [`/inventory-missing/${inventory}`],
        );
        const outputRow = {
          inventory,
          warmupPairs: 5,
          measuredMutationPairs: 30,
          nativeUnchanged: { ...summary(times.nativeUnchanged), queries: sql.nativeUnchanged },
          pluginUnchanged: {
            ...summary(times.pluginUnchanged),
            queries: sql.pluginUnchanged,
            redirectQueries: 0,
          },
          nativePathTransition: {
            ...summary(times.nativeTransition),
            queries: sql.nativeTransition,
          },
          pluginPathTransition: {
            ...summary(times.pluginTransition),
            queries: sql.pluginTransition,
          },
          manualCreate: { ...summary(times.manualCreate), queries: sql.manualCreate },
          manualUpdate: { ...summary(times.manualUpdate), queries: sql.manualUpdate },
          indexedHit: { ...summary(times.indexedHit), queries: sql.indexedHit },
          indexedMiss: {
            ...summary(times.indexedMiss),
            queries: sql.indexedMiss,
            plan: explainMiss.rows.map((row) => row["QUERY PLAN"]).join("\n"),
          },
          chainValidation10: { ...summary(times.chain10), queries: sql.chain10 },
          concurrentCyclePair: {
            ...summary(times.concurrentCyclePair),
            queries: sql.concurrentCyclePair,
          },
          forcedLockWait: {
            deterministicBarrierHoldMs: 25,
            measuredObservedHold: summary(times.forcedLockWait),
          },
          forcedLockWriterTransaction: {
            ...summary(times.forcedLockTransaction),
            queries: sql.forcedLockTransaction,
          },
          transactionDurationIncludesWait: true,
          queryPlan: plan,
          memoryAfterGC: { before: memoryBefore, after: memoryAfter },
          memorySettlingAfterRepeatedBatches: memorySettling,
          querySamples,
        };
        output.push(outputRow);
        expect(sql.pluginUnchanged.every((count) => count > 0)).toBe(true);
        expect(sql.pluginTransition.every((count) => count > 12)).toBe(true);
        expect(sql.indexedHit.every((count) => count === 1)).toBe(true);
        expect(sql.indexedMiss.every((count) => count === 1)).toBe(true);
      }
    } finally {
      await pg.end();
    }

    console.log(
      JSON.stringify(
        { runtime: `Bun ${Bun.version}`, postgres: "16 (harness image)", output },
        null,
        2,
      ),
    );
  }, 180_000);
});
