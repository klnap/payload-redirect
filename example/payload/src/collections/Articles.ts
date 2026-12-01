import type { CollectionConfig } from "payload";
export const Articles: CollectionConfig = {
  slug: "articles",
  admin: { useAsTitle: "title", defaultColumns: ["title", "slug", "_status", "updatedAt"] },
  versions: { drafts: true },
  fields: [
    { name: "title", type: "text", required: true, localized: true },
    { name: "slug", type: "text", required: true, localized: true, index: true },
    { name: "body", type: "textarea", localized: true },
    {
      name: "category",
      type: "select",
      options: [
        { label: "News", value: "news" },
        { label: "Guides", value: "guides" },
      ],
    },
  ],
  custom: { redirect: { paths: { en: "/articles/[slug]", fr: "/articles/[slug]" } } },
};
