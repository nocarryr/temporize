import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Doc, Id } from "../../../convex/_generated/dataModel";
import App, { MomentManager, TimelineManager } from "./App";

vi.mock("./DurationManager", () => ({
  DurationManager: () => null,
}));

const queryState = vi.hoisted(() => ({
  results: [] as Array<Record<string, unknown>>,
  status: "Exhausted",
  pages: [] as Array<{
    results: Array<Record<string, unknown>>;
    status: string;
  }>,
}));

vi.mock("@convex-dev/auth/react", () => ({
  useAuthActions: () => ({ signOut: vi.fn() }),
}));

vi.mock("@convex-dev/auth/methods/username-password/react", () => ({
  useSignInWithUsernamePassword: () => ({
    pending: false,
    signIn: vi.fn(),
  }),
  useSignUpWithUsernamePassword: () => ({
    pending: false,
    signUp: vi.fn(),
  }),
}));

vi.mock("convex/react", () => ({
  Authenticated: ({ children }: { children: ReactNode }) => children,
  AuthLoading: () => null,
  Unauthenticated: () => null,
  useConvex: () => ({ query: vi.fn() }),
  useMutation: () => vi.fn(),
  usePaginatedQuery: () => {
    const page = queryState.pages.shift();
    return {
      results: page?.results ?? queryState.results,
      status: page?.status ?? queryState.status,
      loadMore: vi.fn(),
    };
  },
}));

