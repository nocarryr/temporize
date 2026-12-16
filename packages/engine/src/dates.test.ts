import { describe, expect, it } from "vitest";
import { parseIsoPlainDate } from "./dates.js";

describe("parseIsoPlainDate", () => {
  it("parses an exact ISO date-only value", () => {
    expect(parseIsoPlainDate("2024-02-29").toString()).toBe("2024-02-29");
  });

  it.each(["2023-02-29", "2024-02-30", "2024-13-01"])(
    "rejects an impossible date: %s",
    (value) => {
      expect(() => parseIsoPlainDate(value)).toThrow();
    },
  );

  it.each(["02/29/2024", "2024-2-29", "2024-02-29T00:00:00"])(
    "rejects a value outside the restricted input scope: %s",
    (value) => {
      expect(() => parseIsoPlainDate(value)).toThrow(
        "Date must use ISO YYYY-MM-DD format.",
      );
    },
  );
});
