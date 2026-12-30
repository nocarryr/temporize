// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCanonicalTemporalModel } from "@temporize/engine";
import type { Doc } from "../../../convex/_generated/dataModel";
import type { WorkspaceSelection } from "./workspaceModel";
import {
  WorkspaceItemDetail,
  type WorkspaceItemDetailProps,
} from "./WorkspaceItemDetail";

const moments = [
  {
    _creationTime: 1,
    ownerId: "user",
    projectId: "project",
    timelineId: "timeline",
    createdAt: 1,
    updatedAt: 1,
    _id: "owner",
    entityId: "owner",
    name: "Owner",
    specifications: [{
      kind: "bounded",
      id: "owner-bound",
      range: {
        minimum: {
          kind: "reference",
          reference: { kind: "moment", id: "anchor" },
          inclusive: true,
          offset: {
            kind: "exact",
            expression: { components: [{ unit: "days", value: 3 }] },
            provenance: { kind: "authored" },
          },
        },
      },
      provenance: { kind: "authored", source: "family record" },
    }],
  },
  {
    _creationTime: 1,
    ownerId: "user",
    projectId: "project",
    timelineId: "timeline",
    createdAt: 1,
    updatedAt: 1,
    _id: "anchor",
    entityId: "anchor",
    name: "Anchor",
    assertionId: "legacy-assertion",
    date: "1999-12-31",
    provenanceSource: "old archive",
  },
] as unknown as Doc<"moments">[];

const duration = {
  _creationTime: 1,
  ownerId: "user",
  projectId: "project",
  timelineId: "timeline",
  createdAt: 1,
  updatedAt: 1,
  _id: "duration-doc",
  entityId: "duration",
  name: "One day",
  components: [{ unit: "days", value: 1 }],
  provenance: { kind: "authored", source: "calendar rule" },
} as Doc<"durations">;

const order = {
  _creationTime: 1,
  ownerId: "user",
  projectId: "project",
  timelineId: "timeline",
  createdAt: 1,
  updatedAt: 1,
  _id: "order-doc",
  constraintId: "order",
  subjectEntityId: "owner",
  referenceEntityId: "anchor",
  relation: "after",
  provenance: { kind: "authored", source: "memo" },
} as Doc<"momentConstraints">;

const relationship = {
  _creationTime: 1,
  ownerId: "user",
  projectId: "project",
  timelineId: "timeline",
  createdAt: 1,
  updatedAt: 1,
  _id: "relationship-doc",
  constraintId: "relationship",
  startEntityId: "anchor",
  durationEntityId: "duration",
  endEntityId: "owner",
  provenance: { kind: "authored", source: "ledger" },
} as Doc<"durationConstraints">;

function props(
  selection: WorkspaceSelection,
  overrides: Partial<WorkspaceItemDetailProps> = {},
): WorkspaceItemDetailProps {
  const merged = {
    selection,
    moments,
    orders: [order],
    durations: [duration],
    durationConstraints: [relationship],
    momentStatus: "Exhausted",
    orderStatus: "Exhausted",
    durationStatus: "Exhausted",
    durationConstraintStatus: "Exhausted",
    momentResolutions: new Map([
      ["owner", { state: "derived", date: "2000-01-01" }],
      ["anchor", { state: "specified", date: "1999-12-31" }],
    ]),
    onSelect: vi.fn(),
  };
  Object.assign(merged, overrides);
  if ("model" in overrides) return merged as WorkspaceItemDetailProps;
  return {
    ...merged,
    model: buildCanonicalTemporalModel({
      moments: merged.moments,
      momentConstraints: merged.orders,
      durations: merged.durations,
      durationConstraints: merged.durationConstraints,
    }),
  } as WorkspaceItemDetailProps;
}

afterEach(cleanup);

