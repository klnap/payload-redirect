import { describe, expect, test } from "bun:test";
import {
  assertReleaseMetadata,
  ensureGitHubRelease,
  resolveTagCommit,
  verifyGitHubRelease,
} from "../../scripts/github-release.mjs";

const sourceSha = "a".repeat(40);
const tag = "v0.4.13";
const matchingRef = { ref: `refs/tags/${tag}`, object: { type: "commit", sha: sourceSha } };
const matchingRelease = { tag_name: tag, draft: false, prerelease: false, immutable: true };

function apiFetch({
  ref = matchingRef,
  release = matchingRelease,
  failCreate,
}: {
  ref?: typeof matchingRef | null;
  release?: typeof matchingRelease | null;
  failCreate?: "tag" | "release";
} = {}) {
  const calls: Array<{ url: string; method: string }> = [];
  const fetchImpl = async (input: URL, init: RequestInit = {}) => {
    const url = input.toString();
    const method = init.method ?? "GET";
    calls.push({ url, method });
    if (method === "POST" && url.endsWith("/git/refs")) {
      if (failCreate === "tag") return Response.json({ message: "tag conflict" }, { status: 422 });
      return Response.json({ ref: matchingRef.ref, object: matchingRef.object }, { status: 201 });
    }
    if (method === "POST" && url.endsWith("/releases")) {
      if (failCreate === "release")
        return Response.json({ message: "create failed" }, { status: 500 });
      return Response.json(matchingRelease, { status: 201 });
    }
    if (url.includes("/git/ref/tags/")) {
      return ref ? Response.json(ref) : Response.json({}, { status: 404 });
    }
    if (url.includes("/releases/tags/")) {
      return release === null ? Response.json({}, { status: 404 }) : Response.json(release);
    }
    return Response.json({}, { status: 404 });
  };
  return { calls, fetchImpl };
}

describe("GitHub release metadata recovery", () => {
  test("accepts a matching lightweight or annotated tag and immutable release", () => {
    expect(
      assertReleaseMetadata({
        ref: matchingRef,
        annotatedTags: [],
        release: matchingRelease,
        tag,
        sourceSha,
      }),
    ).toBe(true);
    expect(
      resolveTagCommit({ ref: `refs/tags/${tag}`, object: { type: "tag", sha: "1" } }, [
        { sha: "1", object: matchingRef.object },
      ]),
    ).toBe(sourceSha);
  });

  test("rejects conflicting tag, release, draft, prerelease, or mutable metadata", () => {
    expect(() =>
      assertReleaseMetadata({
        ref: { ...matchingRef, object: { type: "commit", sha: "c".repeat(40) } },
        annotatedTags: [],
        release: matchingRelease,
        tag,
        sourceSha,
      }),
    ).toThrow("does not point");
    for (const release of [
      { ...matchingRelease, tag_name: "v0.4.12" },
      { ...matchingRelease, draft: true },
      { ...matchingRelease, prerelease: true },
      { ...matchingRelease, immutable: false },
    ]) {
      expect(() =>
        assertReleaseMetadata({ ref: matchingRef, annotatedTags: [], release, tag, sourceSha }),
      ).toThrow();
    }
  });

  test("creates missing tag and release after checking the exact resulting state", async () => {
    const state = {
      calls: [] as Array<{ url: string; method: string }>,
      fetchImpl: async (input: URL, init: RequestInit = {}) => {
        const method = init.method ?? "GET";
        const url = input.toString();
        state.calls.push({ url, method });
        if (method === "POST" && url.endsWith("/git/refs"))
          return Response.json(matchingRef, { status: 201 });
        if (method === "POST" && url.endsWith("/releases"))
          return Response.json(matchingRelease, { status: 201 });
        if (url.includes("/git/ref/tags/"))
          return state.calls.some(
            (call) => call.method === "POST" && call.url.endsWith("/git/refs"),
          )
            ? Response.json(matchingRef)
            : Response.json({}, { status: 404 });
        if (url.includes("/releases/tags/"))
          return state.calls.some(
            (call) => call.method === "POST" && call.url.endsWith("/releases"),
          )
            ? Response.json(matchingRelease)
            : Response.json({}, { status: 404 });
        return Response.json({}, { status: 404 });
      },
    };
    await expect(
      ensureGitHubRelease({
        repository: "klnap/payload-redirect",
        tag,
        sourceSha,
        token: "test",
        fetchImpl: state.fetchImpl,
      }),
    ).resolves.toEqual(matchingRelease);
    expect(state.calls.filter(({ method }) => method === "POST")).toHaveLength(2);
  });

  test("does not rewrite an existing conflict and verifies without write calls", async () => {
    const conflict = apiFetch({
      ref: { ...matchingRef, object: { type: "commit", sha: "d".repeat(40) } },
    });
    await expect(
      ensureGitHubRelease({
        repository: "klnap/payload-redirect",
        tag,
        sourceSha,
        token: "test",
        fetchImpl: conflict.fetchImpl,
      }),
    ).rejects.toThrow("refusing to change it");
    expect(conflict.calls.some(({ method }) => method === "POST")).toBe(false);

    const matching = apiFetch();
    await expect(
      verifyGitHubRelease({
        repository: "klnap/payload-redirect",
        tag,
        sourceSha,
        token: "test",
        fetchImpl: matching.fetchImpl,
      }),
    ).resolves.toEqual(matchingRelease);
    expect(matching.calls.some(({ method }) => method === "POST")).toBe(false);
  });

  test("fails closed when release metadata creation fails without a matching result", async () => {
    const noRelease = apiFetch({ release: null, failCreate: "release" });
    await expect(
      ensureGitHubRelease({
        repository: "klnap/payload-redirect",
        tag,
        sourceSha,
        token: "test",
        fetchImpl: noRelease.fetchImpl,
      }),
    ).rejects.toThrow("could not create Release");
  });
});
