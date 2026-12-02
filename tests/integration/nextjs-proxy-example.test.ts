import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { NextRequest, type NextResponse } from "next/server";
import { getPayload, type Payload, type SanitizedConfig } from "payload";
import { handleRedirectRequest } from "../../example/next/src/lib/handle-redirect";
import { createManualRedirect } from "../helpers/factories/redirect";
import {
  createRedirectIntPayload,
  intDatabaseConfigured,
  type RedirectIntHandle,
} from "../helpers/payload-harness";
import { closeTestPostgresPool } from "../helpers/test-postgres";

const makeProxy = (payloadConfig: SanitizedConfig) =>
  async function proxy(request: NextRequest) {
    return handleRedirectRequest(request, async (from) => {
      const payload = await getPayload({ config: payloadConfig });
      const { docs } = await payload.find({
        collection: "redirects",
        where: {
          and: [{ from: { equals: from } }, { enabled: { equals: true } }],
        },
        limit: 1,
        pagination: false,
        depth: 0,
        overrideAccess: true,
      });
      const rule = docs[0];
      return rule ? { to: rule.to, statusCode: rule.statusCode } : undefined;
    });
  };

describe.skipIf(!intDatabaseConfigured)("Next.js executable reference handler", () => {
  let handle: RedirectIntHandle;
  let proxy: (request: NextRequest) => Promise<NextResponse>;
  let defaultInstance: Payload | undefined;

  beforeAll(async () => {
    handle = await createRedirectIntPayload();
    await createManualRedirect(handle.payload, { from: "/old", to: "/new" });
    await createManualRedirect(handle.payload, {
      from: "/campaign?ref=sms",
      to: "/landing",
      statusCode: 302,
    });
    await createManualRedirect(handle.payload, { from: "/gone", to: "/home", enabled: false });
    proxy = makeProxy(handle.payload.config);
  }, 120_000);

  afterAll(async () => {
    // The example's keyless getPayload() caches a second instance on the same database. Close its pool before
    // the fixture drops the database, so no idle connection survives into the DROP.
    if (handle) {
      defaultInstance = await getPayload({ config: handle.payload.config });
      if (defaultInstance !== handle.payload) {
        const pool = (
          defaultInstance.db as unknown as { pool?: Parameters<typeof closeTestPostgresPool>[0] }
        ).pool;
        await defaultInstance.db.destroy?.();
        if (pool) await closeTestPostgresPool(pool);
      }
      await handle.destroy();
    }
  });

  const request = (path: string) => new NextRequest(`http://localhost${path}`);
  const isPassThrough = (response: Response) => response.headers.get("x-middleware-next") === "1";

  it("redirects an exact path with its stored status code and an absolute Location", async () => {
    const response = await proxy(request("/old"));
    expect(isPassThrough(response)).toBe(false);
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe("http://localhost/new");
  });

  it("normalizes repeated and trailing slashes before matching", async () => {
    const response = await proxy(request("/old//"));
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe("http://localhost/new");
  });

  it("matches the query string exactly and honors a 302 rule", async () => {
    const withQuery = await proxy(request("/campaign?ref=sms"));
    expect(withQuery.status).toBe(302);
    expect(withQuery.headers.get("location")).toBe("http://localhost/landing");

    const otherQuery = await proxy(request("/campaign?ref=email"));
    expect(isPassThrough(otherQuery)).toBe(true);

    const bare = await proxy(request("/campaign"));
    expect(isPassThrough(bare)).toBe(true);
  });

  it("passes through disabled rules and unknown paths", async () => {
    expect(isPassThrough(await proxy(request("/gone")))).toBe(true);
    expect(isPassThrough(await proxy(request("/unknown")))).toBe(true);
  });
});
