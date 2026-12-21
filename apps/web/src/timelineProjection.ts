import {
  parseEntityId,
  type BoundEndpoint,
  type BoundedCalendarDuration,
  type CalendarDurationConstraint,
  type DefinedCalendarDuration,
  type EntityId,
  type MomentConstraint,
  type MomentEntity,
  type TemporalSpecification,
  type UnresolvedCalendarDuration,
} from "@temporize/core";
import {
  analyzeCalendarMomentModel,
  parseIsoPlainDate,
  type LiteralRange,
} from "@temporize/engine";
import type { Doc } from "../../../convex/_generated/dataModel";
import { authoredMomentSpecifications } from "../../../convex/momentSpecifications";
import { authoredExactDate } from "./momentDisplay";
import type { MomentResolution } from "./momentDisplay";

type DateValue = ReturnType<typeof parseIsoPlainDate>;

function calendarSpecification(
  specification: TemporalSpecification<string, "moment">,
): TemporalSpecification<DateValue, "moment"> {
  if (specification.kind === "exact") {
    return { ...specification, value: parseIsoPlainDate(specification.value) };
  }
  if (specification.kind === "unresolved") return specification;
  const convert = (endpoint: BoundEndpoint<string, "moment">): BoundEndpoint<DateValue, "moment"> =>
    endpoint.kind === "reference"
      ? endpoint
      : { ...endpoint, value: parseIsoPlainDate(endpoint.value) };
  const { minimum, maximum } = specification.range;
  if (minimum === undefined) {
    if (maximum === undefined) throw new Error("Moment bound must have at least one endpoint.");
    return { ...specification, range: { maximum: convert(maximum) } };
  }
  return {
    ...specification,
    range: { minimum: convert(minimum), ...(maximum === undefined ? {} : { maximum: convert(maximum) }) },
  };
}

function rangeLabel(range: LiteralRange<DateValue>): string | undefined {
  const { lower, upper } = range;
  if (lower === undefined && upper === undefined) return undefined;
  if (lower && upper && lower.inclusive && upper.inclusive &&
      lower.value.toString() === upper.value.toString()) {
    return `Calculated date: ${lower.value.toString()}`;
  }
  return `Calculated feasible range: ${[
    ...(lower ? [`${lower.inclusive ? "on or after" : "after"} ${lower.value.toString()}`] : []),
    ...(upper ? [`${upper.inclusive ? "on or before" : "before"} ${upper.value.toString()}`] : []),
  ].join("; ")}`;
}

