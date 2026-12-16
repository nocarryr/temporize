import { Temporal } from "@js-temporal/polyfill";

const ISO_DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function parseIsoPlainDate(value: string): Temporal.PlainDate {
  if (!ISO_DATE_ONLY.test(value)) {
    throw new RangeError("Date must use ISO YYYY-MM-DD format.");
  }

  return Temporal.PlainDate.from(value, { overflow: "reject" });
}
