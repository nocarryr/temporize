import {
  parseEntityId,
  type CalendarDuration,
} from "@temporize/core";
import type { DurationDocument } from "./documents.js";

/** Ensures that a stored Duration has exactly one authored specification. */
export function validateStoredDuration(duration: DurationDocument): void {
  if (
    Number(duration.components !== undefined) +
      Number(duration.bounds !== undefined) +
      Number(duration.unresolved === true) !==
    1
  ) {
    throw new Error("Duration must have exactly one specification.");
  }
}

/** Converts a stored Duration to its core calendar-duration representation. */
export function toCalendarDuration(duration: DurationDocument): CalendarDuration {
  validateStoredDuration(duration);
  const base = {
    id: parseEntityId(duration.entityId),
    kind: "duration" as const,
    name: duration.name,
    provenance: duration.provenance,
  };
  if (duration.unresolved === true) return { ...base, unresolved: true };
  if (duration.bounds !== undefined) return { ...base, bounds: duration.bounds };
  if (duration.components === undefined) {
    throw new Error("Duration expression is missing.");
  }
  return { ...base, expression: { components: duration.components } };
}
