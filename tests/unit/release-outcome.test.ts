import { describe, expect, test } from "bun:test";
import { releaseOutcome } from "../../scripts/release-outcome";

const publish = {
  prepare: "success" as const,
  mode: "publish",
  version: "skipped" as const,
  pack: "success" as const,
  publish: "success" as const,
  publishAction: "success" as const,
  published: "true",
  publicationVerify: "success" as const,
  createRelease: "success" as const,
  verify: "success" as const,
};

describe("release workflow outcome", () => {
  test("accepts normal publication and exact verification-only recovery", () => {
    expect(releaseOutcome(publish)).toBe("published");
    for (const result of ["failure", "cancelled"] as const) {
      expect(releaseOutcome({ ...publish, publishAction: result, published: "false" })).toBe(
        "published",
      );
    }
    expect(releaseOutcome({ ...publish, publish: "success", published: "false" })).toBe(
      "published",
    );
  });

  test("fails closed when any required job is skipped or unsuccessful", () => {
    for (const field of ["pack", "publicationVerify", "createRelease", "verify"] as const) {
      expect(() => releaseOutcome({ ...publish, [field]: "skipped" })).toThrow();
      expect(() => releaseOutcome({ ...publish, [field]: "failure" })).toThrow();
    }
    expect(() => releaseOutcome({ ...publish, publish: "skipped" })).toThrow();
    expect(() => releaseOutcome({ ...publish, publishAction: "skipped" })).toThrow();
    expect(() => releaseOutcome({ ...publish, published: "unknown" })).toThrow();
  });

  test("validates no-release and version modes require all unrelated jobs skipped", () => {
    const common = {
      prepare: "success" as const,
      pack: "skipped" as const,
      publish: "skipped" as const,
      publishAction: "" as const,
      published: "",
      publicationVerify: "skipped" as const,
      createRelease: "skipped" as const,
      verify: "skipped" as const,
    };
    expect(releaseOutcome({ ...common, mode: "none", version: "skipped" })).toBe("no-release");
    expect(releaseOutcome({ ...common, mode: "version", version: "success" })).toBe("versioned");
    expect(() => releaseOutcome({ ...common, mode: "none", version: "success" })).toThrow();
    expect(() => releaseOutcome({ ...common, mode: "version", version: "failure" })).toThrow();
  });
});
