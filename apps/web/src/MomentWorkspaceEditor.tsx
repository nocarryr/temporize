import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from "react";
import { useMutation } from "convex/react";
import type { PaginationStatus } from "convex/react";
import type {
  CalendarDurationBounds,
  CalendarDurationComponent,
  MomentDuration,
  MomentRelation,
  TemporalSpecification,
} from "@temporize/core";
import { authoredMomentSpecifications } from "@temporize/persistence";
import { api } from "../../../convex/_generated/api";
import type { Doc, Id } from "../../../convex/_generated/dataModel";
import {
  boundEndpoints,
  initialBoundDraft,
  type BoundDraft,
} from "./boundDraft";
import {
  describeMomentSpecification,
  entityDisplayName,
  momentResolutionLabel,
  type MomentResolution,
} from "./momentDisplay";
import type { WorkspaceSelection } from "./workspaceModel";
import { BoundsFields, ComponentFields, type BoundsDraft, type DurationDraft } from "./durationFields";
import { Button } from "./components/ui/button";
import { Input } from "./components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "./components/ui/native-select";

const relations: readonly MomentRelation[] = [
  "before",
  "after",
  "at",
  "atOrBefore",
  "atOrAfter",
];

const relationLabels: Record<MomentRelation, string> = {
  before: "is before",
  after: "is after",
  at: "is at",
  atOrBefore: "is at or before",
  atOrAfter: "is at or after",
};

type Specification = TemporalSpecification<string, "moment">;
type BoundSide = "minimum" | "maximum";
type AssertionDraft = {
  kind: "exact" | "bounded" | "unresolved";
  exactDate: string;
  bounds: ReturnType<typeof initialBoundDraft>;
};
type AssertionChange =
  | { kind: "exact"; assertionId: string; date: string }
  | { kind: "unresolved"; assertionId: string }
  | ({ kind: "bounded"; assertionId: string } & ReturnType<typeof boundEndpointsWithOffsets>);

type MomentDurationDraft = DurationDraft;

function authoredDurationProvenance(duration: MomentDuration | undefined) {
  return {
    kind: "authored" as const,
    ...(duration?.provenance.source === undefined ? {} : { source: duration.provenance.source }),
  };
}

function checkedMomentDurationComponents(components: readonly CalendarDurationComponent[]) {
  if (components.length === 0 || components.some((component) => !Number.isSafeInteger(component.value))) {
    throw new RangeError("Duration must contain non-empty safe integer components.");
  }
  return components.map((component) => ({ ...component }));
}

function checkedMomentDurationBounds(bounds: BoundsDraft):
  | { minimum: { expression: { components: CalendarDurationComponent[] }; inclusive: boolean }; maximum?: { expression: { components: CalendarDurationComponent[] }; inclusive: boolean } }
  | { minimum?: { expression: { components: CalendarDurationComponent[] }; inclusive: boolean }; maximum: { expression: { components: CalendarDurationComponent[] }; inclusive: boolean } } {
  if (bounds.minimum === undefined && bounds.maximum === undefined) {
    throw new RangeError("Add at least one minimum or maximum duration bound.");
  }
  const checked = (bound: BoundsDraft["minimum"]) => bound === undefined
    ? undefined
    : { inclusive: bound.inclusive, expression: { components: checkedMomentDurationComponents(bound.expression.components) } };
  const minimum = checked(bounds.minimum);
  const maximum = checked(bounds.maximum);
  return minimum === undefined ? { maximum: maximum! } : { minimum, ...(maximum === undefined ? {} : { maximum }) };
}

type EditableDurationSpecification =
  | { kind: "exact"; expression: { components: CalendarDurationComponent[] }; provenance: ReturnType<typeof authoredDurationProvenance> }
  | { kind: "bounded"; bounds: ReturnType<typeof checkedMomentDurationBounds>; provenance: ReturnType<typeof authoredDurationProvenance> }
  | { kind: "unresolved"; provenance: ReturnType<typeof authoredDurationProvenance> };

function initialMomentDurationDraft(duration: MomentDuration | undefined): MomentDurationDraft {
  const cloneBounds = (bounds: CalendarDurationBounds | undefined): BoundsDraft => {
    if (bounds === undefined) return {};
    const clone = (bound: CalendarDurationBounds["minimum"]) => bound === undefined
      ? undefined
      : { ...bound, expression: { components: bound.expression.components.map((component) => ({ ...component })) } };
    const minimum = clone(bounds.minimum);
    const maximum = clone(bounds.maximum);
    return { ...(minimum === undefined ? {} : { minimum }), ...(maximum === undefined ? {} : { maximum }) };
  };
  return {
    kind: duration?.kind ?? "none",
    components: duration?.kind === "exact"
      ? duration.expression.components.map((component) => ({ ...component }))
      : [{ unit: "days", value: 1 }],
    bounds: cloneBounds(duration?.kind === "bounded" ? duration.bounds : undefined),
  };
}

function durationDraftValue(
  draft: MomentDurationDraft,
  existing: MomentDuration | undefined,
): EditableDurationSpecification | null | undefined {
  if (draft.kind === "none") return existing === undefined ? undefined : null;
  const provenance = authoredDurationProvenance(existing);
  if (draft.kind === "exact") {
    return { kind: "exact", expression: { components: checkedMomentDurationComponents(draft.components) }, provenance };
  }
  if (draft.kind === "bounded") {
    return { kind: "bounded", bounds: checkedMomentDurationBounds(draft.bounds), provenance };
  }
  return { kind: "unresolved", provenance };
}

