import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Doc, Id } from "../../../convex/_generated/dataModel";
import { DurationManager } from "./DurationManager";

const queryState = vi.hoisted(() => ({
  pages: [] as { results: unknown[]; status: string }[],
}));

vi.mock("convex/react", () => ({
  useMutation: () => vi.fn(),
  usePaginatedQuery: () => ({
    ...(queryState.pages.shift() ?? { results: [], status: "Exhausted" }),
    loadMore: vi.fn(),
  }),
}));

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
    expect(markup).toContain('aria-label="Update Month and day"');
    expect(markup).toContain('aria-label="Add component to Month and day"');
    expect(markup).toContain(
      "Edit start Moment for relationship constraint",
    );
    expect(markup).toContain(
      "Edit Duration for relationship constraint",
    );
    expect(markup).toContain(
      "Edit end Moment for relationship constraint",
    );
    expect(markup).toContain(">Update relationship</button>");
    expect(markup).toContain(
      'aria-label="Delete duration relationship constraint"',
    );
    expect(markup).toContain(
      "This relationship is consistent: expected 2020-03-01.",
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
    const unresolvedMarkup = renderToStaticMarkup(
      <DurationManager project={project} timeline={timeline}
        moments={[moments[0]!, undated]} momentStatus="Exhausted" />,
    );
    expect(unresolvedMarkup).toContain(
      "This relationship is unresolved until both Moments have exact dates.",
    );
    expect(unresolvedMarkup).not.toContain("This relationship conflicts");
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
});
