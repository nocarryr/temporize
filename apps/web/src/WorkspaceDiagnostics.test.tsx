import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Doc } from "../../../convex/_generated/dataModel";
import { WorkspaceDiagnostics } from "./WorkspaceDiagnostics";
import { projectTimeline } from "./timelineProjection";

const moment = (
  id: string,
  value?: string,
  specifications?: NonNullable<Doc<"moments">["specifications"]>,
) => ({
  _id: id,
  entityId: id,
  name: id.toUpperCase(),
  ...(specifications === undefined
    ? value === undefined
      ? { specifications: [] }
      : { assertionId: `assertion-${id}`, date: value }
    : { specifications }),
}) as Doc<"moments">;

const duration = {
  _id: "duration",
  entityId: "duration",
  name: "One day",
  components: [{ unit: "days", value: 1 }],
  provenance: { kind: "authored" },
} as Doc<"durations">;

const durationEdge = (id: string, start: string, end: string) => ({
  _id: id,
  constraintId: id,
  startEntityId: start,
  endEntityId: end,
  durationEntityId: "duration",
  provenance: { kind: "authored" },
}) as Doc<"durationConstraints">;

describe("WorkspaceDiagnostics", () => {
  it("derives calendar dates from an order-constrained root", () => {
    const orders = [
      { constraintId: "lower", subjectEntityId: "root", referenceEntityId: "before", relation: "after" },
      { constraintId: "upper", subjectEntityId: "root", referenceEntityId: "after", relation: "before" },
    ].map((order) => ({
      ...order,
      provenance: { kind: "authored" },
    }) as Doc<"momentConstraints">);
    const month = {
      ...duration,
      components: [{ unit: "months", value: 1 }],
    } as Doc<"durations">;
    const result = projectTimeline(
      [moment("before", "2020-01-30"), moment("after", "2020-02-01"), moment("root"), moment("end")],
      orders,
      [month],
      [durationEdge("edge", "root", "end")],
    );

    expect(result.moments.get("root")).toMatchObject({ state: "derived", date: "2020-01-31" });
    expect(result.moments.get("end")).toMatchObject({ state: "derived", date: "2020-02-29" });
  });

  it("does not invent an anchor for an unresolved Duration relationship", () => {
    const unresolvedDuration = {
      _id: "duration",
      entityId: "duration",
      name: "One day",
      unresolved: true,
      provenance: { kind: "authored" },
    } as Doc<"durations">;
    const result = projectTimeline(
      [moment("a", "2020-01-01"), moment("b")],
      [],
      [unresolvedDuration],
      [durationEdge("ab", "a", "b")],
    );

    expect(result.status).toBe("unresolved");
    expect(result.labels.has("b")).toBe(false);
  });

  it("withholds calculated conclusions while data is incomplete", () => {
    const markup = renderToStaticMarkup(
      <WorkspaceDiagnostics
        moments={[moment("a", "2020-01-02"), moment("b", "2020-01-01")]}
        orders={[{
          _id: "order",
          constraintId: "order",
          subjectEntityId: "a",
          referenceEntityId: "b",
          relation: "before",
          provenance: { kind: "authored" },
        } as Doc<"momentConstraints">]}
        durations={[duration]}
        durationConstraints={[]}
        complete={false}
      />,
    );

    expect(markup).toContain("Diagnostics incomplete");
    expect(markup).toContain("conclusions are withheld");
    expect(markup).toContain("Loaded Moment participants: A, B");
    expect(markup).toContain("Loaded Duration participants: One day");
    expect(markup).not.toContain("contradictory");
    expect(markup).not.toContain("Dependency cycles");
  });

  it("reports Duration and Moment-reference dependency cycles, not contradictions", () => {
    const reference = {
      kind: "reference" as const,
      reference: { kind: "moment" as const, id: "b" },
      inclusive: true,
    };
    const markup = renderToStaticMarkup(
      <WorkspaceDiagnostics
        moments={[
          moment("a", undefined, [{
            id: "a-bound",
            kind: "bounded",
            provenance: { kind: "authored" },
            range: { minimum: reference },
          }]),
          moment("b"),
        ]}
        orders={[]}
        durations={[duration]}
        durationConstraints={[durationEdge("ab", "a", "b")]}
        complete
      />,
    );

    expect(markup).toContain("Structural dependency cycle detected");
    expect(markup).toContain("not necessarily temporal contradictions");
    expect(markup).toContain("Moment A, Moment B");
    expect(markup).toContain("Moment A + Duration One day");
    expect(markup).toContain("Authored minimum bound");
    expect(markup).toContain("Moment order relationships are excluded");
    expect(markup).not.toContain("a-bound");
  });

  it("describes missing references without exposing their identifiers", () => {
    const markup = renderToStaticMarkup(
      <WorkspaceDiagnostics
        moments={[moment("a")]}
        orders={[]}
        durations={[]}
        durationConstraints={[durationEdge("edge-domain", "a", "missing-moment")]}
        complete
      />,
    );

    expect(markup).toContain("Missing Moment reference");
    expect(markup).toContain("Missing Duration reference");
    expect(markup).not.toContain("missing-moment");
    expect(markup).not.toContain("edge-domain");
    expect(markup).not.toContain(">duration<");
  });

  it("reports complete-model contradictions while retaining authored participants", () => {
    const markup = renderToStaticMarkup(
      <WorkspaceDiagnostics
        moments={[moment("a", "2020-01-02"), moment("b", "2020-01-01")]}
        orders={[{
          _id: "order",
          constraintId: "order",
          subjectEntityId: "a",
          referenceEntityId: "b",
          relation: "before",
          provenance: { kind: "authored" },
        } as Doc<"momentConstraints">]}
        durations={[]}
        durationConstraints={[]}
        complete
      />,
    );

    expect(markup).toContain("complete combined temporal model is contradictory");
    expect(markup).toContain("Derived results are conditional");
    expect(markup).toContain("Moment A</strong>: Authored exact date 2020-01-02");
    expect(markup).toContain("Order: Moment A is before Moment B");
    expect(markup).not.toContain("Structural dependency cycle detected");
  });

  it("does not claim unresolved Moment results when projection fails", () => {
    const invalidDuration = {
      ...duration,
      unresolved: true,
    } as Doc<"durations">;
    const markup = renderToStaticMarkup(
      <WorkspaceDiagnostics
        moments={[moment("a", "2020-01-01")]}
        orders={[]}
        durations={[invalidDuration]}
        durationConstraints={[]}
        complete
      />,
    );

    expect(markup).toContain("The complete data could not be evaluated");
    expect(markup).toContain("Moment A</strong>: Not evaluated");
    expect(markup).not.toContain("Moment A</strong>: Unresolved");
  });
});