function offsetDraftIsEdited(
  draft: MomentDurationDraft | undefined,
  baseline: MomentDuration | undefined,
  touched: true | undefined,
): boolean {
  if (touched !== true) return false;
  return JSON.stringify(draft ?? initialMomentDurationDraft(undefined)) !==
    JSON.stringify(initialMomentDurationDraft(baseline));
}

function boundEndpointsWithOffsets(
  draft: BoundDraft,
  specification: Specification,
  baseline: Specification,
  offsetEdits: Readonly<Partial<Record<BoundSide, true>>> | undefined,
) {
  const endpoints = boundEndpoints(draft);
  const persisted = specification.kind === "bounded" ? specification.range : undefined;
  const accepted = baseline.kind === "bounded" ? baseline.range : undefined;
  const addOffset = (side: BoundSide) => {
    const endpoint = endpoints[side];
    if (endpoint?.kind !== "reference") return endpoint;
    const current = persisted?.[side];
    const previous = accepted?.[side];
    const currentOffset = current?.kind === "reference" ? current.offset : undefined;
    const previousOffset = previous?.kind === "reference" ? previous.offset : undefined;
    const edited = offsetDraftIsEdited(
      draft[side].offset,
      previousOffset,
      offsetEdits?.[side],
    );
    const source = edited
      ? draft[side].offset ?? initialMomentDurationDraft(undefined)
      : initialMomentDurationDraft(currentOffset);
    const offset = durationDraftValue(
      source,
      edited ? previousOffset : currentOffset,
    );
    return offset == null ? endpoint : { ...endpoint, offset };
  };
  const minimum = addOffset("minimum");
  const maximum = addOffset("maximum");
  return {
    ...(minimum === undefined ? {} : { minimum }),
    ...(maximum === undefined ? {} : { maximum }),
  };
}

function DurationSpecificationFields({
  title,
  draft,
  disabled,
  onChange,
  note,
}: {
  title: string;
  draft: MomentDurationDraft;
  disabled: boolean;
  onChange: (draft: MomentDurationDraft) => void;
  note?: string;
}) {
  return (
    <fieldset className="duration-bounds" disabled={disabled}>
      <legend>{title}</legend>
      {note ? <p className="muted">{note}</p> : null}
      <label className="field">
        <span>Duration specification</span>
        <NativeSelect
          className="w-full"
          value={draft.kind}
          onChange={(event) => onChange({ ...draft, kind: event.target.value as MomentDurationDraft["kind"] })}
        >
          <NativeSelectOption value="none">No duration</NativeSelectOption>
          <NativeSelectOption value="exact">Exact duration</NativeSelectOption>
          <NativeSelectOption value="bounded">Bounded duration</NativeSelectOption>
          <NativeSelectOption value="unresolved">Unresolved duration</NativeSelectOption>
        </NativeSelect>
      </label>
      {draft.kind === "exact" ? (
        <ComponentFields components={draft.components} disabled={disabled} onChange={(components) => onChange({ ...draft, components })} />
      ) : null}
      {draft.kind === "bounded" ? (
        <BoundsFields bounds={draft.bounds} disabled={disabled} suffix={title === "Moment duration" ? " for Moment" : " for offset"} requireEntry onChange={(bounds) => onChange({ ...draft, bounds })} />
      ) : null}
    </fieldset>
  );
}

function initialAssertionDraft(specification: Specification): AssertionDraft {
  return {
    kind: specification.kind,
    exactDate: specification.kind === "exact" ? specification.value : "",
    bounds: initialBoundDraft(specification),
  };
}

function assertionDraftWithPersistedOffsets(
  draft: AssertionDraft,
  specification: Specification,
  baseline: Specification,
  offsetEdits: Readonly<Partial<Record<BoundSide, true>>> | undefined,
): AssertionDraft {
  const persisted = initialBoundDraft(specification);
  const accepted = baseline.kind === "bounded" ? baseline.range : undefined;
  const refresh = (side: BoundSide) => {
    const previous = accepted?.[side];
    const previousOffset = previous?.kind === "reference" ? previous.offset : undefined;
    const edited = offsetDraftIsEdited(
      draft.bounds[side].offset,
      previousOffset,
      offsetEdits?.[side],
    );
    return {
      ...draft.bounds[side],
      offset: edited
        ? draft.bounds[side].offset ?? initialMomentDurationDraft(undefined)
        : persisted[side].offset ?? initialMomentDurationDraft(undefined),
    };
  };
  return {
    ...draft,
    bounds: {
      minimum: refresh("minimum"),
      maximum: refresh("maximum"),
    },
  };
}

type MomentSelection = Extract<WorkspaceSelection, { kind: "moment" }>;
type OrderSelection = Extract<WorkspaceSelection, { kind: "order" }>;
type BoundSelection = Extract<WorkspaceSelection, { kind: "bound" }>;

export type MomentWorkspaceCreatedSelection =
  | { kind: "moment"; id: Id<"moments"> }
  | { kind: "order"; id: Id<"momentConstraints"> };

