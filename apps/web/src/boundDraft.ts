import type { Doc } from "../../../convex/_generated/dataModel";
import type {
  BoundEndpoint,
  CalendarDurationBounds,
  CalendarDurationComponent,
  MomentDurationOffset,
  TemporalSpecification,
} from "@temporize/core";
import type { BoundsDraft, DurationDraft } from "./durationFields";

type StoredSpecification = NonNullable<Doc<"moments">["specifications"]>[number];
type Specification = TemporalSpecification<string, "moment"> | StoredSpecification;
type StoredEndpoint = NonNullable<
  Extract<StoredSpecification, { kind: "bounded" }>["range"]["minimum"]
>;
type Endpoint = BoundEndpoint<string, "moment"> | StoredEndpoint;
type EndpointDraft = { kind: "none" | "value" | "reference"; value: string; inclusive: boolean; offset?: DurationDraft };
export type BoundDraft = { minimum: EndpointDraft; maximum: EndpointDraft };

function durationDraft(offset?: MomentDurationOffset): DurationDraft {
  const cloneBounds = (bounds: CalendarDurationBounds | undefined): BoundsDraft => {
    if (bounds === undefined) return {};
    const clone = (bound: CalendarDurationBounds["minimum"]) => bound === undefined
      ? undefined
      : { ...bound, expression: { components: bound.expression.components.map((component) => ({ ...component })) } };
    const minimum = clone(bounds.minimum);
    const maximum = clone(bounds.maximum);
    return { ...(minimum === undefined ? {} : { minimum }), ...(maximum === undefined ? {} : { maximum }) };
  };
  return {
    kind: offset?.kind ?? "none",
    components: offset?.kind === "exact"
      ? offset.expression.components.map((component): CalendarDurationComponent => ({ ...component }))
      : [{ unit: "days", value: 1 }],
    bounds: cloneBounds(offset?.kind === "bounded" ? offset.bounds : undefined),
  };
}

function endpointDraft(endpoint?: Endpoint): EndpointDraft {
  if (endpoint === undefined) return { kind: "none", value: "", inclusive: true, offset: durationDraft() };
  return {
    kind: endpoint.kind,
    value: endpoint.kind === "value" ? endpoint.value : endpoint.reference.id,
    inclusive: endpoint.inclusive,
    offset: endpoint.kind === "reference" ? durationDraft(endpoint.offset) : durationDraft(),
  };
}

export function initialBoundDraft(specification: Specification): BoundDraft {
  if (specification.kind === "bounded") {
    return {
      minimum: endpointDraft(specification.range.minimum),
      maximum: endpointDraft(specification.range.maximum),
    };
  }
  const exact = specification.kind === "exact"
    ? { kind: "value" as const, value: specification.value, inclusive: true }
    : undefined;
  return { minimum: endpointDraft(exact), maximum: endpointDraft(exact) };
}

export function boundEndpoints(draft: BoundDraft): { minimum?: StoredEndpoint; maximum?: StoredEndpoint } {
  function endpoint(item: EndpointDraft): StoredEndpoint | undefined {
    if (item.kind === "none") return undefined;
    if (!item.value) throw new Error("Choose a date or Moment for each endpoint.");
    return item.kind === "value"
      ? { kind: "value", value: item.value, inclusive: item.inclusive }
      : { kind: "reference", reference: { kind: "moment", id: item.value }, inclusive: item.inclusive };
  }
  const minimum = endpoint(draft.minimum);
  const maximum = endpoint(draft.maximum);
  if (minimum === undefined && maximum === undefined) {
    throw new Error("Choose at least one endpoint.");
  }
  return { ...(minimum === undefined ? {} : { minimum }), ...(maximum === undefined ? {} : { maximum }) };
}
