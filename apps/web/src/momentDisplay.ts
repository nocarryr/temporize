import type { Doc } from "../../../convex/_generated/dataModel";
import type {
  CalendarDurationComponent,
  MomentDuration,
  TemporalSpecification,
} from "@temporize/core";

export function describeDurationComponents(components: readonly CalendarDurationComponent[]): string {
  return components.map(({ value, unit }) =>
    `${value} ${Math.abs(value) === 1 ? unit.slice(0, -1) : unit}`,
  ).join(", then ");
}

export function describeMomentDuration(duration: MomentDuration): string {
  if (duration.kind === "unresolved") return "Unresolved";
  if (duration.kind === "exact") return `Exact: ${describeDurationComponents(duration.expression.components)}`;
  const { minimum, maximum } = duration.bounds;
  return [
    minimum && `${minimum.inclusive ? "At least" : "More than"} ${describeDurationComponents(minimum.expression.components)}`,
    maximum && `${maximum.inclusive ? "At most" : "Less than"} ${describeDurationComponents(maximum.expression.components)}`,
  ].filter(Boolean).join("; ");
}

export function describeMomentOffset(offset: MomentDuration): string {
  return offset.kind === "exact"
    ? describeDurationComponents(offset.expression.components)
    : describeMomentDuration(offset);
}

export function entityDisplayName<T extends { name: string; entityId: string }>(
  entity: T,
  entities: readonly T[],
): string {
  return entities.some((other) => other.entityId !== entity.entityId && other.name === entity.name)
    ? `${entity.name} (${entity.entityId})`
    : entity.name;
}

export interface MomentResolution {
  readonly state: "specified" | "derived" | "unresolved" | "contradiction";
  readonly date?: string;
  readonly range?: string;
  readonly conditional?: boolean;
  readonly durationEnd?:
    | { readonly kind: "exact"; readonly date?: string; readonly range?: string }
    | { readonly kind: "bounded"; readonly range?: string }
    | { readonly kind: "unresolved" | "contradiction" };
}

export function momentResolutionStatusLabel(
  resolution?: MomentResolution,
): string | undefined {
  if (resolution === undefined) return undefined;
  if (resolution.state === "specified") return "Specified";
  if (resolution.state === "derived") {
    return resolution.conditional ? "Conditionally derived" : "Derived";
  }
  if (resolution.state === "contradiction") return "Contradiction";
  return "Unresolved";
}

export function authoredExactDate(moment: Doc<"moments">): string | undefined {
  if (moment.specifications !== undefined) {
    if (moment.specifications.length !== 1) return undefined;
    const specification = moment.specifications[0];
    return specification?.kind === "exact" ? specification.value : undefined;
  }
  return moment.date;
}

export function momentResolutionLabel(
  moment: Doc<"moments">,
  resolution?: MomentResolution,
): string {
  if (resolution?.state === "contradiction") return "Contradiction";
  if (resolution?.state === "specified" && resolution.date !== undefined) {
    return `Specified, ${resolution.date}`;
  }
  if (resolution?.state === "derived" && resolution.date !== undefined) {
    return `${resolution.conditional ? "Conditionally derived" : "Derived"}, ${resolution.date}`;
  }
  if (resolution?.range !== undefined) {
    return `${momentResolutionStatusLabel(resolution)}, ${resolution.conditional ? "Conditional " : ""}${resolution.range}`;
  }
  if (resolution !== undefined) return momentResolutionStatusLabel(resolution) ?? "Unresolved";
  return momentDateLabel(moment);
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
  specification:
    | TemporalSpecification<string, "moment">
    | NonNullable<Doc<"moments">["specifications"]>[number],
  moments: ReadonlyMap<string, Doc<"moments">>,
): string {
  const source = specification.provenance.source === undefined
    ? ""
    : ` (source: ${specification.provenance.source})`;
  if (specification.kind === "exact") return `Exact date: ${specification.value}${source}`;
  if (specification.kind === "unresolved") return `Unresolved${source}`;
  const { minimum, maximum } = specification.range;
  const value = (bound: NonNullable<typeof minimum>) => {
    if (bound.kind === "value") return bound.value;
    const name = moments.get(bound.reference.id)?.name ?? "unavailable";
    if (bound.offset === undefined) return `Moment ${name}`;
    return `Moment ${name} by ${describeMomentOffset(bound.offset)}`;
  };
  const parts = [
    ...(minimum === undefined ? [] : [`${minimum.inclusive ? "On or after" : "After"} ${value(minimum)}`]),
    ...(maximum === undefined ? [] : [`${maximum.inclusive ? "On or before" : "Before"} ${value(maximum)}`]),
  ];
  return `${parts.join("; ")}${source}`;
}