export type MomentWorkspaceDeletedSelection =
  | MomentSelection
  | OrderSelection;

export type MomentWorkspaceEditorProps = {
  project: Doc<"projects">;
  timeline: Doc<"timelines">;
  selection: MomentSelection | OrderSelection | BoundSelection | null;
  moments: readonly Doc<"moments">[];
  orders: readonly Doc<"momentConstraints">[];
  momentStatus: PaginationStatus;
  orderStatus: PaginationStatus;
  momentResolutions?: ReadonlyMap<string, MomentResolution> | undefined;
  onDeleted: (selection: MomentWorkspaceDeletedSelection) => void;
  onDirtyChange: (dirty: boolean) => void;
  onPendingChange?: ((pending: boolean) => void) | undefined;
  onSaved?: (() => void) | undefined;
  onCancel?: (() => void) | undefined;
};

type CreateProps = {
  project: Doc<"projects">;
  timeline: Doc<"timelines">;
  onCreated: (selection: MomentWorkspaceCreatedSelection) => void;
  onDirtyChange: (dirty: boolean) => void;
  onPendingChange?: ((pending: boolean) => void) | undefined;
  onCancel?: () => void;
};

export type MomentCreateFormProps = CreateProps;

export type MomentOrderCreateFormProps = CreateProps & {
  moments: readonly Doc<"moments">[];
  momentStatus: PaginationStatus;
  momentResolutions?: ReadonlyMap<string, MomentResolution> | undefined;
};

function mutationMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

function useDirtyNotification(
  dirty: boolean,
  onDirtyChange: (dirty: boolean) => void,
) {
  const callbackRef = useRef(onDirtyChange);

  useEffect(() => {
    callbackRef.current = onDirtyChange;
  }, [onDirtyChange]);

  useEffect(() => {
    callbackRef.current(dirty);
  }, [dirty]);

  useEffect(() => {
    return () => callbackRef.current(false);
  }, []);
}

function usePendingNotification(
  pending: boolean,
  onPendingChange: ((pending: boolean) => void) | undefined,
) {
  const callbackRef = useRef(onPendingChange);

  useEffect(() => {
    callbackRef.current = onPendingChange;
  }, [onPendingChange]);

  useEffect(() => {
    callbackRef.current?.(pending);
  }, [pending]);

  useEffect(() => {
    return () => callbackRef.current?.(false);
  }, []);
}

function unavailableSelection(
  label: string,
  status: PaginationStatus,
) {
  return (
    <div className="empty-state" role="status">
      <p>
        {label} {status === "Exhausted" ? "is missing" : "is not loaded yet"}.
      </p>
    </div>
  );
}

export function MomentWorkspaceEditor({
  project,
  timeline,
  selection,
  moments,
  orders,
  momentStatus,
  orderStatus,
  momentResolutions,
  onDeleted,
  onDirtyChange,
  onPendingChange,
  onSaved,
  onCancel,
}: MomentWorkspaceEditorProps) {
  if (selection === null) {
    return <p className="empty-state">Select a Moment or Moment relationship to edit it.</p>;
  }

  if (selection.kind === "order") {
    const order = orders.find((item) => item._id === selection.id);
    return order === undefined
      ? <>{unavailableSelection("Moment relationship", orderStatus)}
        {onCancel && <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>}</>
      : (
        <OrderEditor
          key={order._id}
          project={project}
          timeline={timeline}
          selection={selection}
          order={order}
          moments={moments}
          momentStatus={momentStatus}
          momentResolutions={momentResolutions}
          onDeleted={onDeleted}
          onDirtyChange={onDirtyChange}
          onPendingChange={onPendingChange}
          onSaved={onSaved}
          onCancel={onCancel}
        />
      );
  }

  const moment = moments.find((item) =>
    item._id === (selection.kind === "bound"
      ? selection.momentId
      : selection.id));
  if (moment === undefined) {
    return <>{unavailableSelection("Moment", momentStatus)}
      {onCancel && <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>}</>;
  }

  return (
    <MomentEditor
      key={moment._id}
      project={project}
      timeline={timeline}
      moment={moment}
      selection={selection}
      moments={moments}
      momentStatus={momentStatus}
      momentResolutions={momentResolutions}
      onDeleted={onDeleted}
      onDirtyChange={onDirtyChange}
      onPendingChange={onPendingChange}
      onSaved={onSaved}
      onCancel={onCancel}
    />
  );
}

