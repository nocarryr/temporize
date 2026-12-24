import {
  parseEntityId,
  type BoundEndpoint,
  type MomentDurationOffset,
  type MomentEntity,
  type TemporalSpecification,
} from "@temporize/core";
import type { MomentDocument } from "./documents.js";

/**
 * Converts stored Moment specifications, using legacy assertion/date fields
 * only when the specifications field is absent.
 */
export function authoredMomentSpecifications(
  moment: MomentDocument,
): TemporalSpecification<string, "moment">[] {
  if (moment.specifications === undefined) {
    if (moment.assertionId === undefined || moment.date === undefined) {
      throw new Error("Moment is missing its authored specification.");
    }
    return [{
      kind: "exact",
      id: parseEntityId(moment.assertionId),
      value: moment.date,
      provenance: {
        kind: "authored",
        ...(moment.provenanceSource === undefined
          ? {}
          : { source: moment.provenanceSource }),
      },
    }];
  }

  return moment.specifications.map((specification) => {
    const id = parseEntityId(specification.id);
    if (specification.kind !== "bounded") return { ...specification, id };

    const endpoint = (
      bound: typeof specification.range.minimum,
    ): BoundEndpoint<string, "moment"> | undefined => {
      if (bound === undefined) return undefined;
      if (bound.kind === "value") return { ...bound };
      const offset: MomentDurationOffset | undefined =
        bound.offset === undefined
          ? undefined
          : JSON.parse(JSON.stringify(bound.offset)) as MomentDurationOffset;
      return {
        ...bound,
        reference: {
          kind: "moment",
          id: parseEntityId(bound.reference.id),
        },
        ...(offset === undefined ? {} : { offset }),
      };
    };

    const minimum = endpoint(specification.range.minimum);
    const maximum = endpoint(specification.range.maximum);
    if (minimum === undefined && maximum === undefined) {
      throw new Error("Bounded Moment specification has no endpoints.");
    }
    const range = minimum === undefined
      ? { maximum: maximum! }
      : {
          minimum,
          ...(maximum === undefined ? {} : { maximum }),
        };
    return { ...specification, id, range };
  });
}

/** Converts a stored Moment while preserving literal string dates. */
export function toMomentEntity(moment: MomentDocument): MomentEntity<string> {
  return {
    id: parseEntityId(moment.entityId),
    kind: "moment",
    name: moment.name,
    specifications: authoredMomentSpecifications(moment),
    ...(moment.duration === undefined ? {} : { duration: moment.duration }),
  };
}
