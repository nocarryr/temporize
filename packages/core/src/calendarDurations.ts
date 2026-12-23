import type { EntityId, EntityReference, NamedEntity } from "./identity.js";
import type { AuthoredProvenance } from "./specifications.js";

export type CalendarDurationUnit = "years" | "months" | "weeks" | "days";

export interface CalendarDurationComponent {
  readonly unit: CalendarDurationUnit;
  readonly value: number;
}

export interface CalendarDurationExpression {
  readonly components: readonly CalendarDurationComponent[];
}

/**
 * An authored inline calendar duration without a separate Duration entity.
 *
 * @remarks
 * Its role depends on context: a Moment span and a relationship offset share
 * this shape but express different temporal meanings.
 */
export type CalendarDurationSpecification =
  | { readonly kind: "exact"; readonly expression: CalendarDurationExpression; readonly provenance: AuthoredProvenance }
  | { readonly kind: "bounded"; readonly bounds: CalendarDurationBounds; readonly provenance: AuthoredProvenance }
  | { readonly kind: "unresolved"; readonly provenance: AuthoredProvenance };

/** Duration describing the span that starts at a Moment. */
export type MomentDuration = CalendarDurationSpecification;

/** Duration offset between two Moment positions; it does not describe either Moment's span. */
export type MomentDurationOffset = CalendarDurationSpecification;

/**
 * Checks whether a Moment offset has valid non-negative components.
 *
 * @remarks
 * An unresolved offset is valid. Exact and present bounded expressions must
 * be nonempty and contain only non-negative safe integers.
 *
 * @param offset - The authored offset to validate.
 * @returns Whether the offset meets the component and expression constraints.
 */
export function isValidMomentDurationOffset(offset: MomentDurationOffset): boolean {
  if (offset.kind === "unresolved") return true;
  const expressions = offset.kind === "exact"
    ? [offset.expression]
    : [offset.bounds.minimum?.expression, offset.bounds.maximum?.expression].filter(
        (expression): expression is CalendarDurationExpression => expression !== undefined,
      );
  return expressions.length > 0 && expressions.every((expression) =>
    expression.components.length > 0 && expression.components.every((component) =>
      Number.isSafeInteger(component.value) && component.value >= 0,
    ));
}

export interface CalendarDurationBound {
  readonly expression: CalendarDurationExpression;
  readonly inclusive: boolean;
}

export type CalendarDurationBounds =
  | {
      readonly minimum: CalendarDurationBound;
      readonly maximum?: CalendarDurationBound;
    }
  | {
      readonly minimum?: CalendarDurationBound;
      readonly maximum: CalendarDurationBound;
    };

export interface DefinedCalendarDuration extends NamedEntity<"duration"> {
  readonly expression: CalendarDurationExpression;
  readonly provenance: AuthoredProvenance;
}

export interface BoundedCalendarDuration extends NamedEntity<"duration"> {
  readonly bounds: CalendarDurationBounds;
  readonly provenance: AuthoredProvenance;
}

/** An authored duration whose calendar expression or bounds are not yet known. */
export interface UnresolvedCalendarDuration extends NamedEntity<"duration"> {
  readonly unresolved: true;
  readonly provenance: AuthoredProvenance;
}

/**
 * An authored Duration entity with an exact expression, bounds, or an
 * explicitly unresolved specification.
 */
export type CalendarDuration =
  | DefinedCalendarDuration
  | BoundedCalendarDuration
  | UnresolvedCalendarDuration;

/**
 * An authored relationship between two Moments and a separate Duration entity.
 *
 * @remarks
 * The Duration constrains the end relative to the start; this relationship
 * does not contain an engine-generated inline offset.
 */
export interface CalendarDurationConstraint {
  readonly id: EntityId;
  readonly start: EntityReference<"moment">;
  readonly end: EntityReference<"moment">;
  readonly duration: EntityReference<"duration">;
  readonly provenance: AuthoredProvenance;
}