describe("WorkspaceItemDetail", () => {
  it("keeps editing accessible and actionable with a decorative icon", () => {
    const onEdit = vi.fn();
    render(<WorkspaceItemDetail {...props(
      { kind: "duration", id: duration._id },
      { onEdit },
    )} />);
    const edit = screen.getByRole("button", { name: "Edit" });
    const icon = edit.querySelector("svg");

    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(icon?.getAttribute("data-icon")).toBe("inline-start");
    fireEvent.click(edit);
    expect(onEdit).toHaveBeenCalledOnce();
  });

  it("limits recovery references to the Duration's workspace and withholds them while loading", () => {
    const foreign = {
      ...relationship,
      _id: "foreign" as Doc<"durationConstraints">["_id"],
      timelineId: "other" as Doc<"timelines">["_id"],
      constraintId: "foreign",
    };
    const selection = { kind: "duration" as const, id: duration._id };
    const view = render(<WorkspaceItemDetail {...props(selection, {
      model: undefined,
      durationConstraints: [relationship, foreign],
      durationConstraintStatus: "CanLoadMore",
    })} />);
    expect(screen.queryByText(/saved references, not interpreted relationships/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Duration relationship \(relationship\)/ })).toBeNull();

    view.rerender(<WorkspaceItemDetail {...props(selection, {
      model: undefined,
      durationConstraints: [relationship, foreign],
      recoveryReferencesAvailable: true,
    })} />);
    expect(screen.getByRole("button", { name: "Duration relationship (relationship)" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /foreign/ })).toBeNull();
  });

  it("shows Moment provenance, resolution, and every loaded forward and reverse relationship", () => {
    const onSelect = vi.fn();
    render(<WorkspaceItemDetail {...props({ kind: "moment", id: moments[0]!._id }, { onSelect })} />);

    expect(screen.getByText(/Derived, 2000-01-01/)).toBeTruthy();
    expect(document.body.textContent).not.toContain("Conditionally");
    expect(screen.getByText(/source: family record/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Anchor" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "View minimum reference bound" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Owner is after Anchor.*subject/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Anchor \+ One day = Owner/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Minimum reference bound on Owner.*bound owner/ }))
      .toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Anchor" }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "moment", id: "anchor" });
    fireEvent.click(screen.getByRole("button", { name: "View minimum reference bound" }));
    expect(onSelect).toHaveBeenCalledWith({
      kind: "bound",
      momentId: "owner",
      assertionId: "owner-bound",
      side: "minimum",
    });
    expect(document.body.textContent).not.toContain("anchor");
    expect(document.body.textContent).not.toContain("owner-bound");
  });

  it("supports legacy exact-date Moments without dropping provenance", () => {
    render(<WorkspaceItemDetail {...props({ kind: "moment", id: moments[1]!._id })} />);

    expect(screen.getByText("Exact date: 1999-12-31.")).toBeTruthy();
    expect(screen.getByText(/source: old archive/)).toBeTruthy();
  });

  it("surfaces authored Moment specification conversion errors", () => {
    const malformed = {
      ...moments[0]!,
      specifications: [{
        kind: "bounded",
        id: "malformed-bound",
        range: {},
        provenance: { kind: "authored" },
      }],
    } as Doc<"moments">;

    render(
      <WorkspaceItemDetail
        {...props(
          { kind: "moment", id: malformed._id },
          { moments: [malformed], model: undefined },
        )}
      />,
    );

    expect(screen.getByRole("alert").textContent).toContain(
      "Bounded Moment specification has no endpoints.",
    );
  });

  it("renders all relationship kinds with selectable participants", () => {
    const onSelect = vi.fn();
    const view = render(
      <WorkspaceItemDetail {...props({ kind: "order", id: order._id }, { onSelect })} />,
    );
    expect(screen.getByRole("button", { name: "Owner" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Owner" }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "moment", id: "owner" });

    view.rerender(
      <WorkspaceItemDetail
        {...props({ kind: "duration-relationship", id: relationship._id }, { onSelect })}
      />,
    );
    const fields = screen.getByText("Start Moment").parentElement?.parentElement;
    expect(fields?.tagName).toBe("DL");
    expect(Array.from(fields?.querySelectorAll("dt") ?? []).map((term) => term.textContent))
      .toEqual(["Start Moment", "Duration", "End Moment"]);
    expect(screen.getByText("Start Moment").nextElementSibling?.contains(
      screen.getByRole("button", { name: "Anchor" }),
    )).toBe(true);
    expect(screen.getByRole("button", { name: "One day" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "One day" }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "duration", id: "duration-doc" });

    view.rerender(
      <WorkspaceItemDetail
        {...props({
          kind: "bound",
          momentId: moments[0]!._id,
          assertionId: "owner-bound",
          side: "minimum",
        }, { onSelect })}
      />,
    );
    expect(screen.getByRole("button", { name: "Owner" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Anchor" })).toBeTruthy();
    expect(screen.getByText(/on or after/)).toBeTruthy();
    expect(screen.getByText(/by 3 days/)).toBeTruthy();
  });

  it("distinguishes canonical missing references from an unavailable model", () => {
    const orphan = {
      ...relationship,
      startEntityId: "not-present",
    };
    const view = render(
      <WorkspaceItemDetail
        {...props(
          { kind: "duration-relationship", id: orphan._id },
          { durationConstraints: [orphan] },
        )}
      />,
    );
    expect(within(screen.getByText("Start Moment").parentElement!).getByText("Missing Moment")).toBeTruthy();

    view.rerender(
      <WorkspaceItemDetail
        {...props(
          { kind: "duration-relationship", id: orphan._id },
          { durationConstraints: [orphan], momentStatus: "CanLoadMore", model: undefined },
        )}
      />,
    );
    expect(screen.getAllByText(/Relationship details are unavailable/).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toContain("Missing Moment");
  });

  it("withholds Moment relationship projections and bound access without a model", () => {
    render(
      <WorkspaceItemDetail
        {...props(
          { kind: "moment", id: moments[0]!._id },
          { model: undefined, momentStatus: "CanLoadMore" },
        )}
      />,
    );

    expect(screen.getByText("Calculated resolution is unavailable.")).toBeTruthy();
    expect(screen.getByText(/complete temporal model is loading or unavailable/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /View minimum reference bound/ })).toBeNull();
    expect(document.body.textContent).not.toContain("No relationship references this Moment");
    expect(document.body.textContent).not.toContain("Missing Moment");
  });

  it("does not rebuild relationship projections from partial document relations", () => {
    const canonical = props({ kind: "moment", id: moments[0]!._id }).model;
    const extra: Doc<"durationConstraints"> = {
      ...relationship,
      _id: "partial-only" as Doc<"durationConstraints">["_id"],
      constraintId: "partial-only",
    };
    render(
      <WorkspaceItemDetail
        {...props(
          { kind: "moment", id: moments[0]!._id },
          { durationConstraints: [relationship, extra], model: canonical },
        )}
      />,
    );

    expect(screen.getAllByRole("button", { name: /Anchor \+ One day = Owner/ })).toHaveLength(1);
    expect(document.body.textContent).not.toContain("partial-only");
  });

  it("shows evaluated Duration relationship conflicts in detail", () => {
    render(
      <WorkspaceItemDetail
        {...props(
          { kind: "duration-relationship", id: relationship._id },
          {
            moments: [{
              ...moments[0]!,
              specifications: [{
                kind: "exact",
                id: "owner-bound",
                value: "2000-01-02",
                provenance: { kind: "authored" },
              }],
            }, moments[1]!],
            momentResolutions: new Map([
              ["owner", { state: "specified", date: "2000-01-02" }],
              ["anchor", { state: "specified", date: "1999-12-31" }],
            ]),
          },
        )}
      />,
    );

    expect(screen.getByText(
      /relationship as a contradiction: expected end date 2000-01-01/,
    )).toBeTruthy();
    expect(screen.getByText(/Derived signed elapsed calendar days/)).toBeTruthy();
  });

  it("uses complete canonical reverse references instead of pagination status", () => {
    render(
      <WorkspaceItemDetail
        {...props(
          { kind: "duration", id: duration._id },
          { durationConstraintStatus: "CanLoadMore" },
        )}
      />,
    );

    expect(screen.getByRole("button", { name: /Anchor \+ One day = Owner/ })).toBeTruthy();
    expect(document.body.textContent).not.toContain("reverse-reference list is incomplete");
  });
});
