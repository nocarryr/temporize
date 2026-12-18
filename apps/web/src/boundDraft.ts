import type { Doc } from "../../../convex/_generated/dataModel";

type Specification = NonNullable<Doc<"moments">["specifications"]>[number];
type Endpoint = NonNullable<Extract<Specification, { kind: "bounded" }>["range"]["minimum"]>;
type EndpointDraft = { kind: "none" | "value" | "reference"; value: string; inclusive: boolean };
type BoundDraft = { minimum: EndpointDraft; maximum: EndpointDraft };

function endpointDraft(endpoint?: Endpoint): EndpointDraft {
  if (endpoint === undefined) return { kind: "none", value: "", inclusive: true };
  return {
    kind: endpoint.kind,
    value: endpoint.kind === "value" ? endpoint.value : endpoint.reference.id,
    inclusive: endpoint.inclusive,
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

export function boundEndpoints(draft: BoundDraft): { minimum?: Endpoint; maximum?: Endpoint } {
  function endpoint(item: EndpointDraft): Endpoint | undefined {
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
