import type { EntityId, EntityReference } from "./identity.js";
import type { AuthoredProvenance } from "./specifications.js";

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
  readonly provenance: AuthoredProvenance;
}