describe("App", () => {
  beforeEach(() => {
    queryState.results = [];
    queryState.status = "Exhausted";
    queryState.pages = [];
  });

  it("renders the signed-in project workspace", () => {
    queryState.results = [
      {
        _id: "project-1",
        _creationTime: 1,
        ownerId: "user-1",
        name: "A project",
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const markup = renderToStaticMarkup(<App />);

    expect(markup).toContain("<h1>Temporize</h1>");
    expect(markup).toContain("Your projects");
    expect(markup).toContain('aria-label="Open A project"');
    expect(markup).toContain("Rename A project");
    expect(markup).toContain("Import project JSON");
  });

  it("renders accessible timeline management controls", () => {
    queryState.results = [
      {
        _id: "timeline-1",
        _creationTime: 2,
        ownerId: "user-1",
        projectId: "project-1",
        name: "Main timeline",
        createdAt: 2,
        updatedAt: 2,
      },
    ];
    const project: Doc<"projects"> = {
      _id: "project-1" as Id<"projects">,
      _creationTime: 1,
      ownerId: "user-1" as Id<"users">,
      name: "A project",
      createdAt: 1,
      updatedAt: 1,
    };

    const markup = renderToStaticMarkup(
      <TimelineManager project={project} onBack={vi.fn()} />,
    );

    expect(markup).toContain("Back to projects");
    expect(markup).toContain("Export project JSON");
    expect(markup).toContain("Create timeline");
    expect(markup).toContain("Timeline name");
    expect(markup).toContain("Rename Main timeline");
    expect(markup).toContain('aria-label="Rename Main timeline"');
    expect(markup).toContain('aria-label="Open Main timeline"');
    expect(markup).toContain('aria-label="Delete Main timeline"');
    expect(markup).toContain("Delete");
  });

  it("renders chronological exact-date moment controls", () => {
    const moments = [
      {
        _id: "moment-later",
        _creationTime: 3,
        ownerId: "user-1",
        projectId: "project-1",
        timelineId: "timeline-1",
        entityId: "entity-later",
        assertionId: "assertion-later",
        name: "Later",
        date: "2025-02-01",
        createdAt: 3,
        updatedAt: 3,
      },
      {
        _id: "moment-earlier",
        _creationTime: 4,
        ownerId: "user-1",
        projectId: "project-1",
        timelineId: "timeline-1",
        entityId: "entity-earlier",
        assertionId: "assertion-earlier",
        name: "Earlier",
        date: "2024-02-01",
        createdAt: 4,
        updatedAt: 4,
      },
    ];
    queryState.pages = [
      { results: moments, status: "Exhausted" },
      {
        results: [
          {
            _id: "constraint-1",
            _creationTime: 5,
            ownerId: "user-1",
            projectId: "project-1",
            timelineId: "timeline-1",
            constraintId: "constraint-domain-1",
            subjectEntityId: "entity-earlier",
            relation: "after",
            referenceEntityId: "entity-later",
            createdAt: 5,
            updatedAt: 5,
          },
        ],
        status: "Exhausted",
      },
    ];
    const project = projectFixture();
    const timeline = timelineFixture(project);

    const markup = renderToStaticMarkup(
      <MomentManager
        project={project}
        timeline={timeline}
        onBack={vi.fn()}
      />,
    );

    expect(markup).toContain("Back to timelines");
    expect(markup).toContain("Moment label");
    expect(markup).toContain("Exact date");
    expect(markup).toContain("Timeline");
    expect(markup).toContain('aria-label="Moments in chronological order"');
    expect(markup).toContain('aria-label="Select Earlier, 2024-02-01"');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain("Moment relationships");
    expect(markup).toContain("Earlier is after Later");
    expect(markup).toContain("The order-only temporal assertions are contradictory.");
    expect(markup).toContain("Update relationship between Earlier and Later");
    expect(markup).toContain('aria-label="Update Earlier"');
    expect(markup).toContain('aria-label="Delete Earlier"');
    expect(markup.indexOf("Earlier")).toBeLessThan(markup.indexOf("Later"));
    expect(markup).toContain('dateTime="2024-02-01"');
  });

  it("does not present partial pages as complete constraint analysis", () => {
    queryState.pages = [
      { results: [], status: "CanLoadMore" },
      { results: [], status: "Exhausted" },
    ];
    const project = projectFixture();
    const timeline: Doc<"timelines"> = {
      _id: "timeline-1" as Id<"timelines">,
      _creationTime: 2,
      ownerId: "user-1" as Id<"users">,
      projectId: project._id,
      name: "Main timeline",
      createdAt: 2,
      updatedAt: 2,
    };

    const markup = renderToStaticMarkup(
      <MomentManager
        project={project}
        timeline={timeline}
        onBack={vi.fn()}
      />,
    );

    expect(markup).toContain(
      "Load all moments and order-only relationships to calculate order-only diagnostics.",
    );
    expect(markup).not.toContain(
      "All order-only relationships are consistent with the exact dates.",
    );
  });

  it("shows unresolved and bounded Moments without replacing their assertions", () => {
    const project = projectFixture();
    const timeline = timelineFixture(project);
    const base = {
      _creationTime: 3, ownerId: "user-1", projectId: project._id,
      timelineId: timeline._id, createdAt: 3, updatedAt: 3,
    };
    queryState.pages = [{
      status: "Exhausted",
      results: [{
        ...base, _id: "unknown", entityId: "unknown", name: "Unknown",
        specifications: [{ kind: "unresolved", id: "unknown-spec", provenance: { kind: "authored" } }],
      }, {
        ...base, _id: "bounded", entityId: "bounded", name: "Bounded",
        specifications: [{
          kind: "bounded", id: "bound", provenance: { kind: "authored" },
          range: { minimum: { kind: "value", value: "2024-01-01", inclusive: true } },
        }],
      }],
    }, { results: [], status: "Exhausted" }];
    const markup = renderToStaticMarkup(
      <MomentManager project={project} timeline={timeline} onBack={vi.fn()} />,
    );
    expect(markup).toContain('aria-label="Select Unknown, unresolved"');
    expect(markup).toContain('aria-label="Select Bounded, bounded"');
    expect(markup).toMatch(/id="moment-date-bounded"[^>]*disabled/);
    expect(markup).toContain("On or after 2024-01-01");
    expect(markup).toContain("Exact date (optional)");
    expect(markup).toContain("Convert assertion to");
    expect(markup).toContain("Choose a conversion");
    expect(markup).toContain("This removes its bounds and references.");
  });

  it("offers a bound editor for each existing assertion and preserves unloaded references", () => {
    const project = projectFixture();
    const timeline = timelineFixture(project);
    queryState.pages = [{
      status: "CanLoadMore",
      results: [{
        _id: "moment", _creationTime: 3, ownerId: "user-1",
        projectId: project._id, timelineId: timeline._id, createdAt: 3, updatedAt: 3,
        entityId: "entity", name: "Event",
        specifications: [
          { kind: "unresolved", id: "one", provenance: { kind: "authored" } },
          {
            kind: "bounded", id: "two", provenance: { kind: "authored" },
            range: {
              minimum: {
                kind: "reference", reference: { kind: "moment", id: "unloaded" }, inclusive: false,
              },
            },
          },
        ],
      }],
    }, { results: [], status: "Exhausted" }];
    const markup = renderToStaticMarkup(
      <MomentManager project={project} timeline={timeline} onBack={vi.fn()} />,
    );
    expect(markup).toContain("Assertion 1: Unresolved");
    expect(markup).toContain("Assertion 2:");
    expect(markup).toContain("Moment choices may be incomplete");
    expect(markup).toContain('value="unloaded" selected=""');
    expect(markup).toContain("Moment not loaded or unavailable (unloaded)");
    expect(markup).toContain('<option value="exclusive" selected="">Exclusive</option>');
    expect(markup).toContain("Minimum type");
    expect(markup).toContain("Maximum type");
    expect(markup).not.toContain("These assertions are read-only here.");
    expect(markup).not.toContain("Convert assertion to");
  });

  it("labels relationship endpoints outside the loaded Moment pages accurately", () => {
    const project = projectFixture();
    const timeline = timelineFixture(project);
    queryState.pages = [
      {
        results: [
          {
            _id: "moment-loaded",
            _creationTime: 1,
            ownerId: "user-1",
            projectId: project._id,
            timelineId: timeline._id,
            entityId: "entity-loaded",
            assertionId: "assertion-loaded",
            name: "Loaded Moment",
            date: "2024-01-01",
            createdAt: 1,
            updatedAt: 1,
          },
        ],
        status: "CanLoadMore",
      },
      {
        results: [
          {
            _id: "constraint-unloaded-endpoint",
            _creationTime: 2,
            ownerId: "user-1",
            projectId: project._id,
            timelineId: timeline._id,
            constraintId: "constraint-domain-id",
            subjectEntityId: "entity-not-loaded",
            relation: "before",
            referenceEntityId: "entity-loaded",
            provenance: { kind: "authored" },
            createdAt: 2,
            updatedAt: 2,
          },
        ],
        status: "Exhausted",
      },
    ];

    const markup = renderToStaticMarkup(
      <MomentManager
        project={project}
        timeline={timeline}
        onBack={vi.fn()}
      />,
    );

    expect(markup).toContain("Moment not loaded");
    expect(markup).not.toContain("Missing Moment");
  });

  it("shows a loading state instead of an empty timeline while the first page loads", () => {
    const project = projectFixture();
    const timeline = timelineFixture(project);
    queryState.pages = [
      { results: [], status: "LoadingFirstPage" },
      { results: [], status: "Exhausted" },
    ];

    const markup = renderToStaticMarkup(
      <MomentManager
        project={project}
        timeline={timeline}
        onBack={vi.fn()}
      />,
    );

    expect(markup).toContain("Loading timeline moments...");
    expect(markup).not.toContain("Add Moments to see the timeline.");
  });
});

function projectFixture(): Doc<"projects"> {
  return {
    _id: "project-1" as Id<"projects">,
    _creationTime: 1,
    ownerId: "user-1" as Id<"users">,
    name: "A project",
    createdAt: 1,
    updatedAt: 1,
  };
}

function timelineFixture(project: Doc<"projects">): Doc<"timelines"> {
  return {
    _id: "timeline-1" as Id<"timelines">,
    _creationTime: 2,
    ownerId: project.ownerId,
    projectId: project._id,
    name: "Main timeline",
    createdAt: 2,
    updatedAt: 2,
  };
}
