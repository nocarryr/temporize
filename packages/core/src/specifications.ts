import type { EntityId, EntityReference } from "./identity.js";
import type { MomentDurationOffset } from "./calendarDurations.js";

export interface AuthoredProvenance {
  readonly kind: "authored";
  readonly source?: string;
}

export interface DerivedProvenance {
  readonly kind: "derived";
  readonly inputs: readonly EntityReference[];
  readonly method?: string;
}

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

export type TemporalRange<Value, Kind extends string> =
  | {
      readonly minimum: BoundEndpoint<Value, Kind>;
      readonly maximum?: BoundEndpoint<Value, Kind>;
    }
  | {
      readonly minimum?: BoundEndpoint<Value, Kind>;
      readonly maximum: BoundEndpoint<Value, Kind>;
    };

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

export interface DerivedValue<Value> {
  readonly value: Value;
  readonly provenance: DerivedProvenance;
}
