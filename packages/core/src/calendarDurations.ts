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
  readonly provenance: AuthoredProvenance;
}
