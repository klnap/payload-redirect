import type { Payload } from "payload";

type PayloadWithPool = Payload & {
  db: Payload["db"] & {
    sessions?: Record<
      string,
      { db?: { execute: (sql: string) => Promise<{ rows: Array<Record<string, unknown>> }> } }
    >;
    pool?: {
      query: (
        sql: string,
        params: unknown[],
      ) => Promise<{ rows: Array<{ waitingPid: number; holdingPid: number }> }>;
    };
  };
};

const REDIRECT_GRAPH_LOCK_KEY = "payload-redirect:rule-graph";

export async function getTransactionBackendPid(
  payload: Payload,
  transactionID: string | number,
): Promise<number> {
  const session = (payload as PayloadWithPool).db.sessions?.[String(transactionID)]?.db;
  if (!session) throw new Error(`Missing Payload transaction session ${transactionID}`);
  const result = await session.execute("select pg_backend_pid() as pid");
  const pid = Number(result.rows[0]?.pid);
  if (!Number.isInteger(pid))
    throw new Error(`Missing backend PID for transaction ${transactionID}`);
  return pid;
}

/** Waits for the expected Payload transaction to wait on the redirect graph's PostgreSQL lock. */
export async function waitForAdvisoryLockWait(
  payload: Payload,
  {
    expectedHoldingPid,
    expectedWaitingPid,
    timeoutMs = 5_000,
    pollIntervalMs = 10,
  }: {
    expectedHoldingPid: number;
    expectedWaitingPid: number;
    timeoutMs?: number;
    pollIntervalMs?: number;
  },
): Promise<void> {
  const pool = (payload as PayloadWithPool).db.pool;
  if (!pool) throw new Error("Expected the PostgreSQL adapter pool in this integration test");

  const deadline = Date.now() + timeoutMs;
  do {
    const result = await pool.query(
      `select waiting.pid as "waitingPid", holding.pid as "holdingPid"
       from pg_locks as waiting
       join pg_locks as holding
         on holding.locktype = waiting.locktype
        and holding.database = waiting.database
        and holding.classid = waiting.classid
        and holding.objid = waiting.objid
        and holding.objsubid = waiting.objsubid
       where waiting.locktype = 'advisory'
         and waiting.granted = false
         and holding.granted = true
         and waiting.database = (select oid from pg_database where datname = current_database())
         and waiting.classid = (((hashtext($1)::bigint >> 32) & 4294967295)::oid)
         and waiting.objid = ((hashtext($1)::bigint & 4294967295)::oid)
         and waiting.objsubid = 1
         and waiting.pid = $2
         and holding.pid = $3`,
      [REDIRECT_GRAPH_LOCK_KEY, expectedWaitingPid, expectedHoldingPid],
    );
    if (result.rows.length > 0) return;
    await new Promise<void>((resolve) => setTimeout(resolve, pollIntervalMs));
  } while (Date.now() < deadline);

  throw new Error(
    `Payload backend ${expectedWaitingPid} was not observed waiting on the redirect graph lock held by backend ${expectedHoldingPid} within ${timeoutMs} ms`,
  );
}
