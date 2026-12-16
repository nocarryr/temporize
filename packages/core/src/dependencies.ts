import type { EntityReference } from "./identity.js";

export interface CalculationDependency {
  readonly result: EntityReference;
  readonly input: EntityReference;
}
