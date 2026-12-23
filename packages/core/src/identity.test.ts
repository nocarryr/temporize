import { describe, expect, expectTypeOf, it } from "vitest";
import { createEntityId, parseEntityId } from "./identity.js";
import type { EntityId, EntityKey, EntityReference } from "./identity.js";

describe("entity IDs", () => {
  it("preserves non-empty imported IDs without imposing a storage format", () => {
    expect(parseEntityId("legacy/project:moment-1")).toBe(
      "legacy/project:moment-1",
    );
  });

  it("rejects empty or whitespace-only IDs", () => {
    expect(() => parseEntityId("")).toThrow("Entity IDs must not be empty.");
    expect(() => parseEntityId(" \t ")).toThrow(
      "Entity IDs must not be empty.",
    );
  });

  it("generates distinct UUID-backed IDs", () => {
    const first = createEntityId();
    const second = createEntityId();

    expect(first).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(second).not.toBe(first);
  });

  it("keeps kind-qualified keys and references compatible without changing IDs", () => {
    expectTypeOf<EntityKey<"moment">>().toEqualTypeOf<{
      readonly id: EntityId;
      readonly kind: "moment";
    }>();
    expectTypeOf<EntityReference<"moment">>().toEqualTypeOf<EntityKey<"moment">>();
    expectTypeOf<EntityKey<"moment">>().not.toMatchTypeOf<EntityKey<"duration">>();
    expectTypeOf<EntityId>().not.toMatchTypeOf<EntityKey>();
  });
});
