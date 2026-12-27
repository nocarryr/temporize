/**
 * Adapters from persisted Convex documents to authored core entities.
 *
 * Conversions retain string dates and do not require referenced entities to
 * exist in the supplied documents.
 */
export {
  toDurationConstraint,
  toMomentConstraint,
} from "./constraintDocuments.js";
export type {
  AuthoredWorkspaceDocuments,
  DurationConstraintDocument,
  DurationDocument,
  MomentConstraintDocument,
  MomentDocument,
} from "./documents.js";
export {
  toCalendarDuration,
  validateStoredDuration,
} from "./durationDocuments.js";
export {
  authoredMomentSpecifications,
  toMomentEntity,
} from "./momentDocuments.js";
