import { redirects } from "@klnap/payload-redirect";
import { postgresAdapter } from "@payloadcms/db-postgres";
import { lexicalEditor } from "@payloadcms/richtext-lexical";
import { buildConfig } from "payload";
import { resolve } from "node:path";
import { Articles } from "./collections/Articles";
import { About } from "./globals/About";
import { localEmailOutbox } from "./email";

export default buildConfig({
  secret: process.env.PAYLOAD_SECRET ?? "",
  db: postgresAdapter({ pool: { connectionString: process.env.DATABASE_URL } }),
  editor: lexicalEditor(),
  email: localEmailOutbox(),
  admin: { importMap: { baseDir: resolve(process.cwd(), "src/app/(payload)/admin") } },
  localization: { locales: ["en", "fr"], defaultLocale: "en", fallback: true },
  collections: [Articles],
  globals: [About],
  plugins: [
    redirects({
      localePrefixes: { en: "", fr: "/fr" },
      overrides: {
        access: { read: ({ req }) => (req.user ? true : { enabled: { equals: true } }) },
      },
    }),
  ],
  typescript: { outputFile: resolve(process.cwd(), "src/payload-types.ts") },
});
