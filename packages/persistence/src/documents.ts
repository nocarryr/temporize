import type { Doc } from "../../../convex/_generated/dataModel.js";

/** A persisted authored Moment document. */
export type MomentDocument = Doc<"moments">;

/** A persisted authored Duration document. */
export type DurationDocument = Doc<"durations">;

/** A persisted authored Moment constraint document. */
export type MomentConstraintDocument = Doc<"momentConstraints">;

/** A persisted authored Duration constraint document. */
export type DurationConstraintDocument = Doc<"durationConstraints">;

/** Authored documents for one workspace view, independent of reference presence. */
export interface AuthoredWorkspaceDocuments {
  readonly moments: readonly MomentDocument[];
  readonly durations: readonly DurationDocument[];
  readonly momentConstraints: readonly MomentConstraintDocument[];
  readonly durationConstraints: readonly DurationConstraintDocument[];
}
