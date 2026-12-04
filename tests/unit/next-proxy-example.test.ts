import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { NextRequest } from "next/server";
import { proxy } from "../../example/next/src/proxy";

const originalFetch = globalThis.fetch;
const originalPayloadURL = process.env.REDIRECT_PAYLOAD_URL;
const queriedSources: string[] = [];

describe("Next.js proxy example", () => {
  beforeEach(() => {
    queriedSources.length = 0;
    process.env.REDIRECT_PAYLOAD_URL = "https://payload.example";
    globalThis.fetch = (async (input) => {
      const requestURL = input instanceof Request ? input.url : String(input);
      const from = new URL(requestURL).searchParams.get("where[from][equals]") ?? "";
      queriedSources.push(from);

      if (from === "/broken") return new Response(null, { status: 503 });
      const docs =
        from === "/campaign?ref=sms"
          ? [{ to: "/landing", statusCode: "302", enabled: true }]
          : from === "/old"
            ? [{ to: "/new", statusCode: "301", enabled: true }]
            : [];

      return Response.json({ docs });
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalPayloadURL === undefined) {
      delete process.env.REDIRECT_PAYLOAD_URL;
    } else {
      process.env.REDIRECT_PAYLOAD_URL = originalPayloadURL;
    }
  });

  it("preserves exact query matching for campaign redirects", async () => {
    const matching = await proxy(new NextRequest("https://site.example/campaign?ref=sms"));
    expect(matching.status).toBe(302);
    expect(matching.headers.get("location")).toBe("https://site.example/landing");

    const nonmatching = await proxy(new NextRequest("https://site.example/campaign?ref=email"));
    expect(nonmatching.headers.get("x-middleware-next")).toBe("1");
    expect(queriedSources).toEqual(["/campaign?ref=sms", "/campaign?ref=email"]);
  });

  it("normalizes repeated and trailing slashes before lookup", async () => {
    const response = await proxy(new NextRequest("https://site.example/old//"));
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe("https://site.example/new");
    expect(queriedSources).toEqual(["/old"]);
  });

  it("serves the page when the redirect lookup fails", async () => {
    const response = await proxy(new NextRequest("https://site.example/broken"));
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(queriedSources).toEqual(["/broken"]);
  });

  it("only looks up GET and HEAD requests", async () => {
    const get = await proxy(new NextRequest("https://site.example/old", { method: "GET" }));
    const head = await proxy(new NextRequest("https://site.example/old", { method: "HEAD" }));
    const post = await proxy(new NextRequest("https://site.example/old", { method: "POST" }));

    expect(get.status).toBe(301);
    expect(head.status).toBe(301);
    expect(post.headers.get("x-middleware-next")).toBe("1");
    expect(queriedSources).toEqual(["/old", "/old"]);
  });
});