export function projectTimeline(
  moments: readonly Doc<"moments">[],
  orderConstraints: readonly Doc<"momentConstraints">[],
  durations: readonly Doc<"durations">[],
  durationConstraints: readonly Doc<"durationConstraints">[],
) {
  const momentMap = new Map<EntityId, MomentEntity<DateValue>>(moments.map((moment) => {
    const id = parseEntityId(moment.entityId);
    return [id, {
      id, kind: "moment", name: moment.name,
      specifications: authoredMomentSpecifications(moment).map(calendarSpecification),
      ...(moment.duration === undefined ? {} : { duration: moment.duration }),
    }];
  }));
  const durationMap = new Map<EntityId, DefinedCalendarDuration | BoundedCalendarDuration | UnresolvedCalendarDuration>(
    durations.map((duration) => {
      const id = parseEntityId(duration.entityId);
      const base = { id, kind: "duration" as const, name: duration.name, provenance: duration.provenance };
      if (Number(duration.components !== undefined) + Number(duration.bounds !== undefined) +
          Number(duration.unresolved === true) !== 1) {
        throw new Error("Duration must have exactly one expression, bounds, or unresolved specification.");
      }
      if (duration.unresolved === true) return [id, { ...base, unresolved: true }];
      if (duration.bounds !== undefined) return [id, { ...base, bounds: duration.bounds }];
      if (duration.components === undefined) throw new Error("Duration expression is missing.");
      return [id, { ...base, expression: { components: duration.components } }];
    }),
  );
  const orders: MomentConstraint[] = orderConstraints.map((constraint) => ({
    id: parseEntityId(constraint.constraintId),
    subject: { kind: "moment", id: parseEntityId(constraint.subjectEntityId) },
    reference: { kind: "moment", id: parseEntityId(constraint.referenceEntityId) },
    relation: constraint.relation,
    provenance: constraint.provenance,
    ...(constraint.offset === undefined ? {} : { offset: constraint.offset }),
  }));
  const edges: CalendarDurationConstraint[] = durationConstraints.map((constraint) => ({
    id: parseEntityId(constraint.constraintId),
    start: { kind: "moment", id: parseEntityId(constraint.startEntityId) },
    end: { kind: "moment", id: parseEntityId(constraint.endEntityId) },
    duration: { kind: "duration", id: parseEntityId(constraint.durationEntityId) },
    provenance: constraint.provenance,
  }));
  const analysis = analyzeCalendarMomentModel(momentMap, durationMap, edges, orders);
  const labels = new Map<string, string>();
  const propagatedById = new Map(
    analysis.orderRangePropagation.momentRanges.map((item) => [item.moment.id, item]),
  );
  const calendarById = new Map(
    analysis.calendar.moments.map((item) => [item.moment.id, item]),
  );
  const authoredDates = new Map(moments.map((moment) => [moment.entityId, authoredExactDate(moment)]));
  const momentResolutions = new Map<string, MomentResolution>();
  for (const moment of moments) {
    const directDuration = calendarById.get(parseEntityId(moment.entityId))?.duration;
    const durationEnd = directDuration === undefined ? undefined : directDuration.kind === "exact"
      ? singleDate(directDuration.range) !== undefined
        ? { kind: "exact" as const, date: singleDate(directDuration.range)!.toString() }
        : { kind: "exact" as const, ...(rangeLabel(directDuration.range) === undefined ? {} : { range: rangeLabel(directDuration.range)! }) }
      : directDuration.kind === "bounded"
        ? { kind: "bounded" as const, ...(rangeLabel(directDuration.range) === undefined ? {} : { range: rangeLabel(directDuration.range)! }) }
        : { kind: directDuration.kind };
    const authoredDate = authoredDates.get(moment.entityId);
    if (authoredDate !== undefined) {
      momentResolutions.set(moment.entityId, { state: "specified", date: authoredDate, ...(durationEnd === undefined ? {} : { durationEnd }) });
      continue;
    }

    const calendarResult = calendarById.get(parseEntityId(moment.entityId));
    const propagated = propagatedById.get(parseEntityId(moment.entityId));
    const propagatedDate = propagated?.kind === "feasible"
      ? singleDate(propagated.range)?.toString()
      : undefined;
    const date = calendarResult?.derived?.value.toString() ?? propagatedDate;
    const range = propagated?.kind === "feasible" ? propagated.range : undefined;
    const label = range === undefined ? undefined : rangeLabel(range);
    const inferred = calendarResult?.bounded !== undefined ||
      (propagated?.kind === "feasible" &&
        (propagated.constraintIds.length > 0 || (propagated.derivedFrom?.length ?? 0) > 0));
    momentResolutions.set(moment.entityId, date !== undefined
      ? { state: "derived", date, conditional: analysis.status !== "consistent", ...(durationEnd === undefined ? {} : { durationEnd }) }
      : label === undefined
        ? { state: "unresolved", ...(durationEnd === undefined ? {} : { durationEnd }) }
        : inferred
          ? { state: "derived", range: label, conditional: analysis.status !== "consistent", ...(durationEnd === undefined ? {} : { durationEnd }) }
          : { state: "specified", range: label, conditional: analysis.status !== "consistent", ...(durationEnd === undefined ? {} : { durationEnd }) });
  }

  for (const result of analysis.calendar.moments) {
    const propagated = propagatedById.get(result.moment.id);
    if (propagated?.kind === "contradiction") continue;
    const range = propagated?.range;
    const label = rangeLabel(range ?? result.bounded?.range ?? (result.derived && {
      lower: { value: result.derived.value, inclusive: true },
      upper: { value: result.derived.value, inclusive: true },
    }) ?? {});
    if (label?.startsWith("Calculated feasible range:")) {
      labels.set(result.moment.id, `${analysis.status === "consistent" ? "" : "Conditional "}${label}`);
    }
  }
  return {
    status: analysis.status,
    labels,
    moments: momentResolutions,
    offsets: analysis.offsets,
  };
}

function singleDate(range: LiteralRange<DateValue>): DateValue | undefined {
  const { lower, upper } = range;
  return lower?.inclusive === true && upper?.inclusive === true &&
    lower.value.equals(upper.value)
    ? lower.value
    : undefined;
}
