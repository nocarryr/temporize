// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import {
  buildCanonicalTemporalModel,
  type CanonicalTemporalModel,
} from "@temporize/engine";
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
  it("groups Save, Delete and Cancel for Durations and relationships", () => {
    const item = duration("Interval");
    const constraint = relationship();
    const onCancel = vi.fn();
    const view = render(<DurationWorkspaceEditor {...baseProps}
      selection={{ kind: "duration", id: item._id }}
      durations={[item]} relationships={[constraint]} onCancel={onCancel} />);
    const durationActions = screen.getByRole("button", { name: "Save" }).parentElement!;
    expect(within(durationActions).getAllByRole("button").map((button) =>
      button.textContent)).toEqual(["Save", "Cancel", "Delete"]);
    expect(within(durationActions).getByRole("button", { name: "Save" })
      .getAttribute("data-variant")).toBe("default");
    expect(within(durationActions).getByRole("button", { name: "Delete Interval" })).toBeTruthy();
    fireEvent.click(within(durationActions).getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledOnce();

    view.rerender(<DurationWorkspaceEditor {...baseProps}
      selection={{ kind: "duration-relationship", id: constraint._id }}
      durations={[item]} relationships={[constraint]} onCancel={onCancel} />);
    const relationshipActions = screen.getByRole("button", { name: "Save" }).parentElement!;
    expect(within(relationshipActions).getAllByRole("button").map((button) =>
      button.textContent)).toEqual(["Save", "Cancel", "Delete relationship"]);
    expect(within(relationshipActions).getByRole("button", { name: /Delete duration relationship/ })).toBeTruthy();
    expect(within(relationshipActions).getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(screen.getByText("End Moment = Start Moment + Duration")).toBeTruthy();
  });

  it("distinguishes the saved value from the draft and keeps ordered steps editable", () => {
    const item = {
      _id: "duration-doc",
      entityId: "duration",
      name: "Interval",
      provenance: { kind: "authored" },
      components: [{ unit: "days", value: 3 }],
    } as Doc<"durations">;
    render(<DurationWorkspaceEditor {...baseProps}
      selection={{ kind: "duration", id: item._id }}
      durations={[item]} relationships={[]} />);

    fireEvent.change(screen.getByLabelText("Duration step 1 value"), {
      target: { value: "5" },
    });
    expect(screen.getByText("Saved value: Exact: 3 days")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Remove step/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Add step" }));
    expect(screen.getByText("Step 1")).toBeTruthy();
    expect(screen.getByText("Step 2")).toBeTruthy();
    expect(screen.getByText("Steps are applied in order.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove step 1" }));
    expect(screen.getByLabelText("Duration step 1 value")).toHaveProperty("value", "1");
    expect(screen.queryByRole("button", { name: /Remove step/ })).toBeNull();
  });

  it("preserves a dirty Duration draft, then adopts a newer remote value when clean", async () => {
    let finishUpdate: (() => void) | undefined;
    const update = vi.fn(() => new Promise<void>((resolve) => {
      finishUpdate = resolve;
    }));
    mutations.values["durations:updateUnresolved"] = update;
    const oldDuration = duration("Old");
    const onSaved = vi.fn();
    const props = {
      ...baseProps,
      selection: { kind: "duration" as const, id: oldDuration._id },
      durations: [oldDuration],
      relationships: [],
      onSaved,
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
    expect(onSaved).not.toHaveBeenCalled();
    await act(async () => {
      finishUpdate?.();
      await Promise.resolve();
    });

    expect(onSaved).toHaveBeenCalledOnce();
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
    const updateRelationship = vi.fn().mockResolvedValue(undefined);
    mutations.values["durations:updateConstraint"] = updateRelationship;
    const oldRelationship = relationship();
    const onSaved = vi.fn();
    const props = {
      ...baseProps,
      selection: {
        kind: "duration-relationship" as const,
        id: oldRelationship._id,
      },
      durations: [duration("Duration")],
      relationships: [oldRelationship],
      onSaved,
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

    fireEvent.change(screen.getByLabelText("Start Moment"), {
      target: { value: "a" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(updateRelationship).toHaveBeenCalledOnce());
    expect(onSaved).toHaveBeenCalledOnce();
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
    fireEvent.change(screen.getByLabelText("Minimum step 1 value"), {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByLabelText("Minimum step 1 unit"), {
      target: { value: "months" },
    });
    expect(screen.queryByRole("button", { name: /Remove minimum step/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add step to minimum duration" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove minimum step 2" }));
    expect(screen.queryByRole("button", { name: /Remove minimum step/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add step to minimum duration" }));
    fireEvent.change(screen.getByLabelText("Minimum step 2 value"), {
      target: { value: "3" },
    });
    fireEvent.change(screen.getByLabelText("Minimum boundary"), {
      target: { value: "exclusive" },
    });
    fireEvent.click(screen.getByLabelText("Maximum bound"));
    fireEvent.change(screen.getByLabelText("Maximum step 1 value"), {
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
    const onSaved = vi.fn();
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
        onSaved={onSaved}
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
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("does not complete a failed standard save", async () => {
    const update = vi.fn().mockRejectedValue(new Error("Cannot save"));
    mutations.values["durations:updateUnresolved"] = update;
    const onSaved = vi.fn();
    const unresolved = duration("Unknown");

    render(
      <DurationWorkspaceEditor
        {...baseProps}
        selection={{ kind: "duration", id: unresolved._id }}
        durations={[unresolved]}
        relationships={[]}
        onSaved={onSaved}
      />,
    );
    fireEvent.change(screen.getByLabelText("Duration name"), {
      target: { value: "Draft" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Cannot save")).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Duration name")).toHaveProperty("value", "Draft");
  });

  it("preserves an unsaved conversion draft after saving normal fields", async () => {
    const update = vi.fn().mockResolvedValue(undefined);
    mutations.values["durations:updateUnresolved"] = update;
    const onSaved = vi.fn();
    const unresolved = duration("Unknown");

    render(
      <DurationWorkspaceEditor
        {...baseProps}
        selection={{ kind: "duration", id: unresolved._id }}
        durations={[unresolved]}
        relationships={[]}
        onSaved={onSaved}
      />,
    );
    fireEvent.change(screen.getByLabelText("Duration name"), {
      target: { value: "Renamed" },
    });
    fireEvent.click(screen.getByText("Convert Duration"));
    fireEvent.change(screen.getByLabelText("Convert to"), {
      target: { value: "exact" },
    });
    fireEvent.change(screen.getByLabelText("Duration step 1 value"), {
      target: { value: "7" },
    });
    fireEvent.change(screen.getByLabelText("Duration step 1 unit"), {
      target: { value: "weeks" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(update).toHaveBeenCalledOnce());
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain(
      "Duration saved. Your conversion draft is still in progress.",
    );
    expect(screen.getByLabelText("Convert to")).toHaveProperty("value", "exact");
    expect(screen.getByLabelText("Duration step 1 value")).toHaveProperty("value", "7");
    expect(screen.getByLabelText("Duration step 1 unit")).toHaveProperty("value", "weeks");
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

    fireEvent.change(screen.getByLabelText("Duration step 1 value"), {
      target: { value: "7" },
    });
    fireEvent.change(screen.getByLabelText("Duration step 1 unit"), {
      target: { value: "weeks" },
    });
    fireEvent.click(convertButton);
    expect(await screen.findByText("Cannot convert")).toBeTruthy();
    expect(screen.getByLabelText("Duration step 1 value")).toHaveProperty("value", "7");
    expect(screen.getByLabelText("Duration step 1 unit")).toHaveProperty("value", "weeks");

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

describe("DurationWorkspaceEditor canonical relationship diagnostics", () => {
  function exactMoment(id: string, value: string) {
    return {
      _id: `moment-${id}`,
      _creationTime: 1,
      entityId: id,
      name: id.toUpperCase(),
      specifications: [{
        kind: "exact",
        id: `${id}-date`,
        value,
        provenance: { kind: "authored" },
      }],
    } as Doc<"moments">;
  }

  function canonicalModel(
    modelMoments: Doc<"moments">[],
    modelDuration: Doc<"durations">,
    modelRelationship: Doc<"durationConstraints">,
  ) {
    return buildCanonicalTemporalModel({
      moments: modelMoments,
      durations: [modelDuration],
      momentConstraints: [],
      durationConstraints: [modelRelationship],
    });
  }

  it("withholds relationship interpretation until a canonical model is supplied", () => {
    const item = duration("One day");
    const constraint = relationship();
    render(
      <DurationWorkspaceEditor
        {...baseProps}
        selection={{ kind: "duration-relationship", id: constraint._id }}
        durations={[item]}
        relationships={[constraint]}
      />,
    );

    expect(screen.getByRole("status").textContent).toContain(
      "unavailable until the complete canonical temporal model loads",
    );
    expect(screen.queryByText(/Derived signed elapsed calendar days/)).toBeNull();
  });

  it("uses canonical contradiction state while preserving expected-end evidence", () => {
    const modelMoments = [
      exactMoment("a", "2000-01-02"),
      exactMoment("b", "2000-01-01"),
    ];
    const modelDuration = {
      ...duration("One day"),
      unresolved: undefined,
      components: [{ unit: "days", value: 1 }],
    } as unknown as Doc<"durations">;
    const modelRelationship = relationship();
    const model = canonicalModel(
      modelMoments,
      modelDuration,
      modelRelationship,
    );

    render(
      <DurationWorkspaceEditor
        {...baseProps}
        model={model}
        selection={{ kind: "duration-relationship", id: modelRelationship._id }}
        moments={modelMoments}
        durations={[modelDuration]}
        relationships={[modelRelationship]}
      />,
    );

    expect(screen.getByRole("status").textContent).toContain(
      "canonical model reports this relationship as a contradiction: expected end date 2000-01-03.",
    );
    expect(screen.getByText(/Derived signed elapsed calendar days/)).toBeTruthy();
    expect(screen.getByText(/specified exact start/)).toBeTruthy();
  });

  it.each([
    { separateUnresolvedMoment: false, overallResolution: "resolved" },
    { separateUnresolvedMoment: true, overallResolution: "partially-resolved" },
  ])(
    "explains a derived end when the overall model is $overallResolution",
    ({ separateUnresolvedMoment, overallResolution }) => {
      const modelMoments = [
        exactMoment("a", "2000-01-01"),
        { ...exactMoment("b", "2000-01-01"), specifications: [] },
        { ...exactMoment("c", "2000-01-01"), specifications: [] },
        ...(separateUnresolvedMoment
          ? [{ ...exactMoment("unresolved", "2000-01-01"), specifications: [] }]
          : []),
      ];
      const modelDuration = duration("One day");
      delete modelDuration.unresolved;
      modelDuration.components = [{ unit: "days", value: 1 }];
      const first = relationship();
      const second = {
        ...relationship("b"),
        _id: "second-relationship-doc",
        constraintId: "second-relationship",
        endEntityId: "c",
      } as Doc<"durationConstraints">;
      const model = buildCanonicalTemporalModel({
        moments: modelMoments,
        durations: [modelDuration],
        momentConstraints: [],
        durationConstraints: [first, second],
      });
      expect(model.status.resolution).toBe(overallResolution);
      const canonicalSecond = model.durationConstraints[1];
      if (canonicalSecond === undefined || canonicalSecond.end.status !== "resolved") {
        throw new Error("Expected the second relationship's end to resolve.");
      }
      expect(canonicalSecond.end.entity.interpretation).toMatchObject({
        status: "exact",
        origin: "derived",
      });
      expect(canonicalSecond.interpretation.state).toBe("consistent");

      render(
        <DurationWorkspaceEditor
          {...baseProps}
          model={model}
          selection={{ kind: "duration-relationship", id: second._id }}
          moments={modelMoments}
          durations={[modelDuration]}
          relationships={[first, second]}
        />,
      );

      expect(screen.getByRole("status").textContent)
        .toBe(
          "The canonical model reports this relationship as consistent; the end Moment has a derived interpretation: expected end date 2000-01-03.",
        );
      expect(screen.getByText(/Expected-end provenance: derived exact start/)).toBeTruthy();
      expect(screen.getByText(/Expected-end provenance:/).textContent)
        .not.toContain("conditional");
      expect(screen.getByRole("status").textContent).not.toContain("conditional");
    },
  );

  it("reports standalone authored-anchor evidence for a contradictory self-relationship", () => {
    const anchor = exactMoment("a", "2000-01-01");
    const modelDuration = duration("One day");
    delete modelDuration.unresolved;
    modelDuration.components = [{ unit: "days", value: 1 }];
    const modelRelationship = { ...relationship(), endEntityId: "a" };
    const model = canonicalModel([anchor], modelDuration, modelRelationship);

    render(
      <DurationWorkspaceEditor
        {...baseProps}
        model={model}
        selection={{ kind: "duration-relationship", id: modelRelationship._id }}
        moments={[anchor]}
        durations={[modelDuration]}
        relationships={[modelRelationship]}
      />,
    );

    expect(screen.getByRole("status").textContent).toContain(
      "canonical model reports this relationship as a contradiction: expected end date 2000-01-02.",
    );
    expect(screen.getByText(/Expected-end provenance: authored exact start/)).toBeTruthy();
  });

  it("preserves expected-end range evidence without displaying an authored envelope", () => {
    const modelMoments = [
      exactMoment("a", "2000-01-01"),
      {
        _id: "bounded-b",
        _creationTime: 1,
        entityId: "b",
        name: "B",
        specifications: [{
          kind: "bounded",
          id: "b-range",
          range: {
            minimum: { kind: "value", value: "2000-01-10", inclusive: true },
            maximum: { kind: "value", value: "2000-01-12", inclusive: true },
          },
          provenance: { kind: "authored" },
        }],
      },
    ] as Doc<"moments">[];
    const modelDuration = {
      ...duration("Window"),
      unresolved: undefined,
      bounds: {
        minimum: {
          expression: { components: [{ unit: "days", value: 1 }] },
          inclusive: true,
        },
        maximum: {
          expression: { components: [{ unit: "days", value: 2 }] },
          inclusive: true,
        },
      },
    } as unknown as Doc<"durations">;
    const modelRelationship = relationship();
    const model = canonicalModel(
      modelMoments,
      modelDuration,
      modelRelationship,
    );

    render(
      <DurationWorkspaceEditor
        {...baseProps}
        model={model}
        selection={{ kind: "duration-relationship", id: modelRelationship._id }}
        moments={modelMoments}
        durations={[modelDuration]}
        relationships={[modelRelationship]}
      />,
    );

    expect(screen.getByRole("status").textContent).toContain(
      "expected end range on or after 2000-01-02 and on or before 2000-01-03",
    );
    expect(screen.queryByText(/Authored-input elapsed-day envelope/)).toBeNull();
  });

  it("does not promote ambiguous canonical state using standalone evaluation", () => {
    const modelMoments = [
      exactMoment("a", "2000-01-01"),
      exactMoment("b", "2000-01-02"),
    ];
    const modelDuration = {
      ...duration("One day"),
      unresolved: undefined,
      components: [{ unit: "days", value: 1 }],
    } as unknown as Doc<"durations">;
    const modelRelationship = relationship();
    const model = canonicalModel(
      modelMoments,
      modelDuration,
      modelRelationship,
    );
    const canonicalRelationship = model.durationConstraints[0];
    if (canonicalRelationship === undefined) {
      throw new Error("Expected canonical relationship.");
    }
    const ambiguousModel = {
      ...model,
      lookup: {
        get(key: Parameters<typeof model.lookup.get>[0]) {
          return key.kind === "durationConstraint" &&
              key.id === canonicalRelationship.id
            ? {
                ...canonicalRelationship,
                interpretation: {
                  state: "unresolved",
                  diagnostics: [{
                    severity: "unresolved",
                    reason: "ambiguous-analysis-identity",
                    constraintId: canonicalRelationship.id,
                    message:
                      "Synthetic ambiguity verifies standalone evidence stays separate.",
                  }],
                },
              }
            : model.lookup.get(key as never);
        },
        has(key: Parameters<typeof model.lookup.has>[0]) {
          return model.lookup.has(key);
        },
      },
    } as CanonicalTemporalModel;

    render(
      <DurationWorkspaceEditor
        {...baseProps}
        model={ambiguousModel}
        selection={{ kind: "duration-relationship", id: modelRelationship._id }}
        moments={modelMoments}
        durations={[modelDuration]}
        relationships={[modelRelationship]}
      />,
    );

    expect(screen.getByRole("status").textContent).toContain(
      "canonical model leaves this relationship unresolved",
    );
    expect(screen.getByRole("status").textContent).not.toContain(
      "reports this relationship as consistent",
    );
    expect(screen.getByText(
      /Synthetic ambiguity verifies standalone evidence stays separate/,
    ))
      .toBeTruthy();
  });
});
