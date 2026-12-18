// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Doc } from "../../../convex/_generated/dataModel";
import { DurationWorkspaceEditor } from "./DurationWorkspaceEditor";

const mutations = vi.hoisted(() => ({
  values: {} as Record<string, ReturnType<typeof vi.fn>>,
}));

vi.mock("convex/react", () => ({
  useMutation: (reference: Parameters<typeof getFunctionName>[0]) =>
    mutations.values[getFunctionName(reference)] ?? vi.fn(),
}));

const project = { _id: "project" } as Doc<"projects">;
const timeline = { _id: "timeline" } as Doc<"timelines">;
const moments = [
  { _id: "moment-a", entityId: "a", name: "A" },
  { _id: "moment-b", entityId: "b", name: "B" },
] as Doc<"moments">[];

function duration(name: string) {
  return {
    _id: "duration-doc",
    entityId: "duration",
    name,
    unresolved: true,
    provenance: { kind: "authored" },
  } as Doc<"durations">;
}

function relationship(startEntityId = "a") {
  return {
    _id: "relationship-doc",
    constraintId: "relationship",
    startEntityId,
    endEntityId: "b",
    durationEntityId: "duration",
    provenance: { kind: "authored" },
  } as Doc<"durationConstraints">;
}

const baseProps = {
  project,
  timeline,
  moments,
  momentResolutions: undefined,
  momentStatus: "Exhausted" as const,
  durationStatus: "Exhausted" as const,
  relationshipStatus: "Exhausted" as const,
  onDeleted: vi.fn(),
  onDirtyChange: vi.fn(),
};

afterEach(() => {
  cleanup();
  mutations.values = {};
});

