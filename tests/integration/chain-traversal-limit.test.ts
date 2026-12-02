import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import {
  createRedirectIntPayload,
  intDatabaseConfigured,
  type RedirectIntHandle,
} from "../helpers/payload-harness";

describe.skipIf(!intDatabaseConfigured)("redirect chain traversal limit (postgres)", () => {
  let handle: RedirectIntHandle;

  beforeAll(async () => {
    handle = await createRedirectIntPayload();
  }, 120_000);

  afterAll(async () => {
    await handle.destroy();
  });

  it("bounds the proposed source walk but does not scan all upstream predecessors", async () => {
    const client = new Client({ connectionString: handle.connectionString });
    await client.connect();
    try {
      const ids = Array.from({ length: 1_000 }, () => randomUUID());
      await client.query(
        `insert into redirects (id, "from", "to", status_code, enabled, origin, created_at, updated_at)
         select id, '/node/' || (n - 1), '/node/' || n, '301', true, 'auto', now(), now()
         from unnest($1::uuid[]) with ordinality as rows(id, n)`,
        [ids],
      );
      await client.query(
        `insert into redirects (id, "from", "to", status_code, enabled, origin, created_at, updated_at)
         values ($1, '/alternate-start', '/node/0', '301', true, 'auto', now(), now())`,
        [randomUUID()],
      );
    } finally {
      await client.end();
    }

    // This tail rule has a short forward walk, so the existing 1,000-edge path from /node/0
    // grows to 1,001 edges. The alternate predecessor has 1,001 edges before the write and
    // grows to 1,002. The supported limit bounds the write's walk, not every predecessor path.
    const tail = await handle.payload.create({
      collection: "redirects",
      data: { from: "/node/1000", to: "/terminal", statusCode: 301, enabled: true },
      overrideAccess: true,
    });
    expect(tail.from).toBe("/node/1000");

    // A proposed source whose own forward walk exceeds the cap is rejected.
    await expect(
      handle.payload.create({
        collection: "redirects",
        data: { from: "/new-start", to: "/node/0", statusCode: 301, enabled: true },
        overrideAccess: true,
      }),
    ).rejects.toThrow("The following field is invalid: to");

    const existing = await handle.payload.find({
      collection: "redirects",
      where: { from: { equals: "/alternate-start" } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    });
    expect(existing.docs[0]?.to).toBe("/node/0");
  }, 120_000);
});
