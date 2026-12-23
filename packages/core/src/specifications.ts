import type { EntityId, EntityReference } from "./identity.js";
import type { MomentDurationOffset } from "./calendarDurations.js";

/**
 * Provenance supplied with authored information, not a derived explanation.
 */
export interface AuthoredProvenance {
  readonly kind: "authored";
  /** An optional authored description of the source. */
  readonly source?: string;
}

/**
 * Inputs and an optional method contributing to a derived domain result.
 *
 * @remarks
 * This describes a derivation and is distinct from a calculation dependency
 * graph.
 */
export interface DerivedProvenance {
  readonly kind: "derived";
  /** References to information used in the derivation. */
  readonly inputs: readonly EntityReference[];
  /** An optional identifier for the derivation method. */
  readonly method?: string;
}

/**
 * An authored bound expressed as a literal value or another entity's position.
 *
 * @typeParam Value - The literal value type.
 * @typeParam Kind - The category of entity accepted by a reference bound.
 */
export type BoundEndpoint<Value, Kind extends string> =
  | {
      readonly kind: "value";
      readonly value: Value;
      readonly inclusive: boolean;
    }
  | {
      readonly kind: "reference";
      readonly reference: EntityReference<Kind>;
      readonly inclusive: boolean;
      /** Shifts a Moment reference bound's threshold; it does not require an exact separation. */
      readonly offset?: Kind extends "moment" ? MomentDurationOffset : never;
    };

/**
 * Authored minimum and/or maximum bounds, which may contain references.
 *
 * @remarks
 * At least one endpoint is required. This is not a resolved literal range.
 *
 * @typeParam Value - The literal value type.
 * @typeParam Kind - The category of entity accepted by a reference bound.
 */
export type TemporalRange<Value, Kind extends string> =
  | {
      readonly minimum: BoundEndpoint<Value, Kind>;
      readonly maximum?: BoundEndpoint<Value, Kind>;
    }
  | {
      readonly minimum?: BoundEndpoint<Value, Kind>;
      readonly maximum: BoundEndpoint<Value, Kind>;
    };

/**
 * An identified authored assertion, independent of any derived resolution.
 *
 * @typeParam Value - The type of an exact or literal bounded value.
 * @typeParam Kind - The category of entity accepted by a reference bound.
 */
export type TemporalSpecification<Value, Kind extends string = string> =
  | {
      readonly kind: "exact";
      readonly id: EntityId;
      readonly value: Value;
      readonly provenance: AuthoredProvenance;
    }
  | {
      readonly kind: "unresolved";
      readonly id: EntityId;
      readonly provenance: AuthoredProvenance;
    }
  | {
      readonly kind: "bounded";
      readonly id: EntityId;
      readonly range: TemporalRange<Value, Kind>;
      readonly provenance: AuthoredProvenance;
    };

/**
 * A derived value together with the inputs that explain it.
 *
 * @typeParam Value - The type of the derived value.
 */
export interface DerivedValue<Value> {
  readonly value: Value;
  readonly provenance: DerivedProvenance;
}
