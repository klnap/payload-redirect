// Type-checks the Payload configuration examples shown in README.md.
import {
  type RedirectCollectionOptions,
  type RedirectGlobalOptions,
  redirects,
} from "@klnap/payload-redirect";
import { postgresAdapter } from "@payloadcms/db-postgres";
import { lexicalEditor } from "@payloadcms/richtext-lexical";
import { buildConfig, type CollectionConfig, type GlobalConfig } from "payload";

declare module "payload" {
  interface GeneratedTypes {
    collections: {
      articles: { id: string; slug: string; category: string };
      redirects: {
        id: string;
        from: string;
        to: string;
        statusCode: "301" | "302";
        enabled: boolean;
        origin: "manual" | "auto";
      };
    };
    globals: { about: { slug: string } };
    locale: "en" | "fr" | "de";
  }
}

// Manual redirect registration and the README quick start.
export const config = buildConfig({
  secret: "readme-secret",
  editor: lexicalEditor(),
  db: postgresAdapter({ pool: { connectionString: "postgres://localhost/readme" } }),
  plugins: [redirects()],
});

// Collection-local automatic redirects.
export const Articles: CollectionConfig = {
  slug: "articles",
  versions: { drafts: true },
  fields: [
    { name: "slug", type: "text", required: true },
    { name: "category", type: "text", required: true },
  ],
  custom: {
    redirect: {
      path: "/articles/[category]/[slug]",
    } satisfies RedirectCollectionOptions<"articles">,
  },
};

// Global-local automatic redirects.
export const About: GlobalConfig = {
  slug: "about",
  versions: { drafts: true },
  fields: [{ name: "slug", type: "text" }],
  custom: {
    redirect: { path: "/[slug]" } satisfies RedirectGlobalOptions<"about">,
  },
};

// Central configuration replaces local custom.redirect options.
export const central = redirects({
  collections: { articles: { path: "/articles/[slug]" } },
  globals: { about: { path: "/[slug]" } },
});

// Native Payload localization with per-locale path templates and prefixes.
export const localized = buildConfig({
  secret: "readme-secret",
  editor: lexicalEditor(),
  db: postgresAdapter({ pool: { connectionString: "postgres://localhost/readme" } }),
  localization: { locales: ["en", "fr", "de"], defaultLocale: "en" },
  collections: [
    {
      slug: "articles",
      versions: { drafts: true },
      fields: [
        { name: "slug", type: "text", required: true, localized: true },
        { name: "category", type: "text", required: true },
      ],
      custom: {
        redirect: {
          paths: {
            en: "/articles/[slug]",
            fr: "/articles/[slug]",
            de: "/artikel/[slug]",
          },
        } satisfies RedirectCollectionOptions<"articles">,
      },
    },
  ],
  plugins: [redirects({ localePrefixes: { en: "", fr: "/fr", de: "/de" } })],
});

// Native Payload collection customization.
export const withOverrides = redirects({
  overrides: {
    slug: "url-redirects",
    fields: ({ defaultFields }) => [...defaultFields, { name: "note", type: "textarea" }],
  },
});

// Anonymous proxy lookups read only enabled rules.
export const withPublicLookupAccess = redirects({
  overrides: {
    access: {
      read: ({ req }) => (req.user ? true : { enabled: { equals: true } }),
    },
  },
});
