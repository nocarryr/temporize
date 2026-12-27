import { Temporal } from "@js-temporal/polyfill";
import {
  evaluateBoundedCalendarDurationConstraint,
  evaluateCalendarDurationConstraint,
  type BoundedCalendarDurationConstraintEvaluation,
  type CalendarDurationConstraintEvaluation,
} from "./calendarDurations.js";
import type {
  CanonicalDurationConstraint,
} from "./canonicalModel.js";
import {
  deriveCalendarDuration,
  type DerivedCalendarDuration,
} from "./derivedDurations.js";

export type DurationConstraintAnchorSelection =
  | {
      readonly kind: "canonical-exact";
      readonly origin: "specified" | "derived";
      readonly value: Temporal.PlainDate;
    }
  | {
      readonly kind: "authored-exact-fallback";
      readonly origin: "specified";
      readonly value: Temporal.PlainDate;
    };

export type DurationConstraintExpectedEndEvidence =
  | {
      readonly kind: "unavailable";
      readonly reason:
        | "missing-target"
        | "missing-start"
        | "unresolved-duration"
        | "empty-bounds";
    }
  | {
      readonly kind: "unresolved";
      readonly reason: "missing-anchor";
    }
  | {
      readonly kind: "calculated";
      readonly evaluation:
        | Exclude<CalendarDurationConstraintEvaluation, { kind: "unresolved" }>
        | Exclude<
            BoundedCalendarDurationConstraintEvaluation,
            { kind: "unresolved" }
          >;
      readonly inputs: {
        readonly start: DurationConstraintAnchorSelection;
        readonly end: DurationConstraintAnchorSelection | undefined;
      };
    }
  | {
      readonly kind: "calculation-failed";
      readonly error: string;
      readonly cause: unknown;
    };

export type DurationConstraintElapsedDaysEvidence =
  | {
      readonly kind: "unavailable";
      readonly reason:
        | "missing-target"
        | "missing-start-authored-exact"
        | "missing-end-authored-exact";
    }
  | {
      readonly kind: "calculated";
      readonly calculation: Extract<DerivedCalendarDuration, { kind: "resolved" }>;
    }
  | {
      readonly kind: "calculation-failed";
      readonly error: string;
      readonly cause: unknown;
    };

export interface DurationConstraintDiagnosticEvidence {
  readonly expectedEnd: DurationConstraintExpectedEndEvidence;
  readonly signedElapsedDays: DurationConstraintElapsedDaysEvidence;
}

function failure(error: unknown): {
  readonly error: string;
  readonly cause: unknown;
} {
  return {
    error: error instanceof Error ? error.message : String(error),
    cause: error,
  };
}

function singleAuthoredExact(moment: CanonicalDurationConstraint["start"]) {
  if (moment.status === "missing") return undefined;
  const [specification, extra] = moment.entity.authored.specifications;
  return extra === undefined && specification?.kind === "exact"
    ? specification.value
    : undefined;
}

function selectedStart(
  constraint: CanonicalDurationConstraint,
): DurationConstraintAnchorSelection | undefined {
  if (constraint.start.status === "missing") return undefined;
  if (constraint.start.entity.interpretation.status === "exact") {
    return {
      kind: "canonical-exact",
      origin: constraint.start.entity.interpretation.origin,
      value: constraint.start.entity.interpretation.value,
    };
  }
  if (constraint.start.entity.interpretation.status === "contradiction") {
    const value = singleAuthoredExact(constraint.start);
    return value === undefined
      ? undefined
      : { kind: "authored-exact-fallback", origin: "specified", value };
  }
  return undefined;
}

function selectedEnd(
  constraint: CanonicalDurationConstraint,
): DurationConstraintAnchorSelection | undefined {
  if (
    constraint.end.status === "resolved" &&
    constraint.end.entity.interpretation.status === "exact"
  ) {
    return {
      kind: "canonical-exact",
      origin: constraint.end.entity.interpretation.origin,
      value: constraint.end.entity.interpretation.value,
    };
  }
  return undefined;
}

