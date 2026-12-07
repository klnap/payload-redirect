import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { NextRequest } from "next/server";
import type { Payload } from "payload";
import { handleRedirectRequest } from "../../example/next/src/lib/handle-redirect";
import { createManualRedirect } from "../helpers/factories/redirect";
import { versionedArticlesCollection } from "../helpers/factories/versioned-document";
import {
  createRedirectIntPayload,
  intDatabaseConfigured,
  type RedirectIntHandle,
} from "../helpers/payload-harness";

/** Follows the example Next.js handler hop by hop and returns the paths visited, stopping at a repeat. */
const followWithNext = async (payload: Payload, start: string): Promise<string[]> => {
  const visited: string[] = [];
  let url = `http://localhost${start}`;
  while (visited.length < 10) {
    const response = await handleRedirectRequest(new NextRequest(url), async (from) => {
      const { docs } = await payload.find({
        collection: "redirects",
        where: { and: [{ from: { equals: from } }, { enabled: { equals: true } }] },
        limit: 1,
        pagination: false,
        depth: 0,
        overrideAccess: true,
      });
      const rule = docs[0];
      return rule ? { to: rule.to, statusCode: rule.statusCode } : undefined;
    });
    const location = response.headers.get("location");
    if (!location) return visited;
    const next = new URL(location);
    const key = next.pathname + next.search;
    if (visited.includes(key)) return [...visited, key];
    visited.push(key);
    url = location;
  }
  return visited;
};

describe.skipIf(!intDatabaseConfigured)("browser-equivalent cycle validation", () => {
  let handle: RedirectIntHandle;

  beforeAll(async () => {
    handle = await createRedirectIntPayload({
      collections: [
        {
          ...versionedArticlesCollection(),
          // A raw, unencoded destination, as an application-defined path may return.
          custom: {
            redirect: {
              getPath: ({ doc }: { doc: Record<string, unknown> }) => `/${String(doc.slug)}`,
            },
          },
        },
      ],
    });
  }, 120_000);

  afterAll(async () => {
    await handle.destroy();
  });

  const refused = (from: string, to: string) =>
    expect(createManualRedirect(handle.payload, { from, to })).rejects.toThrow(/invalid: to/);

  it("refuses the direct loop in both write orders, and the unrefused rules do not loop", async () => {
    await handle.resetRedirects();
    await createManualRedirect(handle.payload, { from: "/caf%C3%A9", to: "/start" });
    await refused("/start", "/café");

    await handle.resetRedirects();
    await createManualRedirect(handle.payload, { from: "/start", to: "/café" });
    expect(await followWithNext(handle.payload, "/start")).toEqual(["/caf%C3%A9"]);
    await refused("/caf%C3%A9", "/start");
  });

  it("refuses spaces in paths and query values, and fragments do not hide a loop", async () => {
    await handle.resetRedirects();
    await createManualRedirect(handle.payload, { from: "/a%20b", to: "/start" });
    await createManualRedirect(handle.payload, { from: "/q?x=a%20b", to: "/start" });
    await refused("/start", "/a b");
    await refused("/start", "/q?x=a b#frag");
  });

  it("refuses a multi-hop loop", async () => {
    await handle.resetRedirects();
    await createManualRedirect(handle.payload, { from: "/caf%C3%A9", to: "/mid" });
    await createManualRedirect(handle.payload, { from: "/mid", to: "/start" });
    await refused("/start", "/café");
  });

  it("keeps distinct encoded paths distinct", async () => {
    await handle.resetRedirects();
    await createManualRedirect(handle.payload, { from: "/caf%c3%a9", to: "/start" });
    await createManualRedirect(handle.payload, { from: "/start", to: "/caf%C3%A9" });
  });

  it("refuses an automatic rule that closes a serialized loop", async () => {
    await handle.resetArticles();
    await handle.resetRedirects();
    await createManualRedirect(handle.payload, { from: "/caf%C3%A9", to: "/start" });
    const article = await handle.payload.create({
      collection: "articles",
      data: { slug: "start", title: "A", _status: "published" },
    });
    await expect(
      handle.payload.update({
        collection: "articles",
        id: article.id,
        data: { slug: "café", _status: "published" },
      }),
    ).rejects.toThrow(/invalid: to/);
  });
});
