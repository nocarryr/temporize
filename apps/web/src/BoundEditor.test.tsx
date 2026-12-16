import { describe, expect, it } from "vitest";
import { boundEndpoints, initialBoundDraft } from "./BoundEditor";

describe("bounded assertion drafts", () => {
  it("initializes exact and unresolved assertions without changing their meaning", () => {
    const provenance = { kind: "authored" as const };
    expect(boundEndpoints(initialBoundDraft({
      kind: "exact", id: "exact", value: "2024-01-01", provenance,
    }))).toEqual({
      minimum: { kind: "value", value: "2024-01-01", inclusive: true },
      maximum: { kind: "value", value: "2024-01-01", inclusive: true },
    });
    expect(() => boundEndpoints(initialBoundDraft({
      kind: "unresolved", id: "unknown", provenance,
    }))).toThrow("at least one endpoint");
  });

  it("preserves unloaded reference IDs and exclusive endpoints", () => {
    const draft = initialBoundDraft({
      kind: "bounded", id: "bound", provenance: { kind: "authored" },
      range: {
        minimum: {
          kind: "reference", reference: { kind: "moment", id: "not-loaded" }, inclusive: false,
        },
        maximum: { kind: "value", value: "2025-01-01", inclusive: true },
      },
    });
    expect(boundEndpoints(draft)).toEqual({
      minimum: {
        kind: "reference", reference: { kind: "moment", id: "not-loaded" }, inclusive: false,
      },
      maximum: { kind: "value", value: "2025-01-01", inclusive: true },
    });
    expect(boundEndpoints({ ...draft, maximum: { kind: "none", value: "", inclusive: true } }))
      .toEqual({ minimum: {
        kind: "reference", reference: { kind: "moment", id: "not-loaded" }, inclusive: false,
      } });
    expect(() => boundEndpoints({
      ...draft, minimum: { kind: "reference", value: "", inclusive: false },
    })).toThrow("Choose a date or Moment");
  });
});