function hasMissingTarget(
  constraint: CanonicalDurationConstraint,
): boolean {
  return constraint.start.status === "missing" ||
    constraint.end.status === "missing" ||
    constraint.duration.status === "missing";
}

function expectedEndEvidence(
  constraint: CanonicalDurationConstraint,
): DurationConstraintExpectedEndEvidence {
  if (hasMissingTarget(constraint)) {
    return { kind: "unavailable", reason: "missing-target" };
  }
  const start = selectedStart(constraint);
  if (start === undefined) {
    return { kind: "unavailable", reason: "missing-start" };
  }
  if (constraint.duration.status === "missing") {
    return { kind: "unavailable", reason: "missing-target" };
  }
  const duration = constraint.duration.entity;
  if (duration.interpretation.status === "unresolved") {
    return { kind: "unavailable", reason: "unresolved-duration" };
  }

  const end = selectedEnd(constraint);
  try {
    const evaluation = "bounds" in duration.authored
      ? evaluateBoundedCalendarDurationConstraint(
          constraint.authored,
          duration.authored,
          start.value,
          end?.value,
        )
      : "expression" in duration.authored
        ? evaluateCalendarDurationConstraint(
          constraint.authored,
          duration.authored,
          start.value,
          end?.value,
        )
        : undefined;
    if (evaluation === undefined) {
      return { kind: "unavailable", reason: "unresolved-duration" };
    }
    if (evaluation.kind === "unresolved") {
      return evaluation;
    }
    if (
      "expectedEnd" in evaluation &&
      "evaluation" in evaluation
    ) {
      return {
        kind: "calculated",
        evaluation,
        inputs: {
          start,
          end,
        },
      };
    }
    const range = evaluation.evaluation.range;
    if (range.lower === undefined && range.upper === undefined) {
      return { kind: "unavailable", reason: "empty-bounds" };
    }
    return {
      kind: "calculated",
      evaluation,
      inputs: {
        start,
        end,
      },
    };
  } catch (cause) {
    return { kind: "calculation-failed", ...failure(cause) };
  }
}

function signedElapsedDaysEvidence(
  constraint: CanonicalDurationConstraint,
): DurationConstraintElapsedDaysEvidence {
  if (hasMissingTarget(constraint)) {
    return { kind: "unavailable", reason: "missing-target" };
  }
  const anchor = singleAuthoredExact(constraint.start);
  if (anchor === undefined) {
    return { kind: "unavailable", reason: "missing-start-authored-exact" };
  }
  const end = singleAuthoredExact(constraint.end);
  if (end === undefined) {
    return { kind: "unavailable", reason: "missing-end-authored-exact" };
  }
  if (
    constraint.start.status === "missing" ||
    constraint.end.status === "missing"
  ) {
    return { kind: "unavailable", reason: "missing-target" };
  }
  try {
    const calculation = deriveCalendarDuration(
      constraint.start.key,
      constraint.end.key,
      anchor,
      end,
    );
    if (calculation.kind === "unresolved") {
      return {
        kind: "calculation-failed",
        error: "Expected exact authored endpoints to produce elapsed days.",
        cause: new Error("Exact authored endpoint selection unexpectedly became unresolved."),
      };
    }
    return {
      kind: "calculated",
      calculation,
    };
  } catch (cause) {
    return { kind: "calculation-failed", ...failure(cause) };
  }
}

/**
 * Selects and evaluates only the local evidence retained for Duration
 * relationship diagnostics.
 *
 * @remarks
 * This operation does not derive or change canonical status. Signed elapsed
 * days use only separately authored exact endpoint values (including the
 * existing zero-day self-relation case); this label does not claim global
 * independence. Expected-end evaluation may use an exact or canonically
 * derived start, with a single authored exact fallback only when that start's
 * canonical interpretation is contradictory.
 */
export function analyzeDurationConstraintDiagnosticEvidence(
  constraint: CanonicalDurationConstraint,
): DurationConstraintDiagnosticEvidence {
  return {
    expectedEnd: expectedEndEvidence(constraint),
    signedElapsedDays: signedElapsedDaysEvidence(constraint),
  };
}
