import { getPayload } from "payload";
import config from "../src/payload.config";
const payload = await getPayload({ config });
try {
  for (const [locale, title, slug] of [
    ["en", "A local redirect article", "local-redirect"],
    ["fr", "Un article de redirection", "redirection-locale"],
  ] as const) {
    const found = await payload.find({
      collection: "articles",
      where: { slug: { equals: slug } },
      locale,
      limit: 1,
      overrideAccess: true,
    });
    if (!found.docs.length)
      await payload.create({
        collection: "articles",
        locale,
        overrideAccess: true,
        data: {
          title,
          slug,
          body: "Publish once, change the localized slug, and publish again to create a redirect.",
        },
      });
  }
  for (const [locale, title, slug] of [
    ["en", "About this site", "about-us"],
    ["fr", "À propos", "a-propos"],
  ] as const) {
    const existing = await payload.findGlobal({ slug: "about", locale, overrideAccess: true });
    if (!existing.slug)
      await payload.updateGlobal({
        slug: "about",
        locale,
        overrideAccess: true,
        data: { title, slug },
      });
  }
  console.info("Synthetic article and global fixtures are ready; existing content was preserved.");
} finally {
  await payload.destroy();
}
