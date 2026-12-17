import { renderToStaticMarkup } from "react-dom/server";
import { getFunctionName } from "convex/server";
import { Children, isValidElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Doc, Id } from "../../../convex/_generated/dataModel";
import App, { MomentManager, TimelineManager } from "./App";
import { ConstraintMap } from "./ConstraintMap";

const queryState = vi.hoisted(() => ({
  results: [] as Array<Record<string, unknown>>,
  status: "Exhausted",
  calls: 0,
  pages: [] as Array<{
    results: Array<Record<string, unknown>>;
    status: string;
  }>,
  manualHooks: false,
  statefulHooks: false,
  hookValues: [] as unknown[],
  hookIndex: 0,
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>,
}));

vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>();
  return {
    ...react,
    useState: (initial: unknown) => {
      if (queryState.statefulHooks) {
        const index = queryState.hookIndex++;
        if (!(index in queryState.hookValues)) {
          queryState.hookValues[index] = typeof initial === "function" ? (initial as () => unknown)() : initial;
        }
        return [queryState.hookValues[index], (value: unknown) => {
          queryState.hookValues[index] = typeof value === "function"
            ? (value as (previous: unknown) => unknown)(queryState.hookValues[index]) : value;
        }];
      }
      return queryState.manualHooks
        ? [typeof initial === "function" ? (initial as () => unknown)() : initial, vi.fn()]
        : react.useState(initial);
    },
    useMemo: (factory: () => unknown, deps: unknown[]) => queryState.manualHooks || queryState.statefulHooks
      ? factory() : react.useMemo(factory, deps),
  };
});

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
  useMutation: (reference: Parameters<typeof getFunctionName>[0]) =>
    queryState.mutations[getFunctionName(reference)] ?? vi.fn(),
  usePaginatedQuery: () => {
    queryState.calls++;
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
    queryState.calls = 0;
    queryState.pages = [];
    queryState.manualHooks = false;
    queryState.statefulHooks = false;
    queryState.hookValues = [];
    queryState.hookIndex = 0;
    queryState.mutations = {};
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
    expect(markup).toContain('aria-label="Moments ordered by authored date"');
    expect(markup).toContain('aria-label="Select Earlier, Specified, 2024-02-01"');
    expect(markup).toContain('id="edit-moment-14-moment-earlier"');
    expect(markup).toContain('aria-label="Edit Moment Earlier"');
    expect(markup).toContain("Selected Moment: Earlier");
    expect(markup).toContain('aria-label="Edit selected Moment Earlier"');
    expect(markup).toContain('href="#edit-moment-14-moment-earlier"');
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

  it("orders, displays, and preserves a single exact authored specification without a legacy date", () => {
    const project = projectFixture();
    const timeline = timelineFixture(project);
    const base = {
      _creationTime: 3, ownerId: "user-1", projectId: project._id,
      timelineId: timeline._id, createdAt: 3, updatedAt: 3,
    };
    queryState.pages = [{
      status: "Exhausted",
      results: [{
        ...base, _id: "later", entityId: "later", name: "Later",
        assertionId: "later-assertion", date: "2024-02-01",
      }, {
        ...base, _id: "modern", entityId: "modern", name: "Modern",
        specifications: [{
          kind: "exact", id: "modern-date", value: "2024-01-01",
          provenance: { kind: "authored" },
        }],
      }],
    }, { results: [], status: "Exhausted" }];
    const markup = renderToStaticMarkup(
      <MomentManager project={project} timeline={timeline} onBack={vi.fn()} />,
    );
    expect(markup).toContain('aria-label="Select Modern, Specified, 2024-01-01"');
    expect(markup.indexOf('aria-label="Select Modern')).toBeLessThan(
      markup.indexOf('aria-label="Select Later'),
    );
    expect(markup).toMatch(/id="moment-date-modern"[^>]*value="2024-01-01"/);
    expect(markup).not.toContain("Calculated date: 2024-01-01");
  });

  it("submits a single exact specification's date when updating its Moment", () => {
    const project = projectFixture();
    const timeline = timelineFixture(project);
    queryState.manualHooks = true;
    queryState.mutations["moments:update"] = vi.fn().mockResolvedValue(null);
    queryState.pages = [{
      status: "Exhausted",
      results: [{
        _id: "modern", _creationTime: 3, ownerId: "user-1",
        projectId: project._id, timelineId: timeline._id, createdAt: 3, updatedAt: 3,
        entityId: "modern", name: "Modern",
        specifications: [{
          kind: "exact", id: "modern-date", value: "2024-01-01",
          provenance: { kind: "authored" },
        }],
      }],
    }, { results: [], status: "Exhausted" }];
    const tree = MomentManager({ project, timeline, onBack: vi.fn() });
    function findForm(node: ReactNode): { onSubmit: (event: unknown) => void } | undefined {
      for (const child of Children.toArray(node)) {
        if (!isValidElement<{ children?: ReactNode; onSubmit?: (event: unknown) => void }>(child)) continue;
        if (child.type === "form" && child.props.onSubmit !== undefined &&
            renderToStaticMarkup(child).includes("Update Modern")) {
          return { onSubmit: child.props.onSubmit };
        }
        const found = findForm(child.props.children);
        if (found) return found;
      }
      return undefined;
    }
    const form = findForm(tree);
    expect(form).toBeDefined();
    form?.onSubmit({ preventDefault() {} });
    expect(queryState.mutations["moments:update"]).toHaveBeenCalledWith({
      projectId: project._id, timelineId: timeline._id, momentId: "modern",
      name: "Modern", date: "2024-01-01",
    });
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
    expect(markup).toContain('aria-label="Select Bounded, Specified, Conditional Calculated feasible range: on or after 2024-01-01"');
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
    expect(markup).toContain("Authored specification 1: Unresolved");
    expect(markup).toContain("Authored specification 2:");
    expect(markup).toContain(
      "Derived dates are calculated from the dependency graph and remain separate from this specification.",
    );
    expect(markup).toContain("Moment choices may be incomplete");
    expect(markup).toContain('value="unloaded" selected=""');
    expect(markup).toContain("Moment not loaded or unavailable (unloaded)");
    expect(markup).toContain('<option value="moment-exclusive" selected="">After Moment</option>');
    expect(markup).toContain('<option value="none" selected="">No maximum</option>');
    expect(markup).toContain("Minimum condition");
    expect(markup).toContain("Maximum condition");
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

  it("shows connected calendar dates and bounded Duration ranges on selectable markers", () => {
    const project = projectFixture();
    const timeline = timelineFixture(project);
    const { moments, durations, edges } = projectionFixtures(project, timeline);
    queryState.pages = [
      { results: moments, status: "Exhausted" },
      { results: [], status: "Exhausted" },
      { results: durations, status: "Exhausted" },
      { results: edges, status: "Exhausted" },
    ];
    const markup = renderToStaticMarkup(
      <MomentManager project={project} timeline={timeline} onBack={vi.fn()} />,
    );
    expect(markup).toContain('aria-label="Select End, Conditionally derived, 2020-02-29"');
    expect(markup).toContain("Calculated feasible range: on or after 2020-02-05; before 2020-02-10");
    expect(markup).toContain('aria-describedby="projection-range"');
    expect(markup).toContain('aria-label="Select Start, Specified, 2020-01-31" aria-pressed="true"');
    expect(markup).toContain("moment-item-selected");
    expect(markup).toContain("Spacing is for readability, not elapsed-time scale.");
    expect(markup).toContain('aria-label="Select Range, Conditionally derived, Conditional Calculated feasible range: on or after 2020-02-05; before 2020-02-10"');
  });

  it("distinguishes authored and inferred ranges from unresolved Moments", () => {
    const project = projectFixture();
    const timeline = timelineFixture(project);
    const { moments, durations, edges } = projectionFixtures(project, timeline);
    const provenance = { kind: "authored" };
    moments.push({
      ...moments[2]!, _id: "authored", entityId: "authored", name: "Authored",
      specifications: [{ kind: "bounded", id: "bound", provenance, range: {
        minimum: { kind: "value", value: "2020-02-01", inclusive: true },
        maximum: { kind: "value", value: "2020-02-20", inclusive: true },
      } }],
    } as typeof moments[number]);
    moments.push({ ...moments[2]!, _id: "unknown", entityId: "unknown", name: "Unknown" });
    queryState.pages = [
      { results: moments, status: "Exhausted" },
      { results: [], status: "Exhausted" },
      { results: durations, status: "Exhausted" },
      { results: edges, status: "Exhausted" },
    ];
    const markup = renderToStaticMarkup(
      <MomentManager project={project} timeline={timeline} onBack={vi.fn()} />,
    );
    expect(markup).toContain('aria-label="Select Authored, Specified, Conditional Calculated feasible range: on or after 2020-02-01; on or before 2020-02-20"');
    expect(markup).toContain('aria-label="Select Unknown, unresolved"');
    expect(markup).toContain("Conditional Calculated feasible range: on or after 2020-02-05; before 2020-02-10");
  });

  it("does not present missing or contradictory bounds as calculated ranges", () => {
    const project = projectFixture();
    const timeline = timelineFixture(project);
    const { moments } = projectionFixtures(project, timeline);
    const provenance = { kind: "authored" };
    const cases = [
      { kind: "bounded", id: "missing", provenance, range: {
        minimum: { kind: "reference", reference: { kind: "moment", id: "absent" }, inclusive: true },
      } },
      { kind: "bounded", id: "conflict", provenance, range: {
        minimum: { kind: "value", value: "2020-02-10", inclusive: true },
        maximum: { kind: "value", value: "2020-02-01", inclusive: true },
      } },
    ];
    for (const specification of cases) {
      queryState.pages = [
        { results: [{ ...moments[2], specifications: [specification] }], status: "Exhausted" },
        { results: [], status: "Exhausted" },
        { results: [], status: "Exhausted" },
        { results: [], status: "Exhausted" },
      ];
      const markup = renderToStaticMarkup(
        <MomentManager project={project} timeline={timeline} onBack={vi.fn()} />,
      );
      expect(markup).toContain("Unresolved");
      expect(markup).not.toContain("Calculated feasible range:");
    }
  });

  it("shows derived Moment dates and resolves duration relationships through the dependency graph", () => {
    const project = projectFixture();
    const timeline = timelineFixture(project);
    const base = {
      _creationTime: 1,
      ownerId: project.ownerId,
      projectId: project._id,
      timelineId: timeline._id,
      createdAt: 1,
      updatedAt: 1,
    };
    const provenance = { kind: "authored" };
    const moments = [
      {
        ...base, _id: "upload", entityId: "upload", name: "Upload to YouTube",
        specifications: [{
          kind: "exact", id: "upload-date", value: "2016-02-09", provenance,
        }],
      },
      ...[
        ["wake", "Wake up in hospital"],
        ["hospital", "Arrived in hospital"],
        ["release", "Captivity Release"],
        ["enter", "Captivity Enter"],
      ].map(([entityId, name]) => ({
        ...base,
        _id: entityId!,
        entityId: entityId!,
        name: name!,
        specifications: [{
          kind: "unresolved", id: `${entityId}-unknown`, provenance,
        }],
      })),
    ];
    const durations = [
      {
        ...base, _id: "captivity-duration", entityId: "captivity-duration",
        name: "Captivity",
        components: [
          { unit: "years", value: 7 },
          { unit: "months", value: 3 },
          { unit: "days", value: 11 },
        ],
        provenance,
      },
      {
        ...base, _id: "walking-duration", entityId: "walking-duration",
        name: "Walk to hospital", components: [{ unit: "days", value: 6 }], provenance,
      },
      {
        ...base, _id: "hospital-duration", entityId: "hospital-duration",
        name: "Was in hospital", components: [{ unit: "days", value: 3 }], provenance,
      },
      {
        ...base, _id: "story-duration", entityId: "story-duration",
        name: "Story", components: [{ unit: "weeks", value: 1 }], provenance,
      },
    ];
    const orderConstraints = [
      { constraintId: "upload-after-wake", subjectEntityId: "upload", relation: "after", referenceEntityId: "wake", provenance },
      { constraintId: "wake-after-hospital", subjectEntityId: "wake", relation: "after", referenceEntityId: "hospital", provenance },
      { constraintId: "hospital-after-release", subjectEntityId: "hospital", relation: "after", referenceEntityId: "release", provenance },
    ].map((constraint) => ({ ...base, ...constraint, _id: constraint.constraintId }));
    const durationConstraints = [
      { constraintId: "enter-release", startEntityId: "enter", endEntityId: "release", durationEntityId: "captivity-duration" },
      { constraintId: "release-hospital", startEntityId: "release", endEntityId: "hospital", durationEntityId: "walking-duration" },
      { constraintId: "hospital-wake", startEntityId: "hospital", endEntityId: "wake", durationEntityId: "hospital-duration" },
      { constraintId: "wake-upload", startEntityId: "wake", endEntityId: "upload", durationEntityId: "story-duration" },
    ].map((constraint) => ({
      ...base, ...constraint, _id: constraint.constraintId, provenance,
    }));
    queryState.pages = [
      { results: moments, status: "Exhausted" },
      { results: orderConstraints, status: "Exhausted" },
      { results: durations, status: "Exhausted" },
      { results: durationConstraints, status: "Exhausted" },
      { results: durations, status: "Exhausted" },
      { results: durationConstraints, status: "Exhausted" },
    ];

    const markup = renderToStaticMarkup(
      <MomentManager project={project} timeline={timeline} onBack={vi.fn()} />,
    );

    expect(markup).toContain('aria-label="Select Upload to YouTube, Specified, 2016-02-09"');
    expect(markup).toContain('aria-label="Select Wake up in hospital, Derived, 2016-02-02"');
    expect(markup).toContain('aria-label="Select Arrived in hospital, Derived, 2016-01-30"');
    expect(markup).toContain('aria-label="Select Captivity Release, Derived, 2016-01-24"');
    expect(markup).toContain('aria-label="Select Captivity Enter, Derived, 2008-10-13"');
    expect(markup).toContain(
      "This relationship is consistent with the resolved Moment dates: expected 2016-02-02.",
    );
    expect(markup).toContain(
      "This relationship is consistent with the resolved Moment dates: expected 2016-01-30.",
    );
    expect(markup).toContain(
      "This relationship is consistent with the resolved Moment dates: expected 2016-01-24.",
    );
    expect(markup).toContain(
      "This relationship is consistent with the resolved Moment dates: expected 2016-02-09.",
    );
    expect(markup).toContain("Authored specification 1: Unresolved");
  });

  it("shows calendar dates derived from an independently order-projected root", () => {
    const project = projectFixture();
    const timeline = timelineFixture(project);
    const base = { _creationTime: 1, ownerId: "user-1", projectId: project._id,
      timelineId: timeline._id, createdAt: 1, updatedAt: 1 };
    const provenance = { kind: "authored" };
    queryState.pages = [
      { status: "Exhausted", results: [
        { ...base, _id: "before", entityId: "before", name: "Before",
          assertionId: "before-date", date: "2020-01-30" },
        { ...base, _id: "after", entityId: "after", name: "After",
          assertionId: "after-date", date: "2020-02-01" },
        { ...base, _id: "root", entityId: "root", name: "Root", specifications: [] },
        { ...base, _id: "end", entityId: "end", name: "End", specifications: [] },
      ] },
      { status: "Exhausted", results: [
        { ...base, _id: "lower", constraintId: "lower", subjectEntityId: "root",
          referenceEntityId: "before", relation: "after", provenance },
        { ...base, _id: "upper", constraintId: "upper", subjectEntityId: "root",
          referenceEntityId: "after", relation: "before", provenance },
      ] },
      { status: "Exhausted", results: [
        { ...base, _id: "month", entityId: "month", name: "Month", provenance,
          components: [{ unit: "months", value: 1 }] },
      ] },
      { status: "Exhausted", results: [
        { ...base, _id: "edge", constraintId: "edge", startEntityId: "root",
          endEntityId: "end", durationEntityId: "month", provenance },
      ] },
    ];
    const markup = renderToStaticMarkup(
      <MomentManager project={project} timeline={timeline} onBack={vi.fn()} />,
    );
    expect(markup).toContain('aria-label="Select Root, Derived, 2020-01-31"');
    expect(markup).toContain('aria-label="Select End, Derived, 2020-02-29"');
    expect(markup).toContain("Calculated timeline uses all loaded assertions.");
  });

  it("integrates the constraint map with the workspace selection and editing forms", () => {
    const project = projectFixture();
    const timeline = timelineFixture(project);
    const { moments, durations, edges } = projectionFixtures(project, timeline);
    queryState.pages = [
      { results: moments, status: "Exhausted" },
      { results: [], status: "Exhausted" },
      { results: durations, status: "Exhausted" },
      { results: edges, status: "Exhausted" },
    ];
    const markup = renderToStaticMarkup(
      <MomentManager project={project} timeline={timeline} onBack={vi.fn()} />,
    );
    expect(markup).toContain('aria-pressed="true" aria-label="Select Moment Start"');
    expect(markup).toContain('aria-pressed="false" aria-label="Select Moment End"');
    expect(markup).toContain('aria-label="Select Start, Specified, 2020-01-31" aria-pressed="true"');
    expect(markup).toContain('aria-label="Update Start"');
    expect(markup).toContain("Duration: Month</span>");
  });

  it("connects typed relationship selection to loaded rail endpoints without replacing Moment selection", () => {
    const project = projectFixture();
    const timeline = timelineFixture(project);
    const { moments, durations, edges } = projectionFixtures(project, timeline);
    moments[1] = { ...moments[1]!, name: "Start" };
    const orders = [{
      _id: "edge-1", constraintId: "order-id", subjectEntityId: "end",
      referenceEntityId: "start", relation: "after", provenance: { kind: "authored" },
    }];
    queryState.statefulHooks = true;
    function render(status = "Exhausted", loadedOrders = orders, loadedMoments = moments,
      loadedEdges = edges, momentStatus = status) {
      queryState.hookIndex = 0;
      queryState.pages = [
        { results: loadedMoments, status: momentStatus },
        { results: loadedOrders, status },
        { results: durations, status },
        { results: loadedEdges, status },
      ];
      const tree = MomentManager({ project, timeline, onBack: vi.fn() });
      function findMap(node: ReactNode): React.ComponentProps<typeof ConstraintMap> | undefined {
        for (const child of Children.toArray(node)) {
          if (!isValidElement<{ children?: ReactNode }>(child)) continue;
          if (child.type === ConstraintMap) return child.props as React.ComponentProps<typeof ConstraintMap>;
          const found = findMap(child.props.children);
          if (found) return found;
        }
        return undefined;
      }
      const map = findMap(tree);
      expect(map).toBeDefined();
      queryState.statefulHooks = false;
      queryState.manualHooks = true;
      const markup = renderToStaticMarkup(tree);
      queryState.manualHooks = false;
      queryState.statefulHooks = true;
      return { markup, map: map!, tree };
    }

    let result = render();
    result.map.onSelectRelationship({ kind: "order", id: "edge-1" as Id<"momentConstraints"> });
    result = render();
    expect(result.markup).toContain("Selected Moment relationship.");
    expect(result.markup).toContain("Subject: Start (end); Reference: Start (start)");
    expect(result.markup).toContain("Selected relationship: Subject endpoint");
    expect(result.markup).toContain("Selected relationship: Reference endpoint");
    expect(result.markup).toContain('aria-describedby="relationship-endpoint-start"');
    expect(result.markup).toContain('aria-label="Select Start, Specified, 2020-01-31" aria-describedby="relationship-endpoint-start" aria-pressed="true"');
    expect(result.markup).toContain('href="#edit-order-6-edge-1"');
    expect(result.markup).toContain('aria-label="Edit selected Moment Start"');

    result.map.onSelectMoment("range");
    result.map.onSelectRelationship({ kind: "duration", id: "edge-1" as Id<"durationConstraints"> });
    result = render();
    expect(result.markup).toContain("Selected Duration relationship.");
    expect(result.markup).toContain("Selected relationship: Start endpoint");
    expect(result.markup).toContain("Selected relationship: End endpoint");
    expect(result.markup).not.toContain("Selected relationship: Subject endpoint");
    expect(result.markup).toContain("Selected Moment: Range");
    expect(result.markup).toContain('aria-label="Edit selected Moment Range"');
    expect(result.markup).toContain('href="#edit-duration-6-edge-1"');

    result = render("CanLoadMore", orders, [moments[0]!]);
    expect(result.markup).toContain("End: Moment not loaded (or missing) (end)");
    expect(result.markup).toContain("Selected relationship: Start endpoint");
    expect(result.markup).not.toContain("Selected relationship: End endpoint");
    result = render("Exhausted", orders, [moments[0]!]);
    expect(result.markup).toContain("End: Moment missing (end)");
    result = render("CanLoadMore");
    expect(result.markup).toContain("Selected relationship: End endpoint");
    result = render("CanLoadMore", orders, moments, []);
    expect(result.markup).toContain("is not loaded (or missing). No endpoints are highlighted.");
    expect(result.markup).toContain("Selected relationship unavailable");
    expect(result.markup).toContain("Only loaded relationships are available to select.");
    expect(result.markup).not.toContain("Selected relationship: Start endpoint");
    result = render("Exhausted", orders, moments, [
      { ...edges[0]!, endEntityId: "start" },
    ]);
    expect(result.markup).toContain("Selected relationship: Start and End endpoint");
    expect(result.markup).toContain("structural dependencies, not necessarily");

    result.map.onSelectRelationship({ kind: "order", id: "edge-1" as Id<"momentConstraints"> });
    result = render("CanLoadMore", []);
    expect(result.markup).toContain("is not loaded (or missing). No endpoints are highlighted.");
    expect(result.markup).not.toContain("Selected relationship: Subject endpoint");
    result = render("Exhausted", []);
    expect(result.markup).toContain("is missing. No endpoints are highlighted.");
    result.map.onSelectRelationship(null);
    result = render();
    expect(result.markup).not.toContain("Selected relationship:");
    expect(result.markup).not.toContain("Clear relationship selection");
    expect(result.markup).toContain("Selected Moment: Range");

    function findRelationshipSelect(node: ReactNode): { onChange: (event: unknown) => void } | undefined {
      for (const child of Children.toArray(node)) {
        if (!isValidElement<{ children?: ReactNode; onChange?: (event: unknown) => void }>(child)) continue;
        if (child.type === "label" && renderToStaticMarkup(child).includes("Timeline relationship")) {
          for (const nested of Children.toArray(child.props.children)) {
            if (isValidElement<{ onChange: (event: unknown) => void }>(nested) && nested.type === "select") {
              return nested.props;
            }
          }
        }
        const found = findRelationshipSelect(child.props.children);
        if (found) return found;
      }
      return undefined;
    }
    const select = findRelationshipSelect(result.tree);
    expect(select).toBeDefined();
    select?.onChange({ target: { value: JSON.stringify(["order", "edge-1"]) } });
    result = render();
    expect(result.markup).toContain("Selected Moment relationship.");
    expect(result.markup).toContain('aria-pressed="true" aria-label="Select Moment relationship Start (end) is after Start (start)');
    expect(result.markup).toContain("Selected relationship: Subject endpoint");
    findRelationshipSelect(result.tree)?.onChange({ target: { value: "" } });
    result = render();
    expect(result.markup).not.toContain("Selected Moment relationship.");

    const boundMoments = [...moments];
    boundMoments[1] = {
      ...moments[1],
      specifications: [{
        id: "edge-1", kind: "bounded", provenance: { kind: "authored" },
        range: {
          minimum: { kind: "reference", reference: { kind: "moment", id: "start" }, inclusive: true },
          maximum: { kind: "reference", reference: { kind: "moment", id: "range" }, inclusive: false },
        },
      }],
    } as typeof moments[number];
    result = render("Exhausted", orders, boundMoments);
    result.map.onSelectRelationship({
      kind: "bound", momentId: "end" as Id<"moments">, assertionId: "edge-1", side: "minimum",
    });
    result = render("Exhausted", orders, boundMoments);
    expect(result.markup).toContain("Selected minimum bound.");
    expect(result.markup).toContain("Bound owner: Start (end); Referenced Moment: Start (start)");
    expect(result.markup).toContain("Selected relationship: Bound owner endpoint");
    expect(result.markup).toContain("Selected relationship: Referenced Moment endpoint");
    expect(result.markup).toContain('aria-pressed="true" aria-label="Select minimum bound for Moment Start (end)"');
    expect(result.markup).toContain('aria-pressed="false" aria-label="Select maximum bound for Moment Start (end)"');
    expect(result.markup).toContain('href="#edit-bound-3-end-6-edge-1"');
    expect(result.markup).toContain("Selected Moment: Range");

    findRelationshipSelect(result.tree)?.onChange({
      target: { value: JSON.stringify(["bound", "end", "edge-1", "maximum"]) },
    });
    result = render("Exhausted", orders, boundMoments);
    expect(result.markup).toContain("Selected maximum bound.");
    expect(result.markup).toContain("Bound owner: Start (end); Referenced Moment: Range");
    expect(result.markup).toContain('aria-pressed="true" aria-label="Select maximum bound for Moment Start (end)"');
    expect(result.markup).toContain('aria-pressed="false" aria-label="Select minimum bound for Moment Start (end)"');
    expect(result.markup).toContain('aria-pressed="false" aria-label="Select Moment relationship Start (end) is after Start (start)');
    expect(result.markup).toContain('aria-pressed="false" aria-label="Select Duration relationship Start (start) + Month = Start (end)');

    const changedMoments = [...boundMoments];
    changedMoments[1] = {
      ...boundMoments[1],
      specifications: [{
        id: "edge-1", kind: "bounded", provenance: { kind: "authored" },
        range: { maximum: {
          kind: "reference", reference: { kind: "moment", id: "start" }, inclusive: true,
        } },
      }],
    } as typeof moments[number];
    result = render("Exhausted", orders, changedMoments);
    expect(result.markup).toContain("Bound owner: Start (end); Referenced Moment: Start (start)");
    expect(result.markup).toContain("Selected maximum bound.");

    result = render("Exhausted", orders, boundMoments.slice(0, 2), edges, "CanLoadMore");
    expect(result.markup).toContain("Only loaded relationships are available to select.");
    expect(result.markup).toContain("Referenced Moment: Moment not loaded (or missing) (range)");
    expect(result.markup).toContain("Selected relationship: Bound owner endpoint");
    expect(result.markup).not.toContain("Selected relationship: Referenced Moment endpoint");
    result = render("Exhausted", orders, boundMoments.slice(0, 2));
    expect(result.markup).toContain("Referenced Moment: Moment missing (range)");
    result = render("Exhausted", orders, [boundMoments[0]!], edges, "CanLoadMore");
    expect(result.markup).toContain("is not loaded (or missing). No endpoints are highlighted.");
    expect(result.markup).toContain("Selected relationship unavailable");
    result = render("Exhausted", orders, [boundMoments[0]!]);
    expect(result.markup).toContain("is missing. No endpoints are highlighted.");
    changedMoments[1] = {
      ...boundMoments[1],
      specifications: [{
        id: "edge-1", kind: "bounded", provenance: { kind: "authored" },
        range: { maximum: { kind: "value", value: "2025-01-01", inclusive: true } },
      }],
    } as typeof moments[number];
    result = render("Exhausted", orders, changedMoments);
    expect(result.markup).toContain("is missing or no longer a Moment-reference bound. No endpoints are highlighted.");
    result = render("Exhausted", orders, moments, edges, "CanLoadMore");
    expect(result.markup).toContain("is missing or no longer a Moment-reference bound. No endpoints are highlighted.");
    expect(result.markup).not.toContain("Selected relationship: Bound owner endpoint");
    findRelationshipSelect(result.tree)?.onChange({ target: { value: "" } });
    result = render("Exhausted", orders, boundMoments);
    expect(result.markup).not.toContain("Selected maximum bound:");
    expect(result.markup).toContain("Selected Moment: Range");
  });

  it("links each loaded relationship to its shared-page editor while more pages remain", () => {
    const project = projectFixture();
    const timeline = timelineFixture(project);
    const { moments, durations, edges } = projectionFixtures(project, timeline);
    moments[1] = {
      ...moments[1]!,
      specifications: [{
        id: "bound/1", kind: "bounded", provenance: { kind: "authored" },
        range: { minimum: { kind: "reference", reference: { kind: "moment", id: "start" }, inclusive: true } },
      }],
    } as typeof moments[number];
    const orders = [{
      _id: "order-2", constraintId: "order-2", subjectEntityId: "start",
      referenceEntityId: "end", relation: "before", provenance: { kind: "authored" },
    }];
    queryState.pages = [
      { results: moments, status: "CanLoadMore" },
      { results: orders, status: "CanLoadMore" },
      { results: durations, status: "CanLoadMore" },
      { results: edges, status: "CanLoadMore" },
    ];
    const markup = renderToStaticMarkup(
      <MomentManager project={project} timeline={timeline} onBack={vi.fn()} />,
    );
    expect(queryState.calls).toBe(4);
    for (const id of ["edit-order-7-order-2", "edit-duration-6-edge-2", "edit-bound-3-end-7-bound%2F1"]) {
      expect(markup).toContain(`href="#${encodeURIComponent(id)}"`);
      expect(markup).toContain(`id="${id}" tabindex="-1"`);
    }
    expect(markup).toContain("Load more duration relationships");
    expect(markup).toContain("Load more relationships");
  });

  it.each(["CanLoadMore", "LoadingMore", "LoadingFirstPage"])(
    "does not calculate while Duration pages are %s",
    (status) => {
      const project = projectFixture();
      const timeline = timelineFixture(project);
      const { moments, durations, edges } = projectionFixtures(project, timeline);
      for (const index of [0, 1, 2, 3]) {
        const pages = [moments, [], durations, edges].map((results) => ({
          results, status: "Exhausted",
        }));
        pages[index]!.status = status;
        queryState.pages = pages;
        const markup = renderToStaticMarkup(
          <MomentManager project={project} timeline={timeline} onBack={vi.fn()} />,
        );
        expect(markup).toContain("Calculated timeline unavailable until all");
        expect(markup).not.toContain("Calculated date: 2020-02-29");
        if (status === "CanLoadMore" && index === 2) {
          expect(markup).toContain("Load more Durations for timeline");
        }
        if (status === "CanLoadMore" && index === 3) {
          expect(markup).toContain("Load more Duration relationships for timeline");
        }
      }
    },
  );

  it("labels derived results conditional when the combined model is contradictory or unresolved", () => {
    const project = projectFixture();
    const timeline = timelineFixture(project);
    const { moments, durations, edges } = projectionFixtures(project, timeline);
    const base = { _id: "order", _creationTime: 1, ownerId: "user-1",
      projectId: project._id, timelineId: timeline._id, createdAt: 1, updatedAt: 1,
      constraintId: "order", subjectEntityId: "end", referenceEntityId: "start",
      provenance: { kind: "authored" } };
    for (const [relation, expected] of [["before", "contradictory"], ["after", "unresolved"]]) {
      const subjectEntityId = relation === "after" ? "range" : "end";
      queryState.pages = [
        { results: moments, status: "Exhausted" },
        { results: [{ ...base, relation, subjectEntityId }], status: "Exhausted" },
        { results: durations, status: "Exhausted" },
        { results: edges, status: "Exhausted" },
      ];
      const markup = renderToStaticMarkup(
        <MomentManager project={project} timeline={timeline} onBack={vi.fn()} />,
      );
      expect(markup).toContain(`Analysis is ${expected}; calculated results are conditional.`);
      expect(markup).toContain('aria-label="Select End, Conditionally derived, 2020-02-29"');
    }
  });

  it("converts literal dates and retains Moment references in bounded assertions", () => {
    const project = projectFixture();
    const timeline = timelineFixture(project);
    const { moments, durations, edges } = projectionFixtures(project, timeline);
    moments.push({
      ...moments[1]!, _id: "relative", entityId: "relative", name: "Relative",
      specifications: [{
        kind: "bounded", id: "relative-bound", provenance: { kind: "authored" },
        range: {
          minimum: { kind: "reference", reference: { kind: "moment", id: "end" }, inclusive: false },
          maximum: { kind: "value", value: "2020-03-05", inclusive: true },
        },
      }],
    } as typeof moments[number]);
    queryState.pages = [
      { results: moments, status: "Exhausted" },
      { results: [], status: "Exhausted" },
      { results: durations, status: "Exhausted" },
      { results: edges, status: "Exhausted" },
    ];
    const markup = renderToStaticMarkup(
      <MomentManager project={project} timeline={timeline} onBack={vi.fn()} />,
    );
    expect(markup).toContain("after 2020-02-29; on or before 2020-03-05");
    expect(markup).toContain("After Moment End; On or before 2020-03-05");
  });
});

function projectionFixtures(project: Doc<"projects">, timeline: Doc<"timelines">) {
  const base = { _creationTime: 1, ownerId: "user-1", projectId: project._id,
    timelineId: timeline._id, createdAt: 1, updatedAt: 1 };
  const provenance = { kind: "authored" };
  const moments = [
    { ...base, _id: "start", entityId: "start", name: "Start", date: "2020-01-31",
      assertionId: "start-date" },
    { ...base, _id: "end", entityId: "end", name: "End", specifications: [] },
    { ...base, _id: "range", entityId: "range", name: "Range", specifications: [] },
  ];
  const durations = [
    { ...base, _id: "month", entityId: "month", name: "Month", provenance,
      components: [{ unit: "months", value: 1 }] },
    { ...base, _id: "bounded", entityId: "bounded", name: "Bounded", provenance,
      bounds: {
        minimum: { expression: { components: [{ unit: "days", value: 5 }] }, inclusive: true },
        maximum: { expression: { components: [{ unit: "days", value: 10 }] }, inclusive: false },
      } },
  ];
  const edges = [
    { ...base, _id: "edge-1", constraintId: "edge-1", startEntityId: "start",
      endEntityId: "end", durationEntityId: "month", provenance },
    { ...base, _id: "edge-2", constraintId: "edge-2", startEntityId: "start",
      endEntityId: "range", durationEntityId: "bounded", provenance },
  ];
  return { moments, durations, edges };
}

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
