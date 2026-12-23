import type { EntityReference } from "./identity.js";

/**
 * A directed dependency from a calculation result to one of its inputs.
 *
 * @remarks
 * This describes a graph edge, not the complete provenance of a result.
 */
export interface CalculationDependency {
  /** The entity whose calculation depends on {@link CalculationDependency.input}. */
  readonly result: EntityReference;
  readonly input: EntityReference;
}
