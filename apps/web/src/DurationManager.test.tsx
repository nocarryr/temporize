import { getFunctionName } from "convex/server";
import { isValidElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Doc, Id } from "../../../convex/_generated/dataModel";
import { DurationManager as DurationManagerWithPages } from "./DurationManager";
import { projectTimeline } from "./timelineProjection";

const queryState = vi.hoisted(() => ({
  pages: [] as { results: unknown[]; status: string }[],
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>,
  manual: false,
  hooks: [] as unknown[],
  hookIndex: 0,
}));

vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>();
  return {
    ...react,
    useState: (initial: unknown) => {
      if (!queryState.manual) return react.useState(initial);
      const index = queryState.hookIndex++;
      if (!(index in queryState.hooks)) {
        queryState.hooks[index] = typeof initial === "function"
          ? (initial as () => unknown)() : initial;
      }
      return [queryState.hooks[index], (value: unknown) => {
        queryState.hooks[index] = typeof value === "function"
          ? (value as (previous: unknown) => unknown)(queryState.hooks[index])
          : value;
      }];
    },
  };
});

vi.mock("convex/react", () => ({
  useMutation: (reference: Parameters<typeof getFunctionName>[0]) =>
    queryState.mutations[getFunctionName(reference)] ?? vi.fn(),
  usePaginatedQuery: () => ({
    ...(queryState.pages.shift() ?? { results: [], status: "Exhausted" }),
    loadMore: vi.fn(),
  }),
}));

function DurationManager(props: Omit<ComponentProps<typeof DurationManagerWithPages>, "durationPage" | "constraintPage">) {
  const durations = queryState.pages.shift() ?? { results: [], status: "Exhausted" };
  const constraints = queryState.pages.shift() ?? { results: [], status: "Exhausted" };
  return DurationManagerWithPages({
    ...props,
    durationPage: { ...durations, results: durations.results as Doc<"durations">[], loadMore: vi.fn() },
    constraintPage: {
      ...constraints,
      results: constraints.results.map((item) => {
        const constraint = item as Doc<"durationConstraints">;
        return { ...constraint, _id: constraint._id ?? constraint.constraintId as Id<"durationConstraints"> };
      }),
      loadMore: vi.fn(),
    },
  });
}

type Element = ReactElement<Record<string, unknown>>;

function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  if (typeof node.type === "function") {
    return elements((node.type as (props: Record<string, unknown>) => ReactNode)(node.props));
  }
  return [node, ...elements(node.props.children as ReactNode)];
}

function text(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(text).join("");
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (isValidElement<Record<string, unknown>>(node)) return text(node.props.children as ReactNode);
  return "";
}

function control(tree: ReactNode, label: string): Element {
  const field = elements(tree).find((element) =>
    element.type === "label" && text(element.props.children as ReactNode).startsWith(label),
  );
  const input = field && elements(field).find((element) =>
    element.type === "input" || element.type === "select",
  );
  if (!input) throw new Error(`Missing control: ${label}`);
  return input;
}

function button(tree: ReactNode, label: string): Element {
  const result = elements(tree).find((element) => element.type === "button" &&
    (element.props["aria-label"] === label || text(element.props.children as ReactNode) === label));
  if (!result) throw new Error(`Missing button: ${label}`);
  return result;
}

function change(element: Element, value: string | number | boolean) {
  (element.props.onChange as (event: unknown) => void)({
    target: { value, checked: value },
    currentTarget: { valueAsNumber: value },
  });
}

function click(element: Element) {
  (element.props.onClick as () => void)();
}

function submitContaining(tree: ReactNode, label: string) {
  const form = elements(tree).find((element) => element.type === "form" &&
    elements(element).some((child) => child.type === "button" &&
      (child.props["aria-label"] === label || text(child.props.children as ReactNode) === label)));
  if (!form) throw new Error(`Missing form: ${label}`);
  (form.props.onSubmit as (event: unknown) => void)({ preventDefault() {} });
}

const project: Doc<"projects"> = {
  _id: "project" as Id<"projects">,
  _creationTime: 1,
  ownerId: "user" as Id<"users">,
  name: "Project",
  createdAt: 1,
  updatedAt: 1,
};
const timeline: Doc<"timelines"> = {
  _id: "timeline" as Id<"timelines">,
  _creationTime: 1,
  ownerId: project.ownerId,
  projectId: project._id,
  name: "Timeline",
  createdAt: 1,
  updatedAt: 1,
};
const moments: Doc<"moments">[] = [
  {
    _id: "start" as Id<"moments">,
    _creationTime: 1,
    ownerId: project.ownerId,
    projectId: project._id,
    timelineId: timeline._id,
    entityId: "start",
    assertionId: "start-date",
    name: "Start",
    date: "2020-01-30",
    createdAt: 1,
    updatedAt: 1,
  },
  {
    _id: "end" as Id<"moments">,
    _creationTime: 1,
    ownerId: project.ownerId,
    projectId: project._id,
    timelineId: timeline._id,
    entityId: "end",
    assertionId: "end-date",
    name: "End",
    date: "2020-03-01",
    createdAt: 1,
    updatedAt: 1,
  },
];

