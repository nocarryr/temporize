import type { NamedEntity } from "./identity.js";
import type { TemporalSpecification } from "./specifications.js";
import type { MomentDuration } from "./calendarDurations.js";

export interface MomentEntity<Value> extends NamedEntity<"moment"> {
  readonly specifications: readonly TemporalSpecification<Value, "moment">[];
  readonly duration?: MomentDuration;
}