describe("DurationWorkspaceEditor draft reconciliation", () => {
  it("preserves a dirty Duration draft, then adopts a newer remote value when clean", async () => {
    let finishUpdate: (() => void) | undefined;
    const update = vi.fn(() => new Promise<void>((resolve) => {
      finishUpdate = resolve;
    }));
    mutations.values["durations:updateUnresolved"] = update;
    const oldDuration = duration("Old");
    const props = {
      ...baseProps,
      selection: { kind: "duration" as const, id: oldDuration._id },
      durations: [oldDuration],
      relationships: [],
    };
    const view = render(<DurationWorkspaceEditor {...props} />);

    fireEvent.change(screen.getByLabelText("Duration name"), {
      target: { value: "Draft" },
    });
    const remoteDuration = duration("Remote");
    view.rerender(
      <DurationWorkspaceEditor {...props} durations={[remoteDuration]} />,
    );
    expect(screen.getByLabelText("Duration name")).toHaveProperty("value", "Draft");

    fireEvent.change(screen.getByLabelText("Duration name"), {
      target: { value: "Old" },
    });
    await waitFor(() =>
      expect(screen.getByLabelText("Duration name")).toHaveProperty("value", "Remote"));

    fireEvent.change(screen.getByLabelText("Duration name"), {
      target: { value: "Saved" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(update).toHaveBeenCalledOnce());
    await act(async () => {
      finishUpdate?.();
      await Promise.resolve();
    });

    expect(screen.getByLabelText("Duration name")).toHaveProperty("value", "Saved");
    view.rerender(
      <DurationWorkspaceEditor
        {...props}
        durations={[duration("Saved")]}
      />,
    );
    expect(screen.getByLabelText("Duration name")).toHaveProperty("value", "Saved");
  });

  it("preserves a dirty relationship draft and adopts remote endpoints after revert", async () => {
    const oldRelationship = relationship();
    const props = {
      ...baseProps,
      selection: {
        kind: "duration-relationship" as const,
        id: oldRelationship._id,
      },
      durations: [duration("Duration")],
      relationships: [oldRelationship],
    };
    const view = render(<DurationWorkspaceEditor {...props} />);

    fireEvent.change(screen.getByLabelText("Start Moment"), {
      target: { value: "b" },
    });
    view.rerender(
      <DurationWorkspaceEditor
        {...props}
        relationships={[relationship("b")]}
      />,
    );
    expect(screen.getByLabelText("Start Moment")).toHaveProperty("value", "b");

    fireEvent.change(screen.getByLabelText("Start Moment"), {
      target: { value: "a" },
    });
    await waitFor(() =>
      expect(screen.getByLabelText("Start Moment")).toHaveProperty("value", "b"));
  });
});

describe("Duration relationship referenced name", () => {
  it.each([
    ["unresolved", { unresolved: true }],
    [
      "exact",
      { components: [{ unit: "days", value: 3 }] },
    ],
    [
      "bounded",
      { bounds: { minimum: { expression: { components: [{ unit: "days", value: 1 }] }, inclusive: true } } },
    ],
  ])("renames a referenced %s Duration without changing its specification", async (
    _kind, specification,
  ) => {
    const update = vi.fn().mockResolvedValue(undefined);
    const updateRelationship = vi.fn();
    mutations.values["durations:rename"] = update;
    mutations.values["durations:updateConstraint"] = updateRelationship;
    const selected = {
      ...duration("Original"),
      unresolved: undefined,
      ...specification,
    } as Doc<"durations">;
    const edge = relationship();
    render(
      <DurationWorkspaceEditor
        {...baseProps}
        selection={{ kind: "duration-relationship", id: edge._id }}
        durations={[selected]}
        relationships={[edge]}
      />,
    );

    fireEvent.change(screen.getByLabelText("Duration name"), {
      target: { value: "Renamed" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update Name" }));

    await waitFor(() => expect(update).toHaveBeenCalledOnce());
    expect(update).toHaveBeenCalledWith({
      projectId: project._id,
      timelineId: timeline._id,
      durationId: selected._id,
      name: "Renamed",
    });
    expect(updateRelationship).not.toHaveBeenCalled();
  });

  it("keeps the name draft independent of the relationship editor", () => {
    const onDirtyChange = vi.fn();
    const edge = relationship();
    const other = {
      ...duration("Other"),
      _id: "other-doc",
      entityId: "other",
    } as Doc<"durations">;
    const props = {
      ...baseProps,
      onDirtyChange,
      selection: { kind: "duration-relationship" as const, id: edge._id },
      durations: [duration("Original"), other],
      relationships: [edge],
    };
    render(<DurationWorkspaceEditor {...props} />);

    fireEvent.change(screen.getByLabelText("Duration name"), {
      target: { value: "Draft" },
    });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    fireEvent.change(screen.getByLabelText("Duration"), { target: { value: "other" } });
    expect(screen.getByLabelText("Duration name")).toHaveProperty("value", "Other");
  });

  it("reconciles a saved name and later remote updates", async () => {
    mutations.values["durations:rename"] = vi.fn().mockResolvedValue(undefined);
    const edge = relationship();
    const props = {
      ...baseProps,
      selection: { kind: "duration-relationship" as const, id: edge._id },
      durations: [duration("Original")],
      relationships: [edge],
    };
    const view = render(<DurationWorkspaceEditor {...props} />);
    fireEvent.change(screen.getByLabelText("Duration name"), {
      target: { value: "Renamed" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update Name" }));
    await waitFor(() => expect(mutations.values["durations:rename"]).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Update Name" })).toHaveProperty("disabled", false));
    expect(screen.getByLabelText("Duration name")).toHaveProperty("value", "Renamed");

    view.rerender(<DurationWorkspaceEditor {...props} durations={[duration("Renamed")]} />);
    expect(screen.getByRole("form", { name: /Edit Duration relationship/ }).textContent)
      .toContain("Renamed");
    view.rerender(<DurationWorkspaceEditor {...props} durations={[duration("Remote")]} />);
    await waitFor(() =>
      expect(screen.getByLabelText("Duration name")).toHaveProperty("value", "Remote"));
  });

  it("reports a failed rename and keeps the draft", async () => {
    mutations.values["durations:rename"] = vi.fn()
      .mockRejectedValue(new Error("Rename failed"));
    const edge = relationship();
    render(
      <DurationWorkspaceEditor
        {...baseProps}
        selection={{ kind: "duration-relationship", id: edge._id }}
        durations={[duration("Original")]}
        relationships={[edge]}
      />,
    );

    fireEvent.change(screen.getByLabelText("Duration name"), {
      target: { value: "Draft" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update Name" }));

    expect((await screen.findByRole("alert")).textContent).toContain("Rename failed");
    expect(screen.getByLabelText("Duration name")).toHaveProperty("value", "Draft");
  });
});

describe("DurationWorkspaceEditor duration bounds and conversion", () => {
  it("validates and saves ordered bounded Duration components", async () => {
    const updateBounded = vi.fn().mockResolvedValue(undefined);
    const updateExact = vi.fn();
    mutations.values["durations:updateBounded"] = updateBounded;
    mutations.values["durations:update"] = updateExact;
    const bounded = {
      _id: "bounded-duration",
      entityId: "bounded-duration",
      name: "Window",
      provenance: { kind: "authored" },
      bounds: {
        maximum: {
          expression: { components: [{ unit: "months", value: 2 }] },
          inclusive: false,
        },
      },
    } as Doc<"durations">;

    render(
      <DurationWorkspaceEditor
        {...baseProps}
        selection={{ kind: "duration", id: bounded._id }}
        durations={[bounded]}
        relationships={[]}
      />,
    );

    fireEvent.click(screen.getByLabelText("Maximum bound"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Add at least one minimum or maximum bound.",
    );
    expect(updateBounded).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText("Minimum bound"));
    fireEvent.change(screen.getByLabelText("Minimum component 1 value"), {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByLabelText("Minimum component 1 unit"), {
      target: { value: "months" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add minimum component" }));
    fireEvent.change(screen.getByLabelText("Minimum component 2 value"), {
      target: { value: "3" },
    });
    fireEvent.change(screen.getByLabelText("Minimum boundary"), {
      target: { value: "exclusive" },
    });
    fireEvent.click(screen.getByLabelText("Maximum bound"));
    fireEvent.change(screen.getByLabelText("Maximum component 1 value"), {
      target: { value: "40" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(updateBounded).toHaveBeenCalledOnce());
    expect(updateBounded).toHaveBeenCalledWith({
      projectId: project._id,
      timelineId: timeline._id,
      durationId: bounded._id,
      name: "Window",
      bounds: {
        minimum: {
          expression: {
            components: [
              { unit: "months", value: 1 },
              { unit: "days", value: 3 },
            ],
          },
          inclusive: false,
        },
        maximum: {
          expression: { components: [{ unit: "days", value: 40 }] },
          inclusive: true,
        },
      },
    });
    expect(updateExact).not.toHaveBeenCalled();
  });

  it("converts an exact Duration from its saved expression, not a pending draft", async () => {
    const convert = vi.fn().mockResolvedValue(undefined);
    mutations.values["durations:convert"] = convert;
    const components: NonNullable<Doc<"durations">["components"]> = [
      { unit: "months", value: 1 },
      { unit: "days", value: 2 },
    ];
    const exact = {
      _id: "exact-duration",
      entityId: "exact-duration",
      name: "Exact",
      provenance: { kind: "authored" },
      components,
    } as Doc<"durations">;

    render(
      <DurationWorkspaceEditor
        {...baseProps}
        selection={{ kind: "duration", id: exact._id }}
        durations={[exact]}
        relationships={[]}
      />,
    );
    fireEvent.click(screen.getByText("Convert Duration"));

    const convertButton = screen.getByRole("button", {
      name: "Convert to bounded using saved expression",
    });
    fireEvent.change(screen.getByLabelText("Duration name"), {
      target: { value: "Draft" },
    });
    expect(convertButton).toHaveProperty("disabled", true);

    fireEvent.change(screen.getByLabelText("Duration name"), {
      target: { value: "Exact" },
    });
    fireEvent.click(convertButton);

    await waitFor(() => expect(convert).toHaveBeenCalledOnce());
    expect(convert).toHaveBeenCalledWith({
      projectId: project._id,
      timelineId: timeline._id,
      durationId: exact._id,
      specification: {
        kind: "bounded",
        bounds: {
          minimum: { expression: { components }, inclusive: true },
          maximum: { expression: { components }, inclusive: true },
        },
      },
    });
  });

  it("keeps unresolved conversion entries when conversion fails", async () => {
    const convert = vi.fn()
      .mockRejectedValueOnce(new Error("Cannot convert"))
      .mockResolvedValueOnce(undefined);
    mutations.values["durations:convert"] = convert;
    const unresolved = duration("Unknown");

    render(
      <DurationWorkspaceEditor
        {...baseProps}
        selection={{ kind: "duration", id: unresolved._id }}
        durations={[unresolved]}
        relationships={[]}
      />,
    );
    fireEvent.click(screen.getByText("Convert Duration"));
    fireEvent.change(screen.getByLabelText("Convert to"), {
      target: { value: "exact" },
    });
    const convertButton = screen.getByRole("button", { name: "Convert" });
    const conversionForm = convertButton.closest("form");
    if (!conversionForm) throw new Error("Expected conversion form");

    fireEvent.submit(conversionForm);
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Duration components must contain safe integers.",
    );
    expect(convert).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Component 1 value"), {
      target: { value: "7" },
    });
    fireEvent.change(screen.getByLabelText("Component 1 unit"), {
      target: { value: "weeks" },
    });
    fireEvent.click(convertButton);
    expect(await screen.findByText("Cannot convert")).toBeTruthy();
    expect(screen.getByLabelText("Component 1 value")).toHaveProperty("value", "7");
    expect(screen.getByLabelText("Component 1 unit")).toHaveProperty("value", "weeks");

    fireEvent.click(convertButton);
    await waitFor(() => expect(convert).toHaveBeenCalledTimes(2));
    expect(convert).toHaveBeenLastCalledWith({
      projectId: project._id,
      timelineId: timeline._id,
      durationId: unresolved._id,
      specification: {
        kind: "exact",
        components: [{ unit: "weeks", value: 7 }],
      },
    });
    expect(screen.getByLabelText("Convert to")).toHaveProperty("value", "");
  });
});