function MomentEditor({
  project,
  timeline,
  moment,
  selection,
  moments,
  momentStatus,
  momentResolutions,
  onDeleted,
  onDirtyChange,
  onPendingChange,
  onSaved,
  onCancel,
}: Omit<MomentWorkspaceEditorProps, "selection" | "orders" | "orderStatus"> & {
  moment: Doc<"moments">;
  selection: MomentSelection | BoundSelection;
}) {
  const saveMoment = useMutation(api.moments.saveEditor);
  const removeMoment = useMutation(api.moments.remove);
  const [name, setName] = useState(moment.name);
  const [nameDirty, setNameDirty] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, AssertionDraft>>({});
  const assertionBaselines = useRef<Record<string, Specification>>({});
  const offsetEdits = useRef<Record<string, Partial<Record<BoundSide, true>>>>({});
  const [durationDraft, setDurationDraft] = useState<MomentDurationDraft>(() => initialMomentDurationDraft(moment.duration));
  const [durationEdited, setDurationEdited] = useState(false);
  const durationBaseline = useRef(initialMomentDurationDraft(moment.duration));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const authoredResult = useMemo(() => {
    try {
      return {
        authored: authoredMomentSpecifications(moment),
        error: null,
      };
    } catch (cause) {
      return {
        authored: undefined,
        error: mutationMessage(
          cause,
          "We couldn't read the authored Moment specification.",
        ),
      };
    }
  }, [moment]);
  const authored = authoredResult.authored;
  const dirty = nameDirty || Object.keys(drafts).length > 0 || durationEdited;
  useDirtyNotification(dirty, onDirtyChange);
  usePendingNotification(pending, onPendingChange);

  useEffect(() => {
    if (!nameDirty) setName(moment.name);
  }, [moment.name, nameDirty]);
  useEffect(() => {
    const persisted = initialMomentDurationDraft(moment.duration);
    if (JSON.stringify(persisted) === JSON.stringify(durationBaseline.current)) return;
    durationBaseline.current = persisted;
    if (!durationEdited) setDurationDraft(persisted);
  }, [moment.duration, durationEdited]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    let saved = false;
    setError(null);
    setPending(true);
    try {
      if (authored === undefined) {
        throw new Error(
          authoredResult.error ??
            "We couldn't read the authored Moment specification.",
        );
      }
      if (Object.keys(drafts).some((id) => !authored.some((item) => item.id === id))) {
        throw new Error("An edited specification no longer exists. Reopen this Moment to continue.");
      }
      const changes = authored.flatMap<AssertionChange>((specification) => {
        const draft = drafts[specification.id];
        if (draft === undefined) return [];
        if (authored.length === 1 && draft.kind === "exact") {
          if (!draft.exactDate) throw new Error("Enter an exact date.");
          return [{ kind: "exact" as const, assertionId: specification.id, date: draft.exactDate }];
        }
        if (authored.length === 1 && draft.kind === "unresolved") {
          return [{ kind: "unresolved" as const, assertionId: specification.id }];
        }
        return [{
          kind: "bounded" as const,
          assertionId: specification.id,
          ...boundEndpointsWithOffsets(
            draft.bounds,
            specification,
            assertionBaselines.current[specification.id] ?? specification,
            offsetEdits.current[specification.id],
          ),
        }];
      });
      const duration = durationEdited
        ? durationDraftValue(durationDraft, moment.duration)
        : undefined;
      await saveMoment({
        projectId: project._id,
        timelineId: timeline._id,
        momentId: moment._id,
        name,
        changes,
        ...(duration === undefined ? {} : { duration }),
      });
      setNameDirty(false);
      setDrafts({});
      assertionBaselines.current = {};
      offsetEdits.current = {};
      if (duration !== undefined) {
        const nextDuration = duration === null ? undefined : duration;
        durationBaseline.current = initialMomentDurationDraft(nextDuration);
        setDurationDraft(durationBaseline.current);
      }
      setDurationEdited(false);
      saved = true;
    } catch (cause) {
      setError(mutationMessage(cause, "We couldn't update the Moment. Please try again."));
    } finally {
      setPending(false);
    }
    if (saved) onSaved?.();
  }

  async function remove() {
    if (pending) return;
    if (dirty && !window.confirm(
      "Delete this Moment and discard its unsaved changes?",
    )) return;
    setError(null);
    setPending(true);
    try {
      await removeMoment({
        projectId: project._id,
        timelineId: timeline._id,
        momentId: moment._id,
      });
      setNameDirty(false);
      onDeleted({ kind: "moment", id: moment._id });
    } catch (cause) {
      setError(mutationMessage(cause, "We couldn't delete the Moment. Please try again."));
    } finally {
      setPending(false);
    }
  }

  const selectedAssertionId =
    selection.kind === "bound" ? selection.assertionId : null;
  const selectedSide =
    selection.kind === "bound" ? selection.side : null;

  return (
    <section aria-labelledby={`moment-editor-${moment._id}`}>
      <div className="section-heading">
        <p className="eyebrow">Moment</p>
        <h3 id={`moment-editor-${moment._id}`}>{moment.name}</h3>
      </div>
      <form className="workspace-editor-form" onSubmit={(event) => void save(event)}>
        <label className="field">
          <span>Moment name</span>
          <Input
            type="text"
            value={name}
            maxLength={100}
            required
            disabled={pending}
            onChange={(event) => {
              setName(event.target.value);
              setNameDirty(event.target.value !== moment.name);
            }}
          />
        </label>
        {authored === undefined ? (
          <p className="error-message" role="alert">
            {authoredResult.error}
          </p>
        ) : authored.length === 0 ? (
          <p className="error-message" role="alert">
            This Moment has no editable authored specification.
          </p>
        ) : (
          authored.map((specification, index) => (
            <AssertionEditor
              key={specification.id}
              specification={specification}
              index={index}
              assertionCount={authored.length}
              moments={moments}
              momentStatus={momentStatus}
              momentResolutions={momentResolutions}
              focusSide={selectedAssertionId === specification.id ? selectedSide : null}
              draft={assertionDraftWithPersistedOffsets(
                drafts[specification.id] ?? initialAssertionDraft(specification),
                specification,
                assertionBaselines.current[specification.id] ?? specification,
                offsetEdits.current[specification.id],
              )}
              onChange={(draft) => setDrafts((current) => {
                if (current[specification.id] === undefined) {
                  assertionBaselines.current[specification.id] = specification;
                }
                const next = { ...current };
                if (JSON.stringify(draft) === JSON.stringify(initialAssertionDraft(specification))) {
                  delete next[specification.id];
                  delete assertionBaselines.current[specification.id];
                  delete offsetEdits.current[specification.id];
                } else {
                  next[specification.id] = draft;
                }
                return next;
              })}
              onOffsetEdit={(side) => {
                if (drafts[specification.id] === undefined) {
                  assertionBaselines.current[specification.id] = specification;
                }
                offsetEdits.current[specification.id] = {
                  ...offsetEdits.current[specification.id],
                  [side]: true,
                };
              }}
              disabled={pending}
            />
          ))
        )}
        <DurationSpecificationFields
          title="Moment duration"
          note="The date above is the Moment’s position. This duration describes how long it lasts."
          draft={durationDraft}
          disabled={pending}
          onChange={(next) => {
            setDurationDraft(next);
            setDurationEdited(JSON.stringify(next) !== JSON.stringify(durationBaseline.current));
          }}
        />
        {error ? <p className="error-message" role="alert">{error}</p> : null}
        <div className="workspace-editor-actions">
          <Button type="submit" disabled={pending || !dirty || authored === undefined}>
            {pending ? "Saving..." : "Save"}
          </Button>
          <Button variant="destructive" type="button" disabled={pending} onClick={() => void remove()}>
            Delete Moment
          </Button>
          {onCancel && <Button variant="outline" type="button" disabled={pending} onClick={onCancel}>Cancel</Button>}
        </div>
      </form>
      {authored !== undefined && selection.kind === "bound" &&
      !authored.some((item) => item.id === selection.assertionId) ? (
        <p className="error-message" role="alert">
          The selected assertion is missing or no longer part of this Moment.
        </p>
      ) : null}
    </section>
  );
}

