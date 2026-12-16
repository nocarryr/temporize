import type { NamedEntity } from "./identity.js";
import type { TemporalSpecification } from "./specifications.js";

export interface MomentEntity<Value> extends NamedEntity<"moment"> {
  readonly specifications: readonly TemporalSpecification<Value, "moment">[];
}
