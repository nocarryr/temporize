import type { EntityId, EntityReference } from "./identity.js";
import type { AuthoredProvenance } from "./specifications.js";
import type { MomentDurationOffset } from "./calendarDurations.js";

export type MomentRelation =
  | "before"
  | "after"
  | "at"
  | "atOrBefore"
  | "atOrAfter";

export interface MomentConstraint {
  readonly id: EntityId;
  readonly subject: EntityReference<"moment">;
  readonly relation: MomentRelation;
  readonly reference: EntityReference<"moment">;
  /** Optional positive calendar offset between subject and reference; only before/after use it. */
  readonly offset?: MomentDurationOffset;
  readonly provenance: AuthoredProvenance;
}
