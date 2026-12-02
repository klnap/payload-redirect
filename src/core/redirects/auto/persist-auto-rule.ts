import type { PayloadRequest } from "payload";
import { isIdenticalAutoRule } from "#redirect/core/redirects/auto/match-existing-rule";
import {
  lockRedirectRuleGraph,
  runWithRedirectGraphLock,
} from "#redirect/core/redirects/collection/graph-lock";
import { REDIRECT_CONTEXT_KEYS } from "#redirect/core/redirects/context-keys";
import { findRedirectByFrom, type RedirectLookupDoc } from "#redirect/core/redirects/queries";

type AutoRedirectRule = {
  from: string;
  to: string;
};

type EnsureAutoRedirectArgs = {
  req: PayloadRequest;
  collectionSlug: string;
  rule: AutoRedirectRule;
  context?: Record<string, unknown>;
};

/**
 * Idempotent create for auto 301 rules. Plugin-owned integrity operations use trusted Local API access.
 */
export const ensureAutoRedirect = async ({
  req,
  collectionSlug,
  rule,
  context,
}: EnsureAutoRedirectArgs): Promise<"created" | "skipped" | "updated"> => {
  const internalContext = {
    ...context,
    [REDIRECT_CONTEXT_KEYS.autoWrite]: true,
    [REDIRECT_CONTEXT_KEYS.skipAuto]: true,
  };

  const data = {
    from: rule.from,
    to: rule.to,
    statusCode: "301",
    enabled: true,
    origin: "auto" as const,
  };
  const payload = req.payload as unknown as {
    create: (args: Record<string, unknown>) => Promise<unknown>;
    update: (args: Record<string, unknown>) => Promise<unknown>;
  };

  // Lock before the lookup: the ownership decision must read rows committed before this write.
  await lockRedirectRuleGraph(req);
  const existing = await findRedirectByFrom(req.payload, {
    collectionSlug,
    from: rule.from,
    req,
    overrideAccess: true,
    context: internalContext,
  });

  const doc = existing.docs[0] as RedirectLookupDoc | undefined;
  if (doc) {
    if (isIdenticalAutoRule(doc, rule)) {
      return "skipped";
    }
    if (doc.origin === "auto") {
      await runWithRedirectGraphLock(req, () =>
        payload.update({
          collection: collectionSlug,
          id: doc.id,
          data: {
            to: rule.to,
            statusCode: "301",
            enabled: true,
          },
          context: internalContext,
          overrideAccess: true,
          req,
        }),
      );
      return "updated";
    }
    return "skipped";
  }

  await runWithRedirectGraphLock(req, () =>
    payload.create({
      collection: collectionSlug,
      data,
      context: internalContext,
      overrideAccess: true,
      req,
    }),
  );

  return "created";
};