describe("DurationManager", () => {
  beforeEach(() => {
    queryState.pages = [];
    queryState.mutations = {};
    queryState.manual = false;
    queryState.hooks = [];
    queryState.hookIndex = 0;
  });

  it("reports invalid stored Duration specifications rather than displaying editable bounds", () => {
    queryState.pages = [
      { results: [{
        _id: "invalid", entityId: "invalid", name: "Invalid",
        components: [{ unit: "days", value: 1 }],
        bounds: {
          minimum: { expression: { components: [{ unit: "days", value: 2 }] }, inclusive: true },
        },
        provenance: { kind: "authored" },
      }], status: "Exhausted" },
      { results: [{
        constraintId: "constraint", startEntityId: "start", endEntityId: "end",
        durationEntityId: "invalid", provenance: { kind: "authored" },
      }], status: "Exhausted" },
    ];
    const markup = renderToStaticMarkup(
      <DurationManager project={project} timeline={timeline}
        moments={moments} momentStatus="Exhausted" />,
    );
    expect(markup).toContain("Duration Invalid has an invalid specification");
    expect(markup).toContain("Cannot calculate relationship because the Duration has an invalid specification.");
    expect(markup).not.toContain('aria-label="Update Invalid"');
  });

  it("renders ordered duration authoring and an anchored relationship result", () => {
    queryState.pages = [
      {
        results: [{
          _id: "duration",
          entityId: "duration-domain",
          name: "Month and day",
          components: [
            { unit: "months", value: 1 },
            { unit: "days", value: 1 },
          ],
          provenance: { kind: "authored" },
        }],
        status: "Exhausted",
      },
      {
        results: [{
          constraintId: "constraint",
          startEntityId: "start",
          endEntityId: "end",
          durationEntityId: "duration-domain",
          provenance: { kind: "authored" },
        }],
        status: "Exhausted",
      },
    ];
    const pages = [...queryState.pages];
    const markup = renderToStaticMarkup(
      <DurationManager project={project} timeline={timeline}
        moments={moments} momentStatus="Exhausted" />,
    );
    expect(markup).toContain("Component 1 value");
    expect(markup).toContain("Add component");
    expect(markup).toContain("Add duration relationship");
    expect(markup).toContain("Duration name for Month and day");
    expect(markup).toContain("Component 1 value for Month and day");
    expect(markup).toContain("Component 2 value for Month and day");
    expect(markup).toContain("Component 1 unit for Month and day");
    expect(markup).toContain("Component 2 unit for Month and day");
    expect(markup).toContain("Exact: 1 month, then 1 day");
    expect(markup).toContain('aria-describedby="new-duration-value-hint"');
    expect(markup).toContain('id="new-duration-value-hint" class="field-hint">Exact: 1 month, then 1 day');
    expect(markup).toContain('value="duration-domain" selected="">Month and day</option>');
    expect(markup).toContain('aria-label="Update Month and day"');
    expect(markup).toContain('aria-label="Add component to Month and day"');
    expect(markup).toContain(
      "Edit start Moment for Start + Month and day = End",
    );
    expect(markup).toContain(
      "Edit Duration for Start + Month and day = End",
    );
    expect(markup).toContain(
      "Edit end Moment for Start + Month and day = End",
    );
    expect(markup).toContain(">Update relationship</button>");
    expect(markup).toContain(
      'aria-label="Delete duration relationship Start + Month and day = End"',
    );
    expect(markup).toContain(
      "This relationship is consistent with the resolved Moment dates: expected 2020-03-01.",
    );
    queryState.pages = [...pages];
    const conflictingMarkup = renderToStaticMarkup(
      <DurationManager project={project} timeline={timeline}
        moments={[moments[0]!, { ...moments[1]!, date: "2020-02-29" }]}
        momentStatus="Exhausted" />,
    );
    expect(conflictingMarkup).toContain(
      "This relationship conflicts: expected 2020-03-01.",
    );
    queryState.pages = [...pages];
    const { date, ...undated } = moments[1]!;
    expect(date).toBe("2020-03-01");
    const derivedMarkup = renderToStaticMarkup(
      <DurationManager project={project} timeline={timeline}
        moments={[moments[0]!, undated]} momentStatus="Exhausted" />,
    );
    expect(derivedMarkup).toContain(
      "This relationship derives end date 2020-03-01.",
    );
    expect(derivedMarkup).not.toContain("This relationship remains unresolved");
  });

  it("shows signed elapsed calendar days across leap dates separately from the Duration assertion", () => {
    const duration = {
      _id: "duration",
      entityId: "duration-domain",
      name: "One day",
      components: [{ unit: "days", value: 1 }],
      provenance: { kind: "authored" },
    };
    const constraint = {
      constraintId: "constraint",
      startEntityId: "start",
      endEntityId: "end",
      durationEntityId: "duration-domain",
      provenance: { kind: "authored" },
    };
    const render = (items: Doc<"moments">[], startEntityId = "start", endEntityId = "end") => {
      queryState.pages = [
        { results: [duration], status: "Exhausted" },
        { results: [{ ...constraint, startEntityId, endEntityId }], status: "Exhausted" },
      ];
      return renderToStaticMarkup(
        <DurationManager project={project} timeline={timeline}
          moments={items} momentStatus="Exhausted" />,
      );
    };
    const leapDates: Doc<"moments">[] = [
      { ...moments[0]!, date: "2020-02-28" },
      { ...moments[1]!, date: "2020-03-01" },
    ];

    const forward = render(leapDates);
    expect(forward).toContain('id="edit-duration-entity-8-duration"');
    expect(forward).toContain('aria-label="Edit Duration One day"');
    expect(forward).toContain(
      "Derived signed elapsed calendar days (start to end): +2 days.",
    );
    expect(forward).toContain("This relationship conflicts: expected 2020-02-29.");

    const backward = render(leapDates, "end", "start");
    expect(backward).toContain(
      "Derived signed elapsed calendar days (start to end): -2 days.",
    );
    expect(forward).not.toContain("Authored-input elapsed-day envelope");
  });

  it("shows an independent authored-input envelope across leap day and exclusive bounds", () => {
    const bounded: Doc<"moments"> = {
      ...moments[0]!,
      specifications: [{
        id: "window", kind: "bounded", provenance: { kind: "authored" },
        range: {
          minimum: { kind: "value", value: "2020-02-27", inclusive: false },
          maximum: { kind: "value", value: "2020-03-01", inclusive: false },
        },
      }],
    };
    const end = { ...moments[1]!, date: "2020-03-02" };
    const render = (items: Doc<"moments">[], startEntityId = "start", endEntityId = "end") => {
      queryState.pages = [
        { results: [{ _id: "duration", entityId: "duration-domain", name: "One day",
          components: [{ unit: "days", value: 1 }], provenance: { kind: "authored" } }], status: "Exhausted" },
        { results: [{ constraintId: "constraint", startEntityId, endEntityId,
          durationEntityId: "duration-domain", provenance: { kind: "authored" } }], status: "CanLoadMore" },
      ];
      return renderToStaticMarkup(
        <DurationManager project={project} timeline={timeline} moments={items} momentStatus="Exhausted" />,
      );
    };
    const forward = render([bounded, end]);
    expect(forward).toContain("Authored-input elapsed-day envelope (start to end): +2 to +3 days, inclusive.");
    expect(forward).toContain("ignores all relationships and other constraints");
    expect(forward).toContain("NOT a complete-model feasible range");
    expect(forward).toContain("correlations and contradictions are not considered");
    expect(render([bounded, end], "end", "start")).toContain(
      "Authored-input elapsed-day envelope (start to end): -3 to -2 days, inclusive.",
    );
    const boundedEnd: Doc<"moments"> = {
      ...end,
      specifications: [{
        id: "end-window", kind: "bounded", provenance: { kind: "authored" },
        range: {
          minimum: { kind: "value", value: "2020-03-01", inclusive: true },
          maximum: { kind: "value", value: "2020-03-03", inclusive: true },
        },
      }],
    };
    expect(render([bounded, boundedEnd])).toContain(
      "Authored-input elapsed-day envelope (start to end): +1 to +4 days, inclusive.",
    );
    const exactEnd: Doc<"moments"> = {
      ...end,
      specifications: [{
        id: "exact-end", kind: "exact", value: "2020-03-02", provenance: { kind: "authored" },
      }],
    };
    expect(render([bounded, exactEnd])).toContain(
      "Authored-input elapsed-day envelope (start to end): +2 to +3 days, inclusive.",
    );
    expect(render([bounded, { ...exactEnd, specifications: [{
      id: "invalid-end", kind: "exact", value: "", provenance: { kind: "authored" },
    }] }])).toContain("Cannot calculate authored-input elapsed-day envelope:");
  });

  it("omits the envelope for same-Moment, relative, incomplete, or multiple inputs", () => {
    const bounded: Doc<"moments"> = {
      ...moments[0]!,
      specifications: [{
        id: "window", kind: "bounded", provenance: { kind: "authored" },
        range: {
          minimum: { kind: "value", value: "2020-02-28", inclusive: true },
          maximum: { kind: "value", value: "2020-03-01", inclusive: true },
        },
      }],
    };
    const spec = bounded.specifications![0]!;
    if (spec.kind !== "bounded") throw new Error("Expected bounded specification");
    const undated = { ...bounded };
    delete undated.date;
    delete undated.specifications;
    const variants: Doc<"moments">[] = [
      { ...bounded, specifications: [{ ...spec, range: {
        minimum: { kind: "reference", reference: { kind: "moment", id: "end" }, inclusive: true },
        maximum: spec.range.maximum!,
      } }] },
      { ...bounded, specifications: [{ ...spec, range: { minimum: spec.range.minimum! } }] },
      { ...bounded, specifications: [spec, spec] },
      { ...bounded, specifications: [] },
      undated,
      { ...bounded, specifications: [{ id: "unknown", kind: "unresolved", provenance: { kind: "authored" } }] },
    ];
    const render = (items: Doc<"moments">[], endEntityId = "end") => {
      queryState.pages = [
        { results: [], status: "Exhausted" },
        { results: [{ constraintId: "constraint", startEntityId: "start", endEntityId,
          durationEntityId: "missing", provenance: { kind: "authored" } }], status: "Exhausted" },
      ];
      return renderToStaticMarkup(
        <DurationManager project={project} timeline={timeline} moments={items} momentStatus="Exhausted" />,
      );
    };
    for (const variant of variants) {
      expect(render([variant, moments[1]!])).not.toContain("Authored-input elapsed-day envelope");
    }
    expect(render([bounded, moments[1]!], "start")).not.toContain("Authored-input elapsed-day envelope");
    expect(render([bounded])).not.toContain("Authored-input elapsed-day envelope");
  });

  it("reports invalid authored envelope dates and empty date ranges", () => {
    const render = (minimum: string, maximum: string, inclusive = true) => {
      const bounded: Doc<"moments"> = {
        ...moments[0]!,
        specifications: [{
          id: "window", kind: "bounded", provenance: { kind: "authored" },
          range: {
            minimum: { kind: "value", value: minimum, inclusive },
            maximum: { kind: "value", value: maximum, inclusive },
          },
        }],
      };
      queryState.pages = [
        { results: [], status: "Exhausted" },
        { results: [{ constraintId: "constraint", startEntityId: "start", endEntityId: "end",
          durationEntityId: "missing", provenance: { kind: "authored" } }], status: "Exhausted" },
      ];
      return renderToStaticMarkup(
        <DurationManager project={project} timeline={timeline} moments={[bounded, moments[1]!]}
          momentStatus="Exhausted" />,
      );
    };
    for (const invalid of ["", "2020-02-30", "not-a-date"]) {
      const markup = render(invalid, "2020-03-01");
      expect(markup).toContain("Cannot calculate authored-input elapsed-day envelope:");
      expect(markup).not.toContain("Authored-input elapsed-day envelope (start to end):");
    }
    expect(render("2020-02-29", "2020-02-29", false)).toContain(
      "a date range is empty or cannot be represented.",
    );
    expect(render("2020-03-01", "2020-02-28")).toContain(
      "a date range is empty or cannot be represented.",
    );
  });

  it("does not derive elapsed days when either authored exact endpoint is unavailable", () => {
    const duration = {
      _id: "duration",
      entityId: "duration-domain",
      name: "One day",
      components: [{ unit: "days", value: 1 }],
      provenance: { kind: "authored" },
    };
    queryState.pages = [
      { results: [duration], status: "Exhausted" },
      { results: [{
        constraintId: "constraint",
        startEntityId: "start",
        endEntityId: "end",
        durationEntityId: "duration-domain",
        provenance: { kind: "authored" },
      }], status: "Exhausted" },
    ];
    const undatedStart = { ...moments[0]! };
    const undatedEnd = { ...moments[1]! };
    delete undatedStart.date;
    delete undatedEnd.date;

    for (const items of [
      [undatedStart, moments[1]!],
      [moments[0]!, undatedEnd],
    ]) {
      const markup = renderToStaticMarkup(
        <DurationManager project={project} timeline={timeline}
          moments={items} momentStatus="Exhausted" />,
      );
      expect(markup).not.toContain("Derived signed elapsed calendar days");
    }
  });

  it("keeps invalid authored dates within the relationship error convention", () => {
    const duration = {
      _id: "duration",
      entityId: "duration-domain",
      name: "One day",
      components: [{ unit: "days", value: 1 }],
      provenance: { kind: "authored" },
    };
    queryState.pages = [
      { results: [duration], status: "Exhausted" },
      { results: [{
        constraintId: "constraint",
        startEntityId: "start",
        endEntityId: "end",
        durationEntityId: "duration-domain",
        provenance: { kind: "authored" },
      }], status: "Exhausted" },
    ];
    const markup = renderToStaticMarkup(
      <DurationManager project={project} timeline={timeline}
        moments={[{ ...moments[0]!, date: "not-a-date" }, moments[1]!]}
        momentStatus="Exhausted" />,
    );

    expect(markup).toContain("Cannot calculate relationship:");
    expect(markup).toContain("Cannot calculate elapsed calendar days:");
    expect(markup).not.toContain("Derived signed elapsed calendar days");

    queryState.pages = [
      { results: [{ ...duration, components: undefined, unresolved: true }], status: "Exhausted" },
      { results: [{
        constraintId: "constraint",
        startEntityId: "start",
        endEntityId: "end",
        durationEntityId: "duration-domain",
        provenance: { kind: "authored" },
      }], status: "Exhausted" },
    ];
    const unresolvedMarkup = renderToStaticMarkup(
      <DurationManager project={project} timeline={timeline}
        moments={[{ ...moments[0]!, date: "not-a-date" }, moments[1]!]}
        momentStatus="Exhausted" />,
    );
    expect(unresolvedMarkup).toContain("Cannot calculate elapsed calendar days:");
    expect(unresolvedMarkup).not.toContain("Derived signed elapsed calendar days");
  });

  it("uses only a single exact authored Moment specification as an elapsed-day endpoint", () => {
    const duration = {
      _id: "duration",
      entityId: "duration-domain",
      name: "One day",
      components: [{ unit: "days", value: 1 }],
      provenance: { kind: "authored" },
    };
    queryState.pages = [
      { results: [duration], status: "Exhausted" },
      { results: [{
        constraintId: "constraint",
        startEntityId: "start",
        endEntityId: "end",
        durationEntityId: "duration-domain",
        provenance: { kind: "authored" },
      }], status: "Exhausted" },
    ];
    const startWithoutDate = { ...moments[0]! };
    const endWithoutDate = { ...moments[1]! };
    delete startWithoutDate.date;
    delete endWithoutDate.date;
    const exactSpecifications: Doc<"moments">[] = [
      {
        ...startWithoutDate,
        specifications: [{
          id: "start-exact",
          kind: "exact",
          value: "2020-02-28",
          provenance: { kind: "authored" },
        }],
      },
      {
        ...endWithoutDate,
        specifications: [{
          id: "end-exact",
          kind: "exact",
          value: "2020-03-01",
          provenance: { kind: "authored" },
        }],
      },
    ];
    const markup = renderToStaticMarkup(
      <DurationManager project={project} timeline={timeline}
        moments={exactSpecifications} momentStatus="Exhausted" />,
    );
    expect(markup).toContain(
      "Derived signed elapsed calendar days (start to end): +2 days.",
    );
    expect(markup).toContain("This relationship conflicts: expected 2020-02-29.");

    queryState.pages = [
      { results: [duration], status: "Exhausted" },
      { results: [{
        constraintId: "constraint",
        startEntityId: "start",
        endEntityId: "end",
        durationEntityId: "duration-domain",
        provenance: { kind: "authored" },
      }], status: "Exhausted" },
    ];
    const multipleSpecifications: Doc<"moments">[] = [
      exactSpecifications[0]!,
      {
        ...exactSpecifications[1]!,
        specifications: [
          exactSpecifications[1]!.specifications![0]!,
          {
            id: "end-conflict",
            kind: "exact",
            value: "2020-03-02",
            provenance: { kind: "authored" },
          },
        ],
      },
    ];
    const unavailableMarkup = renderToStaticMarkup(
      <DurationManager project={project} timeline={timeline}
        moments={multipleSpecifications} momentStatus="Exhausted" />,
    );
    expect(unavailableMarkup).not.toContain("Derived signed elapsed calendar days");
  });

  it("distinguishes unloaded references from missing ones", () => {
    queryState.pages = [
      { results: [], status: "CanLoadMore" },
      {
        results: [{
          constraintId: "constraint",
          startEntityId: "missing-start",
          endEntityId: "end",
          durationEntityId: "missing-duration",
        }],
        status: "Exhausted",
      },
    ];
    const markup = renderToStaticMarkup(
      <DurationManager project={project} timeline={timeline}
        moments={moments} momentStatus="CanLoadMore" />,
    );
    expect(markup).toContain("Moment not loaded");
    expect(markup).toContain("Duration not loaded");
    expect(markup).toContain('value="missing-start"');
    expect(markup).toContain('value="missing-duration"');
    expect(markup).toContain(
      "Load all Moments, Durations, and duration relationships to calculate complete diagnostics.",
    );
    expect(markup).not.toContain("Missing Moment");
    expect(markup).not.toContain("Missing Duration");

    queryState.pages = [
      { results: [], status: "Exhausted" },
      {
        results: [{
          constraintId: "constraint",
          startEntityId: "missing-start",
          endEntityId: "end",
          durationEntityId: "missing-duration",
        }],
        status: "Exhausted",
      },
    ];
    const completeMarkup = renderToStaticMarkup(
      <DurationManager project={project} timeline={timeline}
        moments={moments} momentStatus="Exhausted" />,
    );
    expect(completeMarkup).toContain("Missing Moment");
    expect(completeMarkup).toContain("Missing Duration");
    expect(completeMarkup).toContain(
      "Cannot calculate relationship because a referenced item is missing.",
    );
  });

  it("distinguishes empty paginated lists from active loading", () => {
    queryState.pages = [
      { results: [], status: "CanLoadMore" },
      { results: [], status: "CanLoadMore" },
    ];
    const markup = renderToStaticMarkup(
      <DurationManager
        project={project}
        timeline={timeline}
        moments={[]}
        momentStatus="CanLoadMore"
      />,
    );

    expect(markup).toContain(
      "More Durations are available. Load the next page to review them.",
    );
    expect(markup).toContain(
      "More duration relationships are available. Load the next page to review them.",
    );
    expect(markup).not.toContain("Loading Durations...");
    expect(markup).not.toContain("Loading duration relationships...");
    expect(markup).not.toContain("No Durations yet.");
    expect(markup).not.toContain("No duration relationships yet.");

    for (const status of ["LoadingFirstPage", "LoadingMore"]) {
      queryState.pages = [
        { results: [], status },
        { results: [], status },
      ];
      const loadingMarkup = renderToStaticMarkup(
        <DurationManager
          project={project}
          timeline={timeline}
          moments={[]}
          momentStatus={status}
        />,
      );
      expect(loadingMarkup).toContain("Loading Durations...");
      expect(loadingMarkup).toContain("Loading duration relationships...");
    }
  });

  it("defers diagnostics until every paginated list is exhausted", () => {
    queryState.pages = [
      {
        results: [{
          _id: "duration",
          entityId: "duration-domain",
          name: "One day",
          components: [{ unit: "days", value: 1 }],
          provenance: { kind: "authored" },
        }],
        status: "Exhausted",
      },
      {
        results: [{
          constraintId: "constraint",
          startEntityId: "start",
          endEntityId: "end",
          durationEntityId: "duration-domain",
          provenance: { kind: "authored" },
        }],
        status: "CanLoadMore",
      },
    ];
    const markup = renderToStaticMarkup(
      <DurationManager
        project={project}
        timeline={timeline}
        moments={moments}
        momentStatus="Exhausted"
      />,
    );

    expect(markup).toContain(
      "Load all Moments, Durations, and duration relationships to calculate complete diagnostics.",
    );
    expect(markup).not.toContain("This relationship is consistent:");
    expect(markup).not.toContain("This relationship conflicts:");
  });

  it("reports duration arithmetic outside the supported date range", () => {
    queryState.pages = [
      {
        results: [{
          _id: "duration",
          entityId: "duration-domain",
          name: "Too many days",
          components: [{ unit: "days", value: Number.MAX_SAFE_INTEGER }],
          provenance: { kind: "authored" },
        }],
        status: "Exhausted",
      },
      {
        results: [{
          constraintId: "constraint",
          startEntityId: "start",
          endEntityId: "end",
          durationEntityId: "duration-domain",
          provenance: { kind: "authored" },
        }],
        status: "Exhausted",
      },
    ];
    const markup = renderToStaticMarkup(
      <DurationManager
        project={project}
        timeline={timeline}
        moments={moments}
        momentStatus="Exhausted"
      />,
    );

    expect(markup).toContain("Cannot calculate relationship:");
    expect(markup).toMatch(/out of range|exceed|too large|too high/i);
  });

  it("creates and edits ordered bounds without using exact mutations", async () => {
    const createBounded = vi.fn().mockResolvedValue(undefined);
    const updateBounded = vi.fn().mockResolvedValue(undefined);
    const exactCreate = vi.fn();
    const exactUpdate = vi.fn();
    queryState.mutations = {
      "durations:createBounded": createBounded,
      "durations:updateBounded": updateBounded,
      "durations:create": exactCreate,
      "durations:update": exactUpdate,
    };
    const existing = {
      _id: "bounded",
      entityId: "bounded-domain",
      name: "Bounded",
      bounds: {
        maximum: { expression: { components: [{ unit: "months", value: 2 }] }, inclusive: false },
      },
      provenance: { kind: "authored" },
    };
    queryState.manual = true;
    const render = () => {
      queryState.hookIndex = 0;
      queryState.pages = [
        { results: [existing], status: "Exhausted" },
        { results: [], status: "Exhausted" },
      ];
      return DurationManager({ project, timeline, moments, momentStatus: "Exhausted" });
    };
    let tree = render();
    change(control(tree, "Duration name"), "Window");
    change(control(tree, "Duration type"), "bounded");
    tree = render();
    change(control(tree, "Minimum bound"), true);
    tree = render();
    change(control(tree, "Minimum component 1 unit"), "months");
    tree = render();
    click(button(tree, "Add minimum component"));
    tree = render();
    change(control(tree, "Minimum component 2 value"), 3);
    tree = render();
    change(control(tree, "Minimum boundary"), "exclusive");
    tree = render();
    change(control(tree, "Maximum bound"), true);
    tree = render();
    change(control(tree, "Maximum component 1 value"), 40);
    tree = render();
    submitContaining(tree, "Create Duration");
    expect(createBounded).toHaveBeenCalledWith({
      projectId: project._id, timelineId: timeline._id, name: "Window",
      bounds: {
        minimum: { expression: { components: [
          { unit: "months", value: 1 }, { unit: "days", value: 3 },
        ] }, inclusive: false },
        maximum: { expression: { components: [{ unit: "days", value: 40 }] }, inclusive: true },
      },
    });
    await Promise.resolve();
    await Promise.resolve();
    tree = render();
    change(control(tree, "Maximum component 1 value for Bounded"), 4);
    tree = render();
    change(control(tree, "Maximum boundary for Bounded"), "inclusive");
    tree = render();
    submitContaining(tree, "Update Bounded");
    expect(updateBounded).toHaveBeenCalledWith({
      projectId: project._id, timelineId: timeline._id, durationId: "bounded",
      name: "Bounded",
      bounds: { maximum: { expression: { components: [{ unit: "months", value: 4 }] }, inclusive: true } },
    });
    expect(exactCreate).not.toHaveBeenCalled();
    expect(exactUpdate).not.toHaveBeenCalled();
    await Promise.resolve();
    await Promise.resolve();
    queryState.manual = false;
  });

  it("converts saved expressions explicitly and blocks conversion with unsaved edits", async () => {
    const convert = vi.fn().mockResolvedValue(undefined);
    queryState.mutations = { "durations:convert": convert };
    queryState.manual = true;
    const expression = [{ unit: "months", value: 1 }, { unit: "days", value: 2 }];
    const existing = {
      _id: "exact", entityId: "exact", name: "Exact", components: expression,
      provenance: { kind: "authored" },
    };
    const bounded = {
      _id: "bounded", entityId: "bounded", name: "Bounded",
      bounds: {
        minimum: { expression: { components: expression }, inclusive: false },
      },
      provenance: { kind: "authored" },
    };
    const render = () => {
      queryState.hookIndex = 0;
      queryState.pages = [
        { results: [existing, bounded], status: "Exhausted" },
        { results: [], status: "Exhausted" },
      ];
      return DurationManager({ project, timeline, moments, momentStatus: "Exhausted" });
    };
    let tree = render();
    change(control(tree, "Duration name for Exact"), "Draft");
    tree = render();
    expect(button(tree, "Convert to bounded using saved expression").props.disabled).toBe(true);
    click(button(tree, "Convert to exact using saved minimum"));
    expect(convert).toHaveBeenCalledWith({
      projectId: project._id, timelineId: timeline._id, durationId: "bounded",
      specification: { kind: "exact", components: expression },
    });
    await vi.waitFor(() => {
      tree = render();
      expect(button(tree, "Convert to exact using saved minimum").props.disabled).toBe(false);
    });
    click(button(tree, "Convert Bounded to unresolved"));
    expect(convert).toHaveBeenLastCalledWith({
      projectId: project._id, timelineId: timeline._id, durationId: "bounded",
      specification: { kind: "unresolved" },
    });
    await vi.waitFor(() => {
      tree = render();
      expect(button(tree, "Convert Bounded to unresolved").props.disabled).toBe(false);
    });
    expect(text(tree)).toContain("endpoint inclusivity is discarded");
    queryState.hooks = [];
    tree = render();
    click(button(tree, "Convert to bounded using saved expression"));
    expect(convert).toHaveBeenCalledWith({
      projectId: project._id, timelineId: timeline._id, durationId: "exact",
      specification: { kind: "bounded", bounds: {
        minimum: { expression: { components: expression }, inclusive: true },
        maximum: { expression: { components: expression }, inclusive: true },
      } },
    });
    await vi.waitFor(() => {
      tree = render();
      expect(button(tree, "Convert to bounded using saved expression").props.disabled).toBe(false);
    });
    queryState.manual = false;
  });

  it("validates missing bounds and reports mutation errors while preserving drafts", async () => {
    const createBounded = vi.fn().mockRejectedValue(new Error("Cannot save"));
    queryState.mutations = { "durations:createBounded": createBounded };
    queryState.manual = true;
    const render = () => {
      queryState.hookIndex = 0;
      queryState.pages = [];
      return DurationManager({ project, timeline, moments, momentStatus: "Exhausted" });
    };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    let tree = render();
    change(control(tree, "Duration name"), "Window");
    change(control(tree, "Duration type"), "bounded");
    tree = render();
    submitContaining(tree, "Create Duration");
    await Promise.resolve();
    await Promise.resolve();
    tree = render();
    expect(text(tree)).toContain("Add at least one minimum or maximum bound.");
    expect(createBounded).not.toHaveBeenCalled();
    change(control(tree, "Maximum bound"), true);
    tree = render();
    change(control(tree, "Maximum component 1 value"), Number.MAX_SAFE_INTEGER + 1);
    tree = render();
    submitContaining(tree, "Create Duration");
    await Promise.resolve();
    await Promise.resolve();
    tree = render();
    expect(text(tree)).toContain("Bound components must contain safe integers.");
    expect(createBounded).not.toHaveBeenCalled();
    change(control(tree, "Maximum component 1 value"), 2);
    tree = render();
    submitContaining(tree, "Create Duration");
    tree = render();
    expect(button(tree, "Create Duration").props.disabled).toBe(true);
    await vi.waitFor(() => {
      tree = render();
      expect(text(tree)).toContain("Cannot save");
    });
    expect(control(tree, "Duration name").props.value).toBe("Window");
    expect(control(tree, "Maximum bound").props.checked).toBe(true);
    expect(button(tree, "Create Duration").props.disabled).toBe(false);
    log.mockRestore();
    queryState.manual = false;
  });

  it("renders bounded relationship diagnostics and endpoint editors", () => {
    const pages = [
      { results: [{
        _id: "duration", entityId: "duration-domain", name: "Window",
        bounds: {
          minimum: { expression: { components: [{ unit: "days", value: 30 }] }, inclusive: true },
          maximum: { expression: { components: [{ unit: "months", value: 1 }, { unit: "days", value: 1 }] }, inclusive: false },
        },
        provenance: { kind: "authored" },
      }], status: "Exhausted" },
      { results: [{
        constraintId: "constraint", startEntityId: "start", endEntityId: "end",
        durationEntityId: "duration-domain", provenance: { kind: "authored" },
      }], status: "Exhausted" },
    ];
    const render = (items: Doc<"moments">[], conditional = false) => {
      queryState.pages = [...pages];
      return renderToStaticMarkup(
        <DurationManager project={project} timeline={timeline} moments={items} momentStatus="Exhausted"
          momentResolutions={conditional
            ? new Map([["start", { state: "derived", date: "2020-01-30", conditional: true }]])
            : undefined} />,
      );
    };
    const conflict = render(moments);
    expect(conflict).toContain("Minimum component 1 value for Window");
    expect(conflict).toContain("Maximum component 2 unit for Window");
    expect(conflict).toContain("Maximum boundary for Window");
    expect(conflict).toContain("At least 30 days; Less than 1 month, then 1 day");
    expect(conflict).toContain("This relationship conflicts: expected on or after 2020-02-29 and before 2020-03-01.");
    expect(render([moments[0]!, { ...moments[1]!, date: "2020-02-29" }]))
      .toContain("This relationship is consistent:");
    const { date, ...undated } = moments[1]!;
    expect(date).toBe("2020-03-01");
    expect(render([moments[0]!, undated])).toContain("This relationship has a derived end range:");
    expect(render([moments[0]!, undated], true))
      .toContain("This relationship has a conditionally derived end range:");
  });

  it("creates and renames unresolved Durations and reports unresolved relationships", async () => {
    const createUnresolved = vi.fn().mockResolvedValue(undefined);
    const updateUnresolved = vi.fn().mockResolvedValue(undefined);
    queryState.mutations = {
      "durations:createUnresolved": createUnresolved,
      "durations:updateUnresolved": updateUnresolved,
    };
    const unresolved = {
      _id: "unknown", entityId: "unknown", name: "Unknown", unresolved: true,
      provenance: { kind: "authored" },
    };
    queryState.manual = true;
    const render = () => {
      queryState.hookIndex = 0;
      queryState.pages = [
        { results: [unresolved], status: "Exhausted" },
        { results: [{
          constraintId: "edge", startEntityId: "start", endEntityId: "end",
          durationEntityId: "unknown", provenance: { kind: "authored" },
        }], status: "Exhausted" },
      ];
      return DurationManager({ project, timeline, moments, momentStatus: "Exhausted" });
    };
    let tree = render();
    expect(text(tree)).toContain("This relationship is unresolved because the Duration is unresolved.");
    change(control(tree, "Duration name"), "New unknown");
    change(control(tree, "Duration type"), "unresolved");
    tree = render();
    expect(text(tree)).toContain("No calendar value is specified yet.");
    submitContaining(tree, "Create Duration");
    expect(createUnresolved).toHaveBeenCalledWith({
      projectId: project._id, timelineId: timeline._id, name: "New unknown",
    });

    await vi.waitFor(() => expect(button(render(), "Create Duration").props.disabled).toBe(false));
    tree = render();
    change(control(tree, "Duration name for Unknown"), "Renamed");
    tree = render();
    expect(control(tree, "Convert Unknown to").props.disabled).toBe(true);
    submitContaining(tree, "Update Unknown");
    expect(updateUnresolved).toHaveBeenCalledWith({
      projectId: project._id, timelineId: timeline._id, durationId: "unknown", name: "Renamed",
    });
    await vi.waitFor(() => expect(control(render(), "Convert Unknown to").props.disabled).toBe(false));
  });

  it("projects unresolved duration relationships without inventing an anchor", () => {
    const { date, assertionId, ...end } = moments[1]!;
    expect(date).toBeDefined();
    expect(assertionId).toBeDefined();
    const duration: Doc<"durations"> = {
      _id: "unknown" as Id<"durations">, _creationTime: 1, ownerId: project.ownerId,
      projectId: project._id, timelineId: timeline._id, entityId: "unknown",
      name: "Unknown", unresolved: true, provenance: { kind: "authored" }, createdAt: 1, updatedAt: 1,
    };
    const edge: Doc<"durationConstraints"> = {
      _id: "edge" as Id<"durationConstraints">, _creationTime: 1, ownerId: project.ownerId,
      projectId: project._id, timelineId: timeline._id, constraintId: "edge",
      startEntityId: "start", endEntityId: "end", durationEntityId: "unknown",
      provenance: { kind: "authored" }, createdAt: 1, updatedAt: 1,
    };
    const result = projectTimeline([
      moments[0]!,
      { ...end, specifications: [{ kind: "unresolved", id: "end-spec", provenance: { kind: "authored" } }] },
    ], [], [duration], [edge]);
    expect(result.status).toBe("unresolved");
    expect(result.labels.has("end")).toBe(false);
  });

  it("converts unresolved Durations only using entered values and keeps drafts on errors", async () => {
    const convert = vi.fn().mockRejectedValueOnce(new Error("Cannot convert")).mockResolvedValue(undefined);
    queryState.mutations = { "durations:convert": convert };
    queryState.manual = true;
    const render = () => {
      queryState.hookIndex = 0;
      queryState.pages = [
        { results: [
          { _id: "unknown", entityId: "unknown", name: "Unknown", unresolved: true, provenance: { kind: "authored" } },
          { _id: "exact", entityId: "exact", name: "Exact", components: [{ unit: "days", value: 3 }], provenance: { kind: "authored" } },
        ], status: "Exhausted" },
        { results: [], status: "Exhausted" },
      ];
      return DurationManager({ project, timeline, moments, momentStatus: "Exhausted" });
    };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    let tree = render();
    change(control(tree, "Convert Unknown to"), "exact");
    tree = render();
    expect(control(tree, "Conversion component 1 value for Unknown").props.value).toBe("");
    submitContaining(tree, "Convert unresolved Unknown");
    await vi.waitFor(() => expect(text(render())).toContain("Enter safe integer values for all components."));
    expect(convert).not.toHaveBeenCalled();
    tree = render();
    change(control(tree, "Conversion component 1 value for Unknown"), 7);
    tree = render();
    change(control(tree, "Conversion component 1 unit for Unknown"), "weeks");
    tree = render();
    submitContaining(tree, "Convert unresolved Unknown");
    expect(button(render(), "Convert unresolved Unknown").props.disabled).toBe(true);
    await vi.waitFor(() => expect(text(render())).toContain("Cannot convert"));
    expect(control(render(), "Conversion component 1 value for Unknown").props.value).toBe(7);
    submitContaining(render(), "Convert unresolved Unknown");
    expect(convert).toHaveBeenLastCalledWith({
      projectId: project._id, timelineId: timeline._id, durationId: "unknown",
      specification: { kind: "exact", components: [{ unit: "weeks", value: 7 }] },
    });
    await vi.waitFor(() => expect(control(render(), "Convert Unknown to").props.value).toBe(""));
    tree = render();
    change(control(tree, "Convert Unknown to"), "bounded");
    tree = render();
    change(control(tree, "Minimum bound for conversion of Unknown"), true);
    tree = render();
    expect(control(tree, "Minimum component 1 value for conversion of Unknown").props.value).toBe("");
    change(control(tree, "Minimum component 1 value for conversion of Unknown"), 5);
    tree = render();
    submitContaining(tree, "Convert unresolved Unknown");
    expect(convert).toHaveBeenLastCalledWith({
      projectId: project._id, timelineId: timeline._id, durationId: "unknown",
      specification: { kind: "bounded", bounds: {
        minimum: { expression: { components: [{ unit: "days", value: 5 }] }, inclusive: true },
      } },
    });
    await vi.waitFor(() => expect(control(render(), "Convert Unknown to").props.value).toBe(""));
    tree = render();
    change(control(tree, "Duration name for Exact"), "Draft");
    expect(button(render(), "Convert Exact to unresolved").props.disabled).toBe(true);
    queryState.hooks = [];
    click(button(render(), "Convert Exact to unresolved"));
    expect(convert).toHaveBeenLastCalledWith({
      projectId: project._id, timelineId: timeline._id, durationId: "exact",
      specification: { kind: "unresolved" },
    });
    await vi.waitFor(() => expect(button(render(), "Convert Exact to unresolved").props.disabled).toBe(false));
    log.mockRestore();
  });
});
