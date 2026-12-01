import type { GlobalConfig } from "payload";
export const About: GlobalConfig = {
  slug: "about",
  versions: { drafts: true },
  fields: [
    { name: "title", type: "text", required: true, localized: true },
    { name: "slug", type: "text", required: true, localized: true },
  ],
  custom: { redirect: { paths: { en: "/[slug]", fr: "/[slug]" } } },
};
