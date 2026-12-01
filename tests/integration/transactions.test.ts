import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { versionedArticlesCollection } from "../helpers/factories/versioned-document";
import {
  createRedirectIntPayload,
  intDatabaseConfigured,
  type RedirectIntHandle,
} from "../helpers/payload-harness";

describe.skipIf(!intDatabaseConfigured)("transactions", () => {
  let handle: RedirectIntHandle;

  beforeAll(async () => {
    handle = await createRedirectIntPayload({
      collections: [versionedArticlesCollection()],
      redirectOverrides: {
        hooks: {
          afterChange: [
            async ({ doc, operation }) => {
              if (operation === "create" && doc.origin === "auto") {
                throw new Error("simulated failure after redirect insert");
              }
              return doc;
            },
          ],
        },
      },
    });
  }, 120_000);

  afterAll(async () => {
    await handle.destroy();
  });

  it("rolls back the publication and redirect when a hook fails after redirect insertion", async () => {
    await handle.resetRedirects();
    const created = await handle.payload.create({
      collection: "articles",
      data: { slug: "a", _status: "published" },
    });

    await expect(
      handle.payload.update({
        collection: "articles",
        id: created.id,
        data: { slug: "b" },
        draft: true,
      }),
    ).resolves.toBeDefined();

    await expect(
      handle.payload.update({
        collection: "articles",
        id: created.id,
        data: { _status: "published" },
      }),
    ).rejects.toThrow("simulated failure after redirect insert");

    const redirects = await handle.payload.find({ collection: "redirects", overrideAccess: true });
    expect(redirects.totalDocs).toBe(0);

    const article = await handle.payload.findByID({
      collection: "articles",
      id: created.id,
      draft: false,
      overrideAccess: true,
    });
    expect(article.slug).toBe("a");
    expect(article._status).toBe("published");
  });
});
