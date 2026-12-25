import type { CanonicalMomentInterpretation, CanonicalTemporalModel, LiteralRange } from "@temporize/engine";
import type { MomentResolution } from "./momentDisplay";

type DateValue = Extract<CanonicalMomentInterpretation, { status: "exact" }>["value"];

function rangeLabel(range: LiteralRange<DateValue>): string | undefined {
  const { lower, upper } = range;
  if (lower === undefined && upper === undefined) return undefined;
  if (lower && upper && lower.inclusive && upper.inclusive && lower.value.equals(upper.value)) {
    return `Calculated date: ${lower.value.toString()}`;
  }
  return `Calculated feasible range: ${[
    ...(lower ? [`${lower.inclusive ? "on or after" : "after"} ${lower.value.toString()}`] : []),
    ...(upper ? [`${upper.inclusive ? "on or before" : "before"} ${upper.value.toString()}`] : []),
  ].join("; ")}`;
}

export function projectTimeline(model: CanonicalTemporalModel): ReadonlyMap<string, MomentResolution> {
  return new Map(model.moments.map((moment) => {
    const span = moment.span;
    let durationEnd: MomentResolution["durationEnd"];
    if (span?.kind === "exact" || span?.kind === "bounded") {
      const { lower, upper } = span.range;
      const date = lower?.inclusive === true && upper?.inclusive === true &&
        lower.value.equals(upper.value) ? lower.value.toString() : undefined;
      const range = date === undefined || span.kind === "bounded" ? rangeLabel(span.range) : undefined;
      durationEnd = {
        kind: span.kind,
        ...(date === undefined || span.kind !== "exact" ? {} : { date }),
        ...(range === undefined ? {} : { range }),
      };
    } else if (span !== undefined) {
      durationEnd = { kind: span.kind };
    }

    const interpretation = moment.interpretation;
    const common = durationEnd === undefined ? {} : { durationEnd };
    let resolution: MomentResolution;
    if (interpretation.status === "exact") {
      resolution = {
        state: interpretation.origin,
        date: interpretation.value.toString(),
        conditional: interpretation.conditional,
        ...common,
      };
    } else if (interpretation.status === "bounded") {
      const range = rangeLabel(interpretation.range);
      resolution = {
        state: interpretation.origin,
        ...(range === undefined ? {} : { range }),
        conditional: interpretation.conditional,
        ...common,
      };
    } else {
      resolution = { state: interpretation.status, ...common };
    }
    return [moment.id, resolution] as const;
  }));
}
