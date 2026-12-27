import type { EntityId, EntityReference } from "./identity.js";
import type { AuthoredProvenance } from "./specifications.js";
import type { MomentDurationOffset } from "./calendarDurations.js";

export type MomentRelation =
  | "before"
  | "after"
  | "at"
  | "atOrBefore"
  | "atOrAfter";

/**
 * A relationship between Moment positions, with the provenance of its source.
 *
 * @remarks
 * An order relationship derived from a reference bound can reuse that
 * assertion's ID; the relationship is not necessarily a separate authored
 * record.
 */
export interface MomentConstraint {
  readonly id: EntityId;
  readonly subject: EntityReference<"moment">;
  readonly relation: MomentRelation;
  readonly reference: EntityReference<"moment">;
  /**
   * An optional non-negative calendar offset, supported only for before and
   * after relationships.
   */
  readonly offset?: MomentDurationOffset;
  readonly provenance: AuthoredProvenance;
}
