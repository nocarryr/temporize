import { parseEntityId } from "@temporize/core";
import type {
  CalculationDependency,
  EntityReference,
  MomentConstraint,
} from "@temporize/core";
import { describe, expect, it } from "vitest";
import { analyzeCalculationDependencies } from "./index.js";
import { checkMomentConstraints } from "./relations.js";

const entity = (id: string, kind = "moment"): EntityReference => ({
  id: parseEntityId(id),
  kind,
});

const moment = (id: string): EntityReference<"moment"> => ({
  id: parseEntityId(id),
  kind: "moment",
});

const dependency = (
  result: EntityReference,
  input: EntityReference,
): CalculationDependency => ({ result, input });

describe("analyzeCalculationDependencies", () => {
  it("returns an acyclic result for a dependency chain", () => {
    const a = entity("a");
    const b = entity("b");
    const c = entity("c");

    expect(
      analyzeCalculationDependencies([
        dependency(a, b),
        dependency(b, c),
      ]),
    ).toEqual({ kind: "acyclic" });
  });

  it("reports a self-cycle with its internal edge", () => {
    const a = entity("a");
    const edge = dependency(a, a);

    expect(analyzeCalculationDependencies([edge])).toEqual({
      kind: "cyclic",
      cycles: [{ entities: [a], dependencies: [edge] }],
    });
  });

  it("reports every entity and internal edge in a multi-node cycle", () => {
    const a = entity("a");
    const b = entity("b");
    const c = entity("c");
    const edges = [
      dependency(a, b),
      dependency(b, c),
      dependency(c, a),
      dependency(c, b),
      dependency(c, entity("outside")),
    ];

    expect(analyzeCalculationDependencies(edges)).toEqual({
      kind: "cyclic",
      cycles: [
        {
          entities: [a, b, c],
          dependencies: edges.slice(0, 4),
        },
      ],
    });
  });

  it("orders cycles, entities, and internal dependencies deterministically", () => {
    const a = entity("a");
    const b = entity("b");
    const c = entity("c");
    const d = entity("d");
    const dependencies = [
      dependency(d, c),
      dependency(b, a),
      dependency(a, b),
      dependency(c, d),
      dependency(d, d),
    ];

    const expected = {
      kind: "cyclic",
      cycles: [
        {
          entities: [a, b],
          dependencies: [dependency(a, b), dependency(b, a)],
        },
        {
          entities: [c, d],
          dependencies: [
            dependency(c, d),
            dependency(d, c),
            dependency(d, d),
          ],
        },
      ],
    } satisfies ReturnType<typeof analyzeCalculationDependencies>;

    expect(analyzeCalculationDependencies(dependencies)).toEqual(expected);
    expect(
      analyzeCalculationDependencies([...dependencies].reverse()),
    ).toEqual(expected);
  });

  it("keeps dependency cycles separate from moment contradictions", () => {
    const a = moment("a");
    const b = moment("b");
    const constraints: MomentConstraint[] = [
      {
        id: parseEntityId("a-before-b"),
        subject: a,
        relation: "atOrBefore",
        reference: b,
        provenance: { kind: "authored" },
      },
      {
        id: parseEntityId("b-before-a"),
        subject: b,
        relation: "atOrBefore",
        reference: a,
        provenance: { kind: "authored" },
      },
    ];

    expect(
      analyzeCalculationDependencies([
        dependency(a, b),
        dependency(b, a),
      ]),
    ).toMatchObject({ kind: "cyclic" });
    expect(checkMomentConstraints(constraints)).toEqual({ kind: "consistent" });
  });

  it("rejects conflicting kinds for a shared entity ID", () => {
    expect(() =>
      analyzeCalculationDependencies([
        dependency(entity("shared", "moment"), entity("input")),
        dependency(entity("result"), entity("shared", "event")),
      ]),
    ).toThrow("Conflicting entity kinds for shared.");
  });
});