function AssertionEditor({
  specification,
  index,
  assertionCount,
  moments,
  momentStatus,
  momentResolutions,
  focusSide,
  draft,
  onChange,
  onOffsetEdit,
  disabled,
}: {
  specification: Specification;
  index: number;
  assertionCount: number;
  moments: readonly Doc<"moments">[];
  momentStatus: PaginationStatus;
  momentResolutions?: ReadonlyMap<string, MomentResolution> | undefined;
  focusSide: BoundSide | null;
  draft: AssertionDraft;
  onChange: (draft: AssertionDraft) => void;
  onOffsetEdit: (side: BoundSide) => void;
  disabled: boolean;
}) {
  const minimumRef = useRef<HTMLSelectElement>(null);
  const maximumRef = useRef<HTMLSelectElement>(null);
  const current = draft.bounds;
  const momentByEntityId = useMemo(
    () => new Map(moments.map((item) => [item.entityId, item])),
    [moments],
  );
  useEffect(() => {
    if (focusSide === null) return;
    const ref = focusSide === "minimum" ? minimumRef : maximumRef;
    ref.current?.focus();
  }, [focusSide, specification.id]);

  return (
    <fieldset className="workspace-specification" disabled={disabled}>
      <legend>{assertionCount === 1 ? "Authored specification" :
        `Authored specification ${index + 1}: ${describeMomentSpecification(specification, momentByEntityId)}`}</legend>
      <div className="bound-editor">
        {momentStatus !== "Exhausted" ? (
          <p className="muted">
            Moment choices are partial until all Moment pages are loaded.
          </p>
        ) : null}
        {assertionCount === 1 ? (
          <label className="field">
            <span>Specification type</span>
            <NativeSelect
              className="w-full"
              value={draft.kind}
              disabled={disabled}
              onChange={(event) => {
                const kind = event.target.value;
                if (kind === "exact" || kind === "bounded" || kind === "unresolved") {
                  onChange({ ...draft, kind });
                }
              }}
            >
              <NativeSelectOption value="exact">Exact date</NativeSelectOption>
              <NativeSelectOption value="bounded">Bounded</NativeSelectOption>
              <NativeSelectOption value="unresolved">Unresolved</NativeSelectOption>
            </NativeSelect>
          </label>
        ) : null}
        {assertionCount === 1 && draft.kind === "exact" ? (
          <label className="field">
            <span>Exact date</span>
            <Input
              type="date"
              required
              disabled={disabled}
              value={draft.exactDate}
              onChange={(event) => onChange({ ...draft, exactDate: event.target.value })}
            />
          </label>
        ) : assertionCount === 1 && draft.kind === "unresolved" ? (
          <p className="muted">No date or bound is specified.</p>
        ) : (["minimum", "maximum"] as const).map((side) => {
          const item = current[side];
          const label = side === "minimum" ? "Minimum" : "Maximum";
          const choices = endpointChoices(side);
          const choice = choices.find((candidate) =>
            candidate.kind === item.kind &&
            (candidate.kind === "none" || candidate.inclusive === item.inclusive));
          const conditionRef: RefObject<HTMLSelectElement | null> =
            side === "minimum" ? minimumRef : maximumRef;
          const update = (changes: Partial<typeof item>) => {
            onChange({ ...draft, bounds: { ...current, [side]: { ...item, ...changes } } });
          };
          return (
            <fieldset key={side} disabled={disabled}>
              <legend>{label}</legend>
              <label className="field">
                <span>{label} condition</span>
                <NativeSelect
                  className="w-full"
                  ref={conditionRef}
                  value={choice?.value ?? "none"}
                  onChange={(event) => {
                    const selected = choices.find(
                      (candidate) => candidate.value === event.target.value,
                    );
                    if (selected === undefined) return;
                    const offset = selected.kind === "reference" && item.kind === "reference"
                      ? item.offset ?? initialMomentDurationDraft(undefined)
                      : initialMomentDurationDraft(undefined);
                    if (JSON.stringify(offset) !== JSON.stringify(
                      item.offset ?? initialMomentDurationDraft(undefined),
                    )) {
                      onOffsetEdit(side);
                    }
                    update({
                      kind: selected.kind,
                      value: selected.kind === item.kind ? item.value : "",
                      inclusive: selected.inclusive,
                      offset,
                    });
                  }}
                >
                  {choices.map((candidate) => (
                    <NativeSelectOption key={candidate.value} value={candidate.value}>
                      {candidate.label}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
              {item.kind === "value" ? (
                <label className="field">
                  <span>{label} date</span>
                  <Input
                    type="date"
                    required
                    value={item.value}
                    onChange={(event) => update({ value: event.target.value })}
                  />
                </label>
              ) : item.kind === "reference" ? (
                <>
                  <label className="field">
                    <span>{label} Moment</span>
                    <NativeSelect
                      className="w-full"
                      required
                      value={item.value}
                      onChange={(event) => update({ value: event.target.value })}
                    >
                      <NativeSelectOption value="">Choose a Moment</NativeSelectOption>
                      {item.value && !momentByEntityId.has(item.value) ? (
                        <NativeSelectOption value={item.value}>
                          Moment not loaded or unavailable
                        </NativeSelectOption>
                      ) : null}
                      {moments.map((choiceMoment) => (
                        <NativeSelectOption
                          key={choiceMoment.entityId}
                          value={choiceMoment.entityId}
                        >
                          {entityDisplayName(choiceMoment, moments)} (
                          {momentResolutionLabel(
                            choiceMoment,
                            momentResolutions?.get(choiceMoment.entityId),
                          )}
                          )
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </label>
                  <DurationSpecificationFields
                    title="Duration offset"
                    note={side === "minimum"
                      ? "Shifts this minimum threshold forward from the selected Moment. The Moment may occur any time on or after it."
                      : "Shifts this maximum threshold backward from the selected Moment. The Moment may occur any time on or before it."}
                    draft={item.offset ?? initialMomentDurationDraft(undefined)}
                    disabled={disabled}
                    onChange={(offset) => {
                      onOffsetEdit(side);
                      update({ offset });
                    }}
                  />
                </>
              ) : null}
            </fieldset>
          );
        })}
        {assertionCount === 1 && specification.kind === "bounded" && draft.kind !== "bounded" ? (
          <p className="muted">Changing the specification removes its bounds and Moment references.</p>
        ) : null}
      </div>
    </fieldset>
  );
}

function endpointChoices(side: BoundSide) {
  const minimum = side === "minimum";
  return [
    { value: "none", kind: "none" as const, inclusive: true, label: minimum ? "No minimum" : "No maximum" },
    { value: "date-inclusive", kind: "value" as const, inclusive: true, label: minimum ? "On or after date" : "On or before date" },
    { value: "date-exclusive", kind: "value" as const, inclusive: false, label: minimum ? "After date" : "Before date" },
    { value: "moment-inclusive", kind: "reference" as const, inclusive: true, label: minimum ? "On or after Moment" : "On or before Moment" },
    { value: "moment-exclusive", kind: "reference" as const, inclusive: false, label: minimum ? "After Moment" : "Before Moment" },
  ] as const;
}

function OrderEditor({
  project,
  timeline,
  selection,
  order,
  moments,
  momentStatus,
  momentResolutions,
  onDeleted,
  onDirtyChange,
  onPendingChange,
  onSaved,
  onCancel,
}: Omit<MomentWorkspaceEditorProps, "selection" | "orders" | "orderStatus"> & {
  selection: OrderSelection;
  order: Doc<"momentConstraints">;
}) {
  const updateOrder = useMutation(api.momentConstraints.update);
  const removeOrder = useMutation(api.momentConstraints.remove);
  const [subject, setSubject] = useState(order.subjectEntityId);
  const [reference, setReference] = useState(order.referenceEntityId);
  const [relation, setRelation] = useState<MomentRelation>(order.relation);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useDirtyNotification(dirty, onDirtyChange);
  usePendingNotification(pending, onPendingChange);

  useEffect(() => {
    if (dirty) return;
    setSubject(order.subjectEntityId);
    setReference(order.referenceEntityId);
    setRelation(order.relation);
  }, [
    dirty,
    order.referenceEntityId,
    order.relation,
    order.subjectEntityId,
  ]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    let saved = false;
    setError(null);
    setPending(true);
    try {
      await updateOrder({
        projectId: project._id,
        timelineId: timeline._id,
        constraintId: order.constraintId,
        subjectEntityId: subject,
        relation,
        referenceEntityId: reference,
        ...(relation === "before" || relation === "after" ? {} : { offset: null }),
      });
      setDirty(false);
      saved = true;
    } catch (cause) {
      setError(mutationMessage(
        cause,
        "We couldn't update the Moment relationship. Please try again.",
      ));
    } finally {
      setPending(false);
    }
    if (saved) onSaved?.();
  }

  async function remove() {
    if (pending) return;
    if (dirty && !window.confirm(
      "Delete this Moment relationship and discard its unsaved changes?",
    )) return;
    setError(null);
    setPending(true);
    try {
      await removeOrder({
        projectId: project._id,
        timelineId: timeline._id,
        constraintId: order.constraintId,
      });
      setDirty(false);
      onDeleted(selection);
    } catch (cause) {
      setError(mutationMessage(
        cause,
        "We couldn't delete the Moment relationship. Please try again.",
      ));
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby={`order-editor-${order._id}`}>
      <div className="section-heading">
        <p className="eyebrow">Moment relationship</p>
        <h3 id={`order-editor-${order._id}`}>
          {momentOptionLabel(order.subjectEntityId, moments, momentStatus, momentResolutions)}
          {" "}{relationLabels[order.relation]}{" "}
          {momentOptionLabel(order.referenceEntityId, moments, momentStatus, momentResolutions)}
        </h3>
      </div>
      {momentStatus !== "Exhausted" ? (
        <p className="muted">
          Moment choices are partial until all Moment pages are loaded.
        </p>
      ) : null}
      <form className="workspace-editor-form" onSubmit={(event) => void save(event)}>
        <div className="workspace-editor-fields">
          <MomentSelect
            label="Subject Moment"
            value={subject}
            moments={moments}
            momentStatus={momentStatus}
            momentResolutions={momentResolutions}
            disabled={pending}
            onChange={(value) => {
              setSubject(value);
              setDirty(true);
            }}
          />
          <label className="field">
            <span>Relationship</span>
            <NativeSelect
              className="w-full"
              value={relation}
              disabled={pending}
              onChange={(event) => {
                const next = relations.find((value) => value === event.target.value);
                if (next !== undefined) {
                  setRelation(next);
                  setDirty(true);
                }
              }}
            >
              {relations.map((value) => (
                <NativeSelectOption key={value} value={value}>
                  {relationLabels[value]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <MomentSelect
            label="Reference Moment"
            value={reference}
            moments={moments}
            momentStatus={momentStatus}
            momentResolutions={momentResolutions}
            disabled={pending}
            onChange={(value) => {
              setReference(value);
              setDirty(true);
            }}
          />
        </div>
        {error ? <p className="error-message" role="alert">{error}</p> : null}
        <div className="workspace-editor-actions">
          <Button type="submit" disabled={pending || !dirty}>
            {pending ? "Saving..." : "Save relationship"}
          </Button>
          <Button
            variant="destructive"
            type="button"
            disabled={pending}
            onClick={() => void remove()}
          >
            Delete relationship
          </Button>
          {onCancel && <Button variant="outline" type="button" disabled={pending} onClick={onCancel}>Cancel</Button>}
        </div>
      </form>
    </section>
  );
}

function momentOptionLabel(
  id: string,
  moments: readonly Doc<"moments">[],
  status: PaginationStatus,
  resolutions?: ReadonlyMap<string, MomentResolution>,
) {
  const moment = moments.find((item) => item.entityId === id);
  return moment === undefined
    ? `Moment ${status === "Exhausted" ? "missing" : "not loaded"}`
    : `${entityDisplayName(moment, moments)} (${momentResolutionLabel(
      moment,
      resolutions?.get(moment.entityId),
    )})`;
}

function MomentSelect({
  label,
  value,
  moments,
  momentStatus,
  momentResolutions,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  moments: readonly Doc<"moments">[];
  momentStatus: PaginationStatus;
  momentResolutions?: ReadonlyMap<string, MomentResolution> | undefined;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const loaded = moments.some((item) => item.entityId === value);
  return (
    <label className="field">
      <span>{label}</span>
      <NativeSelect
        className="w-full"
        required
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        <NativeSelectOption value="">Choose a Moment</NativeSelectOption>
        {value !== "" && !loaded ? (
          <NativeSelectOption value={value}>
              Moment {momentStatus === "Exhausted" ? "missing" : "not loaded"}
          </NativeSelectOption>
        ) : null}
        {moments.map((moment) => (
          <NativeSelectOption key={moment.entityId} value={moment.entityId}>
            {momentOptionLabel(moment.entityId, moments, momentStatus, momentResolutions)}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </label>
  );
}

export function MomentCreateForm({
  project,
  timeline,
  onCreated,
  onDirtyChange,
  onPendingChange,
  onCancel,
}: MomentCreateFormProps) {
  const createMoment = useMutation(api.moments.create);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"exact" | "unresolved">("exact");
  const [date, setDate] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = name !== "" || date !== "" || kind !== "exact";
  useDirtyNotification(dirty, onDirtyChange);
  usePendingNotification(pending, onPendingChange);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    setPending(true);
    try {
      const id = await createMoment({
        projectId: project._id,
        timelineId: timeline._id,
        name,
        ...(kind === "exact" ? { date } : {}),
      });
      setName("");
      setDate("");
      setKind("exact");
      onCreated({ kind: "moment", id });
    } catch (cause) {
      setError(mutationMessage(cause, "We couldn't create the Moment. Please try again."));
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="create-moment-heading">
      <h3 id="create-moment-heading">Create Moment</h3>
      <form className="workspace-editor-form" onSubmit={(event) => void submit(event)}>
        <div className="workspace-editor-fields">
          <label className="field">
            <span>Moment name</span>
            <Input
              type="text"
              value={name}
              maxLength={100}
              required
              disabled={pending}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="field">
            <span>Initial authored specification</span>
            <NativeSelect
              className="w-full"
              value={kind}
              disabled={pending}
              onChange={(event) => {
                if (event.target.value === "exact" || event.target.value === "unresolved") {
                  setKind(event.target.value);
                }
              }}
            >
              <NativeSelectOption value="exact">Exact date</NativeSelectOption>
              <NativeSelectOption value="unresolved">Unresolved</NativeSelectOption>
            </NativeSelect>
          </label>
          {kind === "exact" ? (
            <label className="field">
              <span>Exact date</span>
              <Input
                type="date"
                required
                value={date}
                disabled={pending}
                onChange={(event) => setDate(event.target.value)}
              />
            </label>
          ) : (
            <p className="muted">
              Create it unresolved, then select the Moment to author bounds.
            </p>
          )}
        </div>
        {error ? <p className="error-message" role="alert">{error}</p> : null}
        <div className="workspace-editor-actions">
          <Button type="submit" disabled={pending}>
            {pending ? "Creating..." : "Create Moment"}
          </Button>
          {onCancel ? (
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={onCancel}
            >
              Cancel
            </Button>
          ) : null}
        </div>
      </form>
    </section>
  );
}

export function MomentOrderCreateForm({
  project,
  timeline,
  moments,
  momentStatus,
  momentResolutions,
  onCreated,
  onDirtyChange,
  onPendingChange,
  onCancel,
}: MomentOrderCreateFormProps) {
  const createOrder = useMutation(api.momentConstraints.create);
  const [subject, setSubject] = useState("");
  const [reference, setReference] = useState("");
  const [relation, setRelation] = useState<MomentRelation>("before");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = subject !== "" || reference !== "" || relation !== "before";
  useDirtyNotification(dirty, onDirtyChange);
  usePendingNotification(pending, onPendingChange);

  const first = moments[0]?.entityId ?? "";
  const selectedSubject = moments.some((item) => item.entityId === subject)
    ? subject
    : first;
  const selectedReference = moments.some((item) => item.entityId === reference)
    ? reference
    : moments[1]?.entityId ?? first;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    setPending(true);
    try {
      const id = await createOrder({
        projectId: project._id,
        timelineId: timeline._id,
        subjectEntityId: selectedSubject,
        relation,
        referenceEntityId: selectedReference,
      });
      setSubject("");
      setReference("");
      setRelation("before");
      onCreated({ kind: "order", id });
    } catch (cause) {
      setError(mutationMessage(
        cause,
        "We couldn't create the Moment relationship. Please try again.",
      ));
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="create-order-heading">
      <h3 id="create-order-heading">Create Moment relationship</h3>
      {moments.length === 0 ? (
        <p className="empty-state">
          {momentStatus === "Exhausted"
            ? "Create a Moment before adding a relationship."
            : "Moment choices are still loading."}
        </p>
      ) : (
        <form className="workspace-editor-form" onSubmit={(event) => void submit(event)}>
          {momentStatus !== "Exhausted" ? (
            <p className="muted">
              Moment choices are partial until all Moment pages are loaded.
            </p>
          ) : null}
          <div className="workspace-editor-fields">
            <MomentSelect
              label="Subject Moment"
              value={selectedSubject}
              moments={moments}
              momentStatus={momentStatus}
              momentResolutions={momentResolutions}
              disabled={pending}
              onChange={setSubject}
            />
            <label className="field">
              <span>Relationship</span>
              <NativeSelect
                className="w-full"
                value={relation}
                disabled={pending}
                onChange={(event) => {
                  const selected = relations.find(
                    (value) => value === event.target.value,
                  );
                  if (selected !== undefined) {
                    setRelation(selected);
                  }
                }}
              >
                {relations.map((value) => (
                  <NativeSelectOption key={value} value={value}>
                    {relationLabels[value]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <MomentSelect
              label="Reference Moment"
              value={selectedReference}
              moments={moments}
              momentStatus={momentStatus}
              momentResolutions={momentResolutions}
              disabled={pending}
              onChange={setReference}
            />
          </div>
          {error ? <p className="error-message" role="alert">{error}</p> : null}
          <div className="workspace-editor-actions">
            <Button type="submit" disabled={pending}>
              {pending ? "Creating..." : "Create relationship"}
            </Button>
            {onCancel ? (
              <Button
                type="button"
                variant="secondary"
                disabled={pending}
                onClick={onCancel}
              >
                Cancel
              </Button>
            ) : null}
          </div>
        </form>
      )}
    </section>
  );
}
