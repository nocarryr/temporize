import type { Doc } from "../../../convex/_generated/dataModel";

export function authoredExactDate(moment: Doc<"moments">): string | undefined {
  if (moment.specifications !== undefined) {
    if (moment.specifications.length !== 1) return undefined;
    const specification = moment.specifications[0];
    return specification?.kind === "exact" ? specification.value : undefined;
  }
  return moment.date;
}

export function momentDateLabel(moment: Doc<"moments">): string {
  const date = authoredExactDate(moment);
  if (date !== undefined) return date;
  if (moment.specifications?.some((specification) => specification.kind === "bounded")) {
    return "bounded";
  }
  if ((moment.specifications?.length ?? 0) > 1) return "multiple assertions";
  return "unresolved";
}

export function describeMomentSpecification(
  specification: NonNullable<Doc<"moments">["specifications"]>[number],
  moments: ReadonlyMap<string, Doc<"moments">>,
): string {
  const source = specification.provenance.source === undefined
    ? ""
    : ` (source: ${specification.provenance.source})`;
  if (specification.kind === "exact") return `Exact date: ${specification.value}${source}`;
  if (specification.kind === "unresolved") return `Unresolved${source}`;
  const { minimum, maximum } = specification.range;
  const value = (bound: NonNullable<typeof minimum>) => bound.kind === "value"
    ? bound.value
    : `Moment ${moments.get(bound.reference.id)?.name ?? "unavailable"}`;
  const parts = [
    ...(minimum === undefined ? [] : [`${minimum.inclusive ? "On or after" : "After"} ${value(minimum)}`]),
    ...(maximum === undefined ? [] : [`${maximum.inclusive ? "On or before" : "Before"} ${value(maximum)}`]),
  ];
  return `${parts.join("; ")}${source}`;
}
