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
 * Duration carried by a Moment, without creating a separate Duration entity.
 * The Moment's position is the start boundary; resolution derives the end
 * boundary as data without introducing another Moment into the graph.
 */
export type CalendarDurationSpecification =
  | { readonly kind: "exact"; readonly expression: CalendarDurationExpression; readonly provenance: AuthoredProvenance }
  | { readonly kind: "bounded"; readonly bounds: CalendarDurationBounds; readonly provenance: AuthoredProvenance }
  | { readonly kind: "unresolved"; readonly provenance: AuthoredProvenance };

/** Duration describing the span that starts at a Moment. */
export type MomentDuration = CalendarDurationSpecification;

/** Duration offset between two Moment positions; it does not describe either Moment's span. */
export type MomentDurationOffset = CalendarDurationSpecification;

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

export interface CalendarDurationConstraint {
  readonly id: EntityId;
  readonly start: EntityReference<"moment">;
  readonly end: EntityReference<"moment">;
  readonly duration: EntityReference<"duration">;
  /** Internal inline value used when a Moment relationship carries its own offset. */
  readonly durationSpecification?: MomentDurationOffset;
  readonly provenance: AuthoredProvenance;
}
