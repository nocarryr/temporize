import type { NamedEntity } from "./identity.js";
import type { TemporalSpecification } from "./specifications.js";
import type { MomentDuration } from "./calendarDurations.js";

/**
 * A Moment with its authored temporal assertions.
 *
 * @remarks
 * Interpretation must preserve the authored specifications rather than
 * replacing them with derived values.
 *
 * @typeParam Value - The value type used by literal Moment specifications.
 */
export interface MomentEntity<Value> extends NamedEntity<"moment"> {
  readonly specifications: readonly TemporalSpecification<Value, "moment">[];
  /** A span starting at this Moment, rather than a separate Duration entity. */
  readonly duration?: MomentDuration;
}
