import {
  parseEntityId,
  type CalendarDurationConstraint,
  type MomentConstraint,
} from "@temporize/core";
import type {
  DurationConstraintDocument,
  MomentConstraintDocument,
} from "./documents.js";

/** Converts a stored Moment constraint without resolving its references. */
export function toMomentConstraint(
  constraint: MomentConstraintDocument,
): MomentConstraint {
  return {
    id: parseEntityId(constraint.constraintId),
    subject: {
      kind: "moment",
      id: parseEntityId(constraint.subjectEntityId),
    },
    relation: constraint.relation,
    reference: {
      kind: "moment",
      id: parseEntityId(constraint.referenceEntityId),
    },
    ...(constraint.offset === undefined ? {} : { offset: constraint.offset }),
    provenance: constraint.provenance,
  };
}

/** Converts a stored Duration constraint without resolving its references. */
export function toDurationConstraint(
  constraint: DurationConstraintDocument,
): CalendarDurationConstraint {
  return {
    id: parseEntityId(constraint.constraintId),
    start: {
      kind: "moment",
      id: parseEntityId(constraint.startEntityId),
    },
    end: {
      kind: "moment",
      id: parseEntityId(constraint.endEntityId),
    },
    duration: {
      kind: "duration",
      id: parseEntityId(constraint.durationEntityId),
    },
    provenance: constraint.provenance,
  };
}
