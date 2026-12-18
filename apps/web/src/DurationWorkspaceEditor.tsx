import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useMutation } from "convex/react";
import type { PaginationStatus } from "convex/react";
import {
  parseEntityId,
  type CalendarDurationBounds,
  type CalendarDurationComponent,
  type CalendarDurationUnit,
} from "@temporize/core";
import {
  deriveCalendarDuration,
  deriveIndependentCalendarDurationRange,
  evaluateBoundedCalendarDurationConstraint,
  evaluateCalendarDurationConstraint,
  parseIsoPlainDate,
} from "@temporize/engine";
import { api } from "../../../convex/_generated/api";
import type { Doc } from "../../../convex/_generated/dataModel";
import { Button } from "./components/ui/button";
import { Input } from "./components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "./components/ui/native-select";
import {
  authoredExactDate,
  entityDisplayName,
  momentResolutionLabel,
} from "./momentDisplay";
import type { MomentResolution } from "./momentDisplay";
import { describeDuration, type WorkspaceSelection } from "./workspaceModel";

const units: readonly CalendarDurationUnit[] = ["years", "months", "weeks", "days"];

export type DurationSelection = Extract<WorkspaceSelection, { kind: "duration" }>;
export type DurationRelationshipSelection = Extract<
  WorkspaceSelection,
  { kind: "duration-relationship" }
>;

export type DurationWorkspaceCreatedSelection =
  | DurationSelection
  | DurationRelationshipSelection;

export interface DurationWorkspaceEditorProps {
  project: Doc<"projects">;
  timeline: Doc<"timelines">;
  selection: DurationSelection | DurationRelationshipSelection | null;
  moments: readonly Doc<"moments">[];
  durations: readonly Doc<"durations">[];
  relationships: readonly Doc<"durationConstraints">[];
  momentResolutions?: ReadonlyMap<string, MomentResolution> | undefined;
  momentStatus: PaginationStatus;
  durationStatus: PaginationStatus;
  relationshipStatus: PaginationStatus;
  onDeleted: (
    selection: DurationSelection | DurationRelationshipSelection,
  ) => void;
  onDirtyChange: (dirty: boolean) => void;
  onPendingChange?: (pending: boolean) => void;
}

type CreateProps = {
  project: Doc<"projects">;
  timeline: Doc<"timelines">;
  onCreated: (selection: DurationWorkspaceCreatedSelection) => void;
  onDirtyChange: (dirty: boolean) => void;
  onPendingChange?: (pending: boolean) => void;
  onCancel?: () => void;
};

export type DurationCreateFormProps = CreateProps;
export type DurationRelationshipCreateFormProps = CreateProps & {
  moments: readonly Doc<"moments">[];
  durations: readonly Doc<"durations">[];
  momentResolutions?: ReadonlyMap<string, MomentResolution> | undefined;
  momentStatus: PaginationStatus;
  durationStatus: PaginationStatus;
};

type BoundDraft = {
  expression: { components: CalendarDurationComponent[] };
  inclusive: boolean;
};
type BoundsDraft = { minimum?: BoundDraft; maximum?: BoundDraft };
type MutableBounds =
  | { minimum: BoundDraft; maximum?: BoundDraft }
  | { minimum?: BoundDraft; maximum: BoundDraft };
type DurationKind = "exact" | "bounded" | "unresolved";
type DurationDraft = {
  name: string;
  components: CalendarDurationComponent[];
  bounds: BoundsDraft;
};
type RelationshipDraft = {
  startEntityId: string;
  endEntityId: string;
  durationEntityId: string;
};
type ConversionDraft = {
  kind: "" | "exact" | "bounded";
  components: CalendarDurationComponent[];
  bounds: BoundsDraft;
};

function cloneComponents(
  components: readonly CalendarDurationComponent[],
): CalendarDurationComponent[] {
  return components.map((component) => ({ ...component }));
}

function cloneBounds(bounds: CalendarDurationBounds | undefined): BoundsDraft {
  if (bounds === undefined) return {};
  const clone = (bound: {
    expression: { components: readonly CalendarDurationComponent[] };
    inclusive: boolean;
  } | undefined) => bound === undefined
    ? undefined
    : {
      ...bound,
      expression: { components: cloneComponents(bound.expression.components) },
    };
  const minimum = clone(bounds.minimum);
  const maximum = clone(bounds.maximum);
  return {
    ...(minimum === undefined ? {} : { minimum }),
    ...(maximum === undefined ? {} : { maximum }),
  };
}

function initialDurationDraft(duration: Doc<"durations">): DurationDraft {
  return {
    name: duration.name,
    components: cloneComponents(duration.components ?? [{ unit: "days", value: 1 }]),
    bounds: cloneBounds(duration.bounds),
  };
}

function checkedComponents(components: readonly CalendarDurationComponent[]) {
  if (components.length === 0) {
    throw new RangeError("Duration must contain at least one component.");
  }
  if (components.some((component) => !Number.isSafeInteger(component.value))) {
    throw new RangeError("Duration components must contain safe integers.");
  }
  return cloneComponents(components);
}

function checkedBounds(bounds: BoundsDraft): MutableBounds {
  if (!bounds.minimum && !bounds.maximum) {
    throw new RangeError("Add at least one minimum or maximum bound.");
  }
  const checked = (bound: BoundDraft | undefined) => bound === undefined
    ? undefined
    : {
      inclusive: bound.inclusive,
      expression: { components: checkedComponents(bound.expression.components) },
    };
  const minimum = checked(bounds.minimum);
  const maximum = checked(bounds.maximum);
  if (minimum !== undefined) {
    return { minimum, ...(maximum === undefined ? {} : { maximum }) };
  }
  if (maximum === undefined) {
    throw new RangeError("Add at least one minimum or maximum bound.");
  }
  return { maximum };
}

function useDirtyChange(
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
  useEffect(() => () => callbackRef.current(false), []);
}

function useTrackedPending(
  onPendingChange?: (pending: boolean) => void,
) {
  const [pending, setPendingState] = useState(false);
  const callbackRef = useRef(onPendingChange);
  const pendingRef = useRef(false);
  callbackRef.current = onPendingChange;
  useEffect(() => callbackRef.current?.(pendingRef.current), [onPendingChange]);
  useEffect(() => () => callbackRef.current?.(false), []);
  const setPending = useCallback((value: boolean) => {
    pendingRef.current = value;
    setPendingState(value);
    callbackRef.current?.(value);
  }, []);
  return [pending, setPending] as const;
}

function ErrorMessage({ error }: { error: string | null }) {
  return error ? <p className="error-message" role="alert">{error}</p> : null;
}

function confirmDiscardDraft(dirty: boolean, label: string): boolean {
  return !dirty || window.confirm(
    `Discard unsaved ${label} changes before deleting?`,
  );
}

function MissingSelection({
  kind,
  status,
}: {
  kind: "Duration" | "Duration relationship";
  status: string;
}) {
  return (
    <p className="empty-state">
      {status === "Exhausted"
        ? `${kind} no longer exists.`
        : `${kind} has not loaded yet. Finish loading this collection to locate it.`}
    </p>
  );
}

function BoundsFields({
  bounds,
  onChange,
  disabled,
  suffix = "",
  requireEntry = false,
}: {
  bounds: BoundsDraft;
  onChange: (bounds: BoundsDraft) => void;
  disabled: boolean;
  suffix?: string;
  requireEntry?: boolean;
}) {
  return (
    <fieldset className="duration-bounds" disabled={disabled}>
      <legend>Duration bounds{suffix}</legend>
      {(["minimum", "maximum"] as const).map((key) => {
        const label = key === "minimum" ? "Minimum" : "Maximum";
        const bound = bounds[key];
        const setBound = (next: BoundDraft | undefined) => {
          const updated = { ...bounds };
          if (next) updated[key] = next;
          else delete updated[key];
          onChange(updated);
        };
        return (
          <div key={key}>
            <label>
              <Input
                className="h-4 w-4 min-h-0 shrink-0 p-0"
                type="checkbox"
                checked={bound !== undefined}
                onChange={(event) => setBound(event.target.checked ? {
                  expression: {
                    components: [{ unit: "days", value: requireEntry ? NaN : 1 }],
                  },
                  inclusive: true,
                } : undefined)}
              />
              {label} bound{suffix}
            </label>
            {bound ? (
              <fieldset>
                <legend>{label} components{suffix}</legend>
                {bound.expression.components.map((component, index) => (
                  <div className="duration-component" key={index}>
                    <label className="field">
                      <span>{label} component {index + 1} value{suffix}</span>
                      <Input
                        type="number"
                        step="1"
                        required
                        value={Number.isNaN(component.value) ? "" : component.value}
                        onChange={(event) => {
                          const value = event.currentTarget.valueAsNumber;
                          setBound({
                            ...bound,
                            expression: {
                              components: bound.expression.components.map(
                                (item, position) =>
                                  position === index ? { ...item, value } : item,
                              ),
                            },
                          });
                        }}
                      />
                    </label>
                    <label className="field">
                      <span>{label} component {index + 1} unit{suffix}</span>
                      <NativeSelect
                        className="w-full"
                        value={component.unit}
                        onChange={(event) => {
                          const unit = units.find(
                            (item) => item === event.target.value,
                          );
                          if (unit) setBound({
                            ...bound,
                            expression: {
                              components: bound.expression.components.map(
                                (item, position) =>
                                  position === index ? { ...item, unit } : item,
                              ),
                            },
                          });
                        }}
                      >
                        {units.map((unit) => (
                          <NativeSelectOption key={unit} value={unit}>
                            {unit}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </label>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={bound.expression.components.length === 1}
                      aria-label={`Remove ${key} component ${index + 1}${suffix}`}
                      onClick={() => setBound({
                        ...bound,
                        expression: {
                          components: bound.expression.components.filter(
                            (_, position) => position !== index,
                          ),
                        },
                      })}
                    >
                      Remove
                    </Button>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  aria-label={`Add ${key} component${suffix}`}
                  onClick={() => setBound({
                    ...bound,
                    expression: {
                      components: [
                        ...bound.expression.components,
                        { unit: "days", value: requireEntry ? NaN : 1 },
                      ],
                    },
                  })}
                >
                  Add component
                </Button>
                <label className="field">
                  <span>{label} boundary{suffix}</span>
                  <NativeSelect
                    className="w-full"
                    value={bound.inclusive ? "inclusive" : "exclusive"}
                    onChange={(event) => setBound({
                      ...bound,
                      inclusive: event.target.value === "inclusive",
                    })}
                  >
                    <NativeSelectOption value="inclusive">Inclusive</NativeSelectOption>
                    <NativeSelectOption value="exclusive">Exclusive</NativeSelectOption>
                  </NativeSelect>
                </label>
              </fieldset>
            ) : null}
          </div>
        );
      })}
    </fieldset>
  );
}

function ComponentFields({
  components,
  onChange,
  disabled,
}: {
  components: CalendarDurationComponent[];
  onChange: (components: CalendarDurationComponent[]) => void;
  disabled: boolean;
}) {
  return (
    <div className="duration-components">
      {components.map((component, index) => (
        <div className="duration-component" key={index}>
          <label className="field">
            <span>Component {index + 1} value</span>
            <Input
              type="number"
              step="1"
              required
              disabled={disabled}
              value={Number.isNaN(component.value) ? "" : component.value}
              onChange={(event) => {
                const value = event.currentTarget.valueAsNumber;
                onChange(components.map((item, position) =>
                  position === index ? { ...item, value } : item));
              }}
            />
          </label>
          <label className="field">
            <span>Component {index + 1} unit</span>
            <NativeSelect
              className="w-full"
              value={component.unit}
              disabled={disabled}
              onChange={(event) => {
                const unit = units.find((item) => item === event.target.value);
                if (unit) onChange(components.map((item, position) =>
                  position === index ? { ...item, unit } : item));
              }}
            >
              {units.map((unit) => (
                <NativeSelectOption key={unit} value={unit}>{unit}</NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <Button
            type="button"
            variant="outline"
            disabled={disabled || components.length === 1}
            aria-label={`Remove component ${index + 1}`}
            onClick={() => onChange(
              components.filter((_, position) => position !== index),
            )}
          >
            Remove
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        onClick={() => onChange([...components, { unit: "days", value: 1 }])}
      >
        Add component
      </Button>
    </div>
  );
}

function DurationCreateEditor({
  project,
  timeline,
  onCreated,
  onDirtyChange,
  onPendingChange,
  onCancel,
}: DurationCreateFormProps) {
  const createExact = useMutation(api.durations.create);
  const createBounded = useMutation(api.durations.createBounded);
  const createUnresolved = useMutation(api.durations.createUnresolved);
  const [initial] = useState<DurationDraft>(() => ({
    name: "",
    components: [{ unit: "days", value: 1 }],
    bounds: {},
  }));
  const [draft, setDraft] = useState(initial);
  const [kind, setKind] = useState<DurationKind>("exact");
  const [pending, setPending] = useTrackedPending(onPendingChange);
  const [error, setError] = useState<string | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial) || kind !== "exact";
  useDirtyChange(dirty, onDirtyChange);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const args = { projectId: project._id, timelineId: timeline._id, name: draft.name };
      const id = kind === "unresolved"
        ? await createUnresolved(args)
        : kind === "bounded"
          ? await createBounded({ ...args, bounds: checkedBounds(draft.bounds) })
          : await createExact({ ...args, components: checkedComponents(draft.components) });
      setDraft(initial);
      setKind("exact");
      onCreated({ kind: "duration", id });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Duration creation failed.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="workspace-editor-form" onSubmit={(event) => void submit(event)}>
      <h3>Create Duration</h3>
      <p className="muted">
        Components are applied in order to the start Moment in a relationship.
      </p>
      <ErrorMessage error={error} />
      <div className="workspace-editor-fields">
        <label className="field">
          <span>Duration name</span>
          <Input
            value={draft.name}
            maxLength={100}
            required
            disabled={pending}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
        </label>
        <label className="field">
          <span>Duration type</span>
          <NativeSelect
            className="w-full"
            value={kind}
            disabled={pending}
            onChange={(event) => setKind(event.target.value as DurationKind)}
          >
            <NativeSelectOption value="exact">Exact</NativeSelectOption>
            <NativeSelectOption value="bounded">Bounded</NativeSelectOption>
            <NativeSelectOption value="unresolved">Unresolved</NativeSelectOption>
          </NativeSelect>
        </label>
      </div>
      {kind === "exact" ? (
        <ComponentFields
          components={draft.components}
          disabled={pending}
          onChange={(components) => setDraft({ ...draft, components })}
        />
      ) : kind === "bounded" ? (
        <BoundsFields
          bounds={draft.bounds}
          disabled={pending}
          onChange={(bounds) => setDraft({ ...draft, bounds })}
        />
      ) : <p className="muted">No calendar value is specified yet.</p>}
      <div className="workspace-editor-actions">
        <Button type="submit" disabled={pending}>
          {pending ? "Creating..." : "Create Duration"}
        </Button>
        {onCancel ? (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={onCancel}
          >
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function DurationSelectedEditor({
  project,
  timeline,
  duration,
  onDeleted,
  onDirtyChange,
  onPendingChange,
}: Pick<
  DurationWorkspaceEditorProps,
  "project" | "timeline" | "onDeleted" | "onDirtyChange" | "onPendingChange"
> & {
  duration: Doc<"durations">;
}) {
  const updateExact = useMutation(api.durations.update);
  const updateBounded = useMutation(api.durations.updateBounded);
  const updateUnresolved = useMutation(api.durations.updateUnresolved);
  const convertDuration = useMutation(api.durations.convert);
  const removeDuration = useMutation(api.durations.remove);
  const persisted = JSON.stringify(initialDurationDraft(duration));
  const localSaveRef = useRef<{
    previous: string;
    expected: string;
  } | null>(null);
  const [baseline, setBaseline] = useState(persisted);
  const [draft, setDraft] = useState<DurationDraft>(() => initialDurationDraft(duration));
  const [conversion, setConversion] = useState<ConversionDraft>({
    kind: "",
    components: [{ unit: "days", value: NaN }],
    bounds: {},
  });
  const [pending, setPending] = useTrackedPending(onPendingChange);
  const [error, setError] = useState<string | null>(null);
  const [conversionError, setConversionError] = useState<string | null>(null);
  const draftDirty = JSON.stringify(draft) !== baseline;
  const conversionDirty = conversion.kind !== "" ||
    conversion.components.length !== 1 ||
    !Number.isNaN(conversion.components[0]?.value) ||
    Object.keys(conversion.bounds).length !== 0;
  useDirtyChange(draftDirty || conversionDirty, onDirtyChange);
  useEffect(() => {
    if (JSON.stringify(draft) !== baseline) return;
    const localSave = localSaveRef.current;
    if (localSave !== null) {
      if (persisted === localSave.previous) return;
      localSaveRef.current = null;
      if (persisted === localSave.expected) return;
    }
    if (persisted === baseline) return;
    setDraft(initialDurationDraft(duration));
    setBaseline(persisted);
  }, [baseline, draft, duration, persisted]);

  const validSpecification =
    Number(duration.components !== undefined) +
    Number(duration.bounds !== undefined) +
    Number(duration.unresolved === true) === 1;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const args = {
        projectId: project._id,
        timelineId: timeline._id,
        durationId: duration._id,
        name: draft.name,
      };
      if (duration.unresolved === true) {
        await updateUnresolved(args);
      } else if (duration.bounds !== undefined) {
        await updateBounded({ ...args, bounds: checkedBounds(draft.bounds) });
      } else {
        await updateExact({
          ...args,
          components: checkedComponents(draft.components),
        });
      }
      const next = JSON.stringify({ ...draft });
      localSaveRef.current = { previous: persisted, expected: next };
      setBaseline(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Duration update failed.");
    } finally {
      setPending(false);
    }
  }

  async function convert(
    specification:
      | { kind: "exact"; components: CalendarDurationComponent[] }
      | { kind: "bounded"; bounds: MutableBounds }
      | { kind: "unresolved" },
  ) {
    setConversionError(null);
    setPending(true);
    try {
      await convertDuration({
        projectId: project._id,
        timelineId: timeline._id,
        durationId: duration._id,
        specification,
      });
      setConversion({
        kind: "",
        components: [{ unit: "days", value: NaN }],
        bounds: {},
      });
    } catch (cause) {
      setConversionError(
        cause instanceof Error ? cause.message : "Duration conversion failed.",
      );
    } finally {
      setPending(false);
    }
  }

  async function convertDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draftDirty) {
      setConversionError("Save pending edits before converting.");
      return;
    }
    try {
      if (conversion.kind === "exact") {
        await convert({
          kind: "exact",
          components: checkedComponents(conversion.components),
        });
      } else if (conversion.kind === "bounded") {
        await convert({ kind: "bounded", bounds: checkedBounds(conversion.bounds) });
      }
    } catch (cause) {
      setConversionError(
        cause instanceof Error ? cause.message : "Duration conversion failed.",
      );
    }
  }

  if (!validSpecification) {
    return (
      <>
        <h3>Edit Duration</h3>
        <p className="error-message" role="alert">
          Duration {duration.name} has an invalid specification and cannot be edited.
        </p>
        <DeleteButton
          disabled={pending}
          label={`Delete ${duration.name}`}
          onClick={async () => {
            if (!confirmDiscardDraft(
              draftDirty || conversionDirty,
              `Duration "${duration.name}"`,
            )) return;
            setPending(true);
            setError(null);
            try {
              await removeDuration({
                projectId: project._id,
                timelineId: timeline._id,
                durationId: duration._id,
              });
              onDeleted({ kind: "duration", id: duration._id });
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : "Duration deletion failed.");
            } finally {
              setPending(false);
            }
          }}
        >
          Delete
        </DeleteButton>
        <ErrorMessage error={error} />
      </>
    );
  }

  return (
    <>
      <form
        className="workspace-editor-form"
        aria-label={`Edit Duration ${duration.name}`}
        onSubmit={(event) => void save(event)}
      >
        <h3>Edit Duration</h3>
        <p className="muted">{describeDuration(duration)}</p>
        <ErrorMessage error={error} />
        <label className="field">
          <span>Duration name</span>
          <Input
            value={draft.name}
            maxLength={100}
            required
            disabled={pending}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
        </label>
        {duration.unresolved === true ? (
          <p className="muted">Unresolved — no calendar value specified.</p>
        ) : duration.bounds !== undefined ? (
          <BoundsFields
            bounds={draft.bounds}
            disabled={pending}
            onChange={(bounds) => setDraft({ ...draft, bounds })}
          />
        ) : (
          <ComponentFields
            components={draft.components}
            disabled={pending}
            onChange={(components) => setDraft({ ...draft, components })}
          />
        )}
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving..." : "Save"}
        </Button>
      </form>
      <DeleteButton
        disabled={pending}
        label={`Delete ${duration.name}`}
        onClick={async () => {
          if (!confirmDiscardDraft(
            draftDirty || conversionDirty,
            `Duration "${duration.name}"`,
          )) return;
          setError(null);
          setPending(true);
          try {
            await removeDuration({
              projectId: project._id,
              timelineId: timeline._id,
              durationId: duration._id,
            });
            onDeleted({ kind: "duration", id: duration._id });
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Duration deletion failed.");
          } finally {
            setPending(false);
          }
        }}
      >
        Delete
      </DeleteButton>
      <details>
        <summary>Convert Duration</summary>
        <p className="muted">
          Conversion replaces the saved specification but preserves references.
          {duration.bounds !== undefined
            ? " Selecting a bound as exact discards endpoint inclusivity."
            : ""}
          {draftDirty ? " Save pending edits before converting." : ""}
        </p>
        <ErrorMessage error={conversionError} />
        {duration.unresolved === true ? (
          <form
            className="workspace-editor-form"
            onSubmit={(event) => void convertDraft(event)}
          >
            <label className="field">
              <span>Convert to</span>
              <NativeSelect
                className="w-full"
                value={conversion.kind}
                disabled={pending || draftDirty}
                onChange={(event) => setConversion({
                  ...conversion,
                  kind: event.target.value as ConversionDraft["kind"],
                })}
              >
                <NativeSelectOption value="">Choose a type</NativeSelectOption>
                <NativeSelectOption value="exact">Exact</NativeSelectOption>
                <NativeSelectOption value="bounded">Bounded</NativeSelectOption>
              </NativeSelect>
            </label>
            {conversion.kind === "exact" ? (
              <ComponentFields
                components={conversion.components}
                disabled={pending || draftDirty}
                onChange={(components) => setConversion({ ...conversion, components })}
              />
            ) : conversion.kind === "bounded" ? (
              <BoundsFields
                bounds={conversion.bounds}
                disabled={pending || draftDirty}
                requireEntry
                onChange={(bounds) => setConversion({ ...conversion, bounds })}
              />
            ) : null}
            <Button
              type="submit"
              variant="outline"
              disabled={pending || draftDirty || conversion.kind === ""}
            >
              Convert
            </Button>
          </form>
        ) : duration.components !== undefined ? (
          <Button
            type="button"
            variant="outline"
            disabled={pending || draftDirty}
            onClick={() => {
              const components = duration.components!;
              const bound = { expression: { components }, inclusive: true };
              void convert({
                kind: "bounded",
                bounds: { minimum: bound, maximum: bound },
              });
            }}
          >
            Convert to bounded using saved expression
          </Button>
        ) : (["minimum", "maximum"] as const).map((side) => {
          const bound = duration.bounds?.[side];
          return bound ? (
            <Button
              key={side}
              type="button"
              variant="outline"
              disabled={pending || draftDirty}
              onClick={() => void convert({
                kind: "exact",
                components: cloneComponents(bound.expression.components),
              })}
            >
              Convert to exact using saved {side}
            </Button>
          ) : null;
        })}
        {duration.unresolved !== true ? (
          <Button
            type="button"
            variant="outline"
            disabled={pending || draftDirty}
            onClick={() => void convert({ kind: "unresolved" })}
          >
            Convert to unresolved (discard saved specification)
          </Button>
        ) : null}
      </details>
    </>
  );
}

function authoredDateRange(moment: Doc<"moments">) {
  const exact = authoredExactDate(moment);
  if (exact !== undefined) {
    return {
      lower: { value: exact, inclusive: true },
      upper: { value: exact, inclusive: true },
    };
  }
  if (moment.specifications?.length !== 1) return undefined;
  const specification = moment.specifications[0];
  if (specification?.kind !== "bounded") return undefined;
  const { minimum, maximum } = specification.range;
  if (minimum?.kind !== "value" || maximum?.kind !== "value") return undefined;
  return {
    lower: { value: minimum.value, inclusive: minimum.inclusive },
    upper: { value: maximum.value, inclusive: maximum.inclusive },
  };
}

function parseAuthoredDateRange(
  range: NonNullable<ReturnType<typeof authoredDateRange>>,
) {
  return {
    lower: { ...range.lower, value: parseIsoPlainDate(range.lower.value) },
    upper: { ...range.upper, value: parseIsoPlainDate(range.upper.value) },
  };
}

function durationRelationshipName(
  relationship: Doc<"durationConstraints">,
  moments: readonly Doc<"moments">[],
  durations: readonly Doc<"durations">[],
  momentStatus: string,
  durationStatus: string,
) {
  const start = moments.find((item) => item.entityId === relationship.startEntityId);
  const end = moments.find((item) => item.entityId === relationship.endEntityId);
  const duration = durations.find((item) => item.entityId === relationship.durationEntityId);
  const missingMoment = momentStatus === "Exhausted" ? "Missing Moment" : "Moment not loaded";
  const missingDuration = durationStatus === "Exhausted" ? "Missing Duration" : "Duration not loaded";
  return `${start ? entityDisplayName(start, moments) : missingMoment} + ${
    duration ? entityDisplayName(duration, durations) : missingDuration
  } = ${end ? entityDisplayName(end, moments) : missingMoment}`;
}

function relationshipDiagnostics({
  relationship,
  moments,
  durations,
  momentResolutions,
  momentStatus,
  durationStatus,
  relationshipStatus,
}: {
  relationship: Doc<"durationConstraints">;
  moments: readonly Doc<"moments">[];
  durations: readonly Doc<"durations">[];
  momentResolutions?: ReadonlyMap<string, MomentResolution> | undefined;
  momentStatus: string;
  durationStatus: string;
  relationshipStatus: string;
}): {
  result: string;
  elapsedDays?: number;
  elapsedError?: string;
  envelope?: { lower: number; upper: number };
  envelopeError?: string;
} {
  const start = moments.find((item) => item.entityId === relationship.startEntityId);
  const end = moments.find((item) => item.entityId === relationship.endEntityId);
  const duration = durations.find(
    (item) => item.entityId === relationship.durationEntityId,
  );
  let elapsedDays: number | undefined;
  let elapsedError: string | undefined;
  let envelope: { lower: number; upper: number } | undefined;
  let envelopeError: string | undefined;
  const startDate = start && authoredExactDate(start);
  const endDate = end && authoredExactDate(end);
  const resolvedStartDate =
    start && (momentResolutions?.get(start.entityId)?.date ?? startDate);
  const resolvedEndDate =
    end && (momentResolutions?.get(end.entityId)?.date ?? endDate);
  const conditional = Boolean(
    (start && momentResolutions?.get(start.entityId)?.conditional) ||
    (end && momentResolutions?.get(end.entityId)?.conditional),
  );

  if (start && end && startDate !== undefined && endDate !== undefined) {
    try {
      const derived = deriveCalendarDuration(
        { kind: "moment", id: parseEntityId(start.entityId) },
        { kind: "moment", id: parseEntityId(end.entityId) },
        parseIsoPlainDate(startDate),
        parseIsoPlainDate(endDate),
      );
      if (derived.kind === "resolved") elapsedDays = derived.elapsedDays;
    } catch (cause) {
      if (!(cause instanceof RangeError)) throw cause;
      elapsedError = `Cannot calculate elapsed calendar days: ${cause.message}`;
    }
  }
  if (start && end && start.entityId !== end.entityId &&
      (startDate === undefined || endDate === undefined)) {
    const startRange = authoredDateRange(start);
    const endRange = authoredDateRange(end);
    if (startRange && endRange) {
      try {
        const derived = deriveIndependentCalendarDurationRange(
          { kind: "moment", id: parseEntityId(start.entityId) },
          { kind: "moment", id: parseEntityId(end.entityId) },
          parseAuthoredDateRange(startRange),
          parseAuthoredDateRange(endRange),
        );
        if (derived.kind === "resolved") {
          envelope = { lower: derived.range.lower.value, upper: derived.range.upper.value };
        } else if (derived.reason === "empty-or-nonrepresentable-range") {
          envelopeError = "Cannot calculate authored-input elapsed-day envelope: " +
            "a date range is empty or cannot be represented.";
        }
      } catch (cause) {
        if (!(cause instanceof RangeError)) throw cause;
        envelopeError =
          `Cannot calculate authored-input elapsed-day envelope: ${cause.message}`;
      }
    }
  }

  let result = "Load referenced items to calculate this relationship.";
  const complete = momentStatus === "Exhausted" &&
    durationStatus === "Exhausted" &&
    relationshipStatus === "Exhausted";
  if (!complete) {
    result = "Load all Moments, Durations, and duration relationships to calculate complete diagnostics.";
  } else if (duration &&
    Number(duration.components !== undefined) + Number(duration.bounds !== undefined) +
      Number(duration.unresolved === true) !== 1) {
    result = "Cannot calculate relationship because the Duration has an invalid specification.";
  } else if (duration?.unresolved === true && start && end) {
    result = "This relationship is unresolved because the Duration is unresolved.";
  } else if (start && end && duration && resolvedStartDate !== undefined) {
    try {
      const constraint = {
        id: parseEntityId(relationship.constraintId),
        start: { kind: "moment" as const, id: parseEntityId(start.entityId) },
        end: { kind: "moment" as const, id: parseEntityId(end.entityId) },
        duration: { kind: "duration" as const, id: parseEntityId(duration.entityId) },
        provenance: relationship.provenance,
      };
      const base = {
        id: parseEntityId(duration.entityId),
        kind: "duration" as const,
        name: duration.name,
        provenance: duration.provenance,
      };
      if (duration.bounds) {
        const evaluation = evaluateBoundedCalendarDurationConstraint(
          constraint,
          { ...base, bounds: checkedBounds(duration.bounds) },
          parseIsoPlainDate(resolvedStartDate),
          resolvedEndDate === undefined ? undefined : parseIsoPlainDate(resolvedEndDate),
        );
        if (evaluation.kind === "unresolved") {
          result = "This relationship is unresolved.";
        } else {
          const { lower, upper } = evaluation.evaluation.range;
          const range = [
            lower ? `${lower.inclusive ? "on or after" : "after"} ${lower.value.toString()}` : "",
            upper ? `${upper.inclusive ? "on or before" : "before"} ${upper.value.toString()}` : "",
          ].filter(Boolean).join(" and ");
          result = `${evaluation.kind === "consistent"
            ? conditional ? "This relationship is conditionally consistent" : "This relationship is consistent"
            : evaluation.kind === "derived"
              ? conditional ? "This relationship has a conditionally derived end range" : "This relationship has a derived end range"
              : "This relationship conflicts"}: expected ${range}.`;
        }
      } else if (duration.components) {
        const evaluation = evaluateCalendarDurationConstraint(
          constraint,
          { ...base, expression: { components: duration.components } },
          parseIsoPlainDate(resolvedStartDate),
          resolvedEndDate === undefined ? undefined : parseIsoPlainDate(resolvedEndDate),
        );
        result = evaluation.kind === "unresolved"
          ? "This relationship remains unresolved because its Duration has no usable anchor."
          : evaluation.kind === "derived"
            ? `${conditional ? "This relationship conditionally derives" : "This relationship derives"} end date ${evaluation.expectedEnd.toString()}.`
            : `${evaluation.kind === "consistent"
              ? conditional
                ? "This relationship is conditionally consistent with the resolved Moment dates"
                : "This relationship is consistent with the resolved Moment dates"
              : "This relationship conflicts"}: expected ${evaluation.expectedEnd.toString()}.`;
      } else {
        result = "Cannot calculate relationship because the Duration has no specification.";
      }
    } catch (cause) {
      if (!(cause instanceof RangeError)) throw cause;
      result = `Cannot calculate relationship: ${cause.message}`;
    }
  } else if (start && end && duration) {
    result = "This relationship remains unresolved because the dependency graph has not determined the start Moment.";
  } else if (momentStatus === "Exhausted" && durationStatus === "Exhausted") {
    result = "Cannot calculate relationship because a referenced item is missing.";
  }
  return {
    result,
    ...(elapsedDays === undefined ? {} : { elapsedDays }),
    ...(elapsedError === undefined ? {} : { elapsedError }),
    ...(envelope === undefined ? {} : { envelope }),
    ...(envelopeError === undefined ? {} : { envelopeError }),
  };
}

function RelationshipReferenceFields({
  draft,
  onChange,
  moments,
  durations,
  momentResolutions,
  momentStatus,
  durationStatus,
  disabled,
  idPrefix,
}: {
  draft: RelationshipDraft;
  onChange: (draft: RelationshipDraft) => void;
  moments: readonly Doc<"moments">[];
  durations: readonly Doc<"durations">[];
  momentResolutions?: ReadonlyMap<string, MomentResolution> | undefined;
  momentStatus: string;
  durationStatus: string;
  disabled: boolean;
  idPrefix: string;
}) {
  const missingMoment = momentStatus === "Exhausted" ? "Missing Moment" : "Moment not loaded";
  const missingDuration = durationStatus === "Exhausted"
    ? "Missing Duration"
    : "Duration not loaded";
  const momentOptions = (selectedId: string) => (
    <>
      {selectedId && !moments.some((moment) => moment.entityId === selectedId) ? (
        <NativeSelectOption value={selectedId}>{missingMoment}</NativeSelectOption>
      ) : null}
      {moments.map((moment) => (
        <NativeSelectOption key={moment.entityId} value={moment.entityId}>
          {entityDisplayName(moment, moments)}
        </NativeSelectOption>
      ))}
    </>
  );
  const momentHint = (id: string) => {
    const moment = moments.find((item) => item.entityId === id);
    return moment
      ? momentResolutionLabel(moment, momentResolutions?.get(id))
      : missingMoment;
  };
  const durationHint = (id: string) => {
    const duration = durations.find((item) => item.entityId === id);
    return duration ? describeDuration(duration) : missingDuration;
  };

  return (
    <div className="create-constraint">
      <label className="field">
        <span>Start Moment</span>
        <NativeSelect
          className="w-full"
          aria-label="Start Moment"
          aria-describedby={`${idPrefix}-start-hint`}
          required
          value={draft.startEntityId}
          disabled={disabled}
          onChange={(event) => onChange({
            ...draft,
            startEntityId: event.target.value,
          })}
        >
          <NativeSelectOption value="">Choose a Moment</NativeSelectOption>
          {momentOptions(draft.startEntityId)}
        </NativeSelect>
        <small id={`${idPrefix}-start-hint`} className="field-hint">
          {momentHint(draft.startEntityId)}
        </small>
      </label>
      <label className="field">
        <span>Duration</span>
        <NativeSelect
          className="w-full"
          aria-label="Duration"
          aria-describedby={`${idPrefix}-duration-hint`}
          required
          value={draft.durationEntityId}
          disabled={disabled}
          onChange={(event) => onChange({
            ...draft,
            durationEntityId: event.target.value,
          })}
        >
          <NativeSelectOption value="">Choose a Duration</NativeSelectOption>
          {draft.durationEntityId &&
          !durations.some((item) => item.entityId === draft.durationEntityId) ? (
            <NativeSelectOption value={draft.durationEntityId}>
              {missingDuration}
            </NativeSelectOption>
          ) : null}
          {durations.map((duration) => (
            <NativeSelectOption key={duration.entityId} value={duration.entityId}>
              {entityDisplayName(duration, durations)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <small id={`${idPrefix}-duration-hint`} className="field-hint">
          {durationHint(draft.durationEntityId)}
        </small>
      </label>
      <label className="field">
        <span>End Moment</span>
        <NativeSelect
          className="w-full"
          aria-label="End Moment"
          aria-describedby={`${idPrefix}-end-hint`}
          required
          value={draft.endEntityId}
          disabled={disabled}
          onChange={(event) => onChange({
            ...draft,
            endEntityId: event.target.value,
          })}
        >
          <NativeSelectOption value="">Choose a Moment</NativeSelectOption>
          {momentOptions(draft.endEntityId)}
        </NativeSelect>
        <small id={`${idPrefix}-end-hint`} className="field-hint">
          {momentHint(draft.endEntityId)}
        </small>
      </label>
    </div>
  );
}

function RelationshipCreateEditor({
  project,
  timeline,
  moments,
  durations,
  momentResolutions,
  momentStatus,
  durationStatus,
  onCreated,
  onDirtyChange,
  onPendingChange,
  onCancel,
}: DurationRelationshipCreateFormProps) {
  const createRelationship = useMutation(api.durations.createConstraint);
  const [initial] = useState<RelationshipDraft>(() => ({
    startEntityId: moments[0]?.entityId ?? "",
    durationEntityId: durations[0]?.entityId ?? "",
    endEntityId: moments[1]?.entityId ?? moments[0]?.entityId ?? "",
  }));
  const [draft, setDraft] = useState(initial);
  const [pending, setPending] = useTrackedPending(onPendingChange);
  const [error, setError] = useState<string | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  useDirtyChange(dirty, onDirtyChange);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const id = await createRelationship({
        projectId: project._id,
        timelineId: timeline._id,
        ...draft,
      });
      setDraft(initial);
      onCreated({ kind: "duration-relationship", id });
    } catch (cause) {
      setError(cause instanceof Error
        ? cause.message
        : "Duration relationship creation failed.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className="workspace-editor-form"
      aria-label="Create Duration relationship"
      onSubmit={(event) => void submit(event)}
    >
      <h3>Create Duration relationship</h3>
      <ErrorMessage error={error} />
      {moments.length === 0 || durations.length === 0 ? (
        <p className="empty-state">
          {(moments.length === 0 && momentStatus !== "Exhausted") ||
          (durations.length === 0 && durationStatus !== "Exhausted")
            ? "Load Moments and Durations to create a relationship."
            : "Add a Moment and a Duration to create a relationship."}
        </p>
      ) : (
        <>
          {momentStatus !== "Exhausted" || durationStatus !== "Exhausted" ? (
            <p className="muted">Reference choices are incomplete until pagination ends.</p>
          ) : null}
          <RelationshipReferenceFields
            draft={draft}
            onChange={setDraft}
            moments={moments}
            durations={durations}
            momentResolutions={momentResolutions}
            momentStatus={momentStatus}
            durationStatus={durationStatus}
            disabled={pending}
            idPrefix="create-duration-relationship"
          />
          <div className="workspace-editor-actions">
            <Button type="submit" disabled={pending}>
              {pending ? "Creating..." : "Create relationship"}
            </Button>
            {onCancel ? (
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={onCancel}
              >
                Cancel
              </Button>
            ) : null}
          </div>
        </>
      )}
    </form>
  );
}

function RelationshipSelectedEditor({
  project,
  timeline,
  moments,
  durations,
  relationship,
  relationships,
  momentResolutions,
  momentStatus,
  durationStatus,
  relationshipStatus,
  onDeleted,
  onDirtyChange,
  onPendingChange,
}: DurationWorkspaceEditorProps & {
  relationship: Doc<"durationConstraints">;
}) {
  const updateRelationship = useMutation(api.durations.updateConstraint);
  const removeRelationship = useMutation(api.durations.removeConstraint);
  const persisted = JSON.stringify({
    startEntityId: relationship.startEntityId,
    endEntityId: relationship.endEntityId,
    durationEntityId: relationship.durationEntityId,
  });
  const localSaveRef = useRef<{
    previous: string;
    expected: string;
  } | null>(null);
  const [baseline, setBaseline] = useState(persisted);
  const [draft, setDraft] = useState<RelationshipDraft>(() => ({
    startEntityId: relationship.startEntityId,
    endEntityId: relationship.endEntityId,
    durationEntityId: relationship.durationEntityId,
  }));
  const [pending, setPending] = useTrackedPending(onPendingChange);
  const [error, setError] = useState<string | null>(null);
  useDirtyChange(JSON.stringify(draft) !== baseline, onDirtyChange);
  useEffect(() => {
    if (JSON.stringify(draft) !== baseline) return;
    const localSave = localSaveRef.current;
    if (localSave !== null) {
      if (persisted === localSave.previous) return;
      localSaveRef.current = null;
      if (persisted === localSave.expected) return;
    }
    if (persisted === baseline) return;
    setDraft({
      startEntityId: relationship.startEntityId,
      endEntityId: relationship.endEntityId,
      durationEntityId: relationship.durationEntityId,
    });
    setBaseline(persisted);
  }, [baseline, draft, persisted, relationship]);

  const selectedDuration = durations.find(
    (item) => item.entityId === draft.durationEntityId,
  );
  const diagnostics = relationshipDiagnostics({
    relationship,
    moments,
    durations,
    momentResolutions,
    momentStatus,
    durationStatus,
    relationshipStatus,
  });
  const name = durationRelationshipName(
    relationship,
    moments,
    durations,
    momentStatus,
    durationStatus,
  );
  const duplicate = relationships.some((other) =>
    other._id !== relationship._id &&
    other.startEntityId === relationship.startEntityId &&
    other.endEntityId === relationship.endEntityId &&
    other.durationEntityId === relationship.durationEntityId,
  );
  const accessibleName = duplicate ? `${name} (${relationship.constraintId})` : name;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      await updateRelationship({
        projectId: project._id,
        timelineId: timeline._id,
        constraintId: relationship.constraintId,
        ...draft,
      });
      const next = JSON.stringify(draft);
      localSaveRef.current = { previous: persisted, expected: next };
      setBaseline(next);
    } catch (cause) {
      setError(cause instanceof Error
        ? cause.message
        : "Duration relationship update failed.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <form
        className="workspace-editor-form"
        aria-label={`Edit Duration relationship ${accessibleName}`}
        onSubmit={(event) => void save(event)}
      >
        <h3>Edit Duration relationship</h3>
        <p>{name}</p>
        <ErrorMessage error={error} />
        <RelationshipReferenceFields
          draft={draft}
          onChange={setDraft}
          moments={moments}
          durations={durations}
          momentResolutions={momentResolutions}
          momentStatus={momentStatus}
          durationStatus={durationStatus}
          disabled={pending}
          idPrefix={`duration-relationship-${relationship._id}`}
        />
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving..." : "Save"}
        </Button>
      </form>
      {selectedDuration ? (
        <RelationshipDurationNameEditor
          key={selectedDuration._id}
          projectId={project._id}
          timelineId={timeline._id}
          duration={selectedDuration}
        />
      ) : null}
      <p role="status">{diagnostics.result}</p>
      {diagnostics.elapsedError ? (
        <p className="error-message" role="alert">{diagnostics.elapsedError}</p>
      ) : null}
      {diagnostics.envelopeError ? (
        <p className="error-message" role="alert">{diagnostics.envelopeError}</p>
      ) : null}
      {diagnostics.elapsedDays !== undefined ? (
        <p className="muted">
          Derived signed elapsed calendar days (start to end):{" "}
          {diagnostics.elapsedDays >= 0 ? "+" : ""}{diagnostics.elapsedDays} days.
          This is separate from the authored Duration assertion and does not
          establish full-model consistency.
        </p>
      ) : null}
      {diagnostics.envelope ? (
        <p className="muted">
          Authored-input elapsed-day envelope (start to end):{" "}
          {diagnostics.envelope.lower >= 0 ? "+" : ""}{diagnostics.envelope.lower} to{" "}
          {diagnostics.envelope.upper >= 0 ? "+" : ""}{diagnostics.envelope.upper} days,
          inclusive. This independently combines the authored input ranges and ignores
          relationships and other constraints; it is not a complete-model feasible range.
        </p>
      ) : null}
      <DeleteButton
        disabled={pending}
        label={`Delete duration relationship ${accessibleName}`}
        onClick={async () => {
          if (!confirmDiscardDraft(
            JSON.stringify(draft) !== baseline,
            "Duration relationship",
          )) return;
          setError(null);
          setPending(true);
          try {
            await removeRelationship({
              projectId: project._id,
              timelineId: timeline._id,
              constraintId: relationship.constraintId,
            });
            onDeleted({ kind: "duration-relationship", id: relationship._id });
          } catch (cause) {
            setError(cause instanceof Error
              ? cause.message
              : "Duration relationship deletion failed.");
          } finally {
            setPending(false);
          }
        }}
      >
        Delete relationship
      </DeleteButton>
    </>
  );
}

function RelationshipDurationNameEditor({
  projectId,
  timelineId,
  duration,
}: {
  projectId: Doc<"projects">["_id"];
  timelineId: Doc<"timelines">["_id"];
  duration: Doc<"durations">;
}) {
  const rename = useMutation(api.durations.rename);
  const [name, setName] = useState(duration.name);
  const [baseline, setBaseline] = useState(duration.name);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const localSaveRef = useRef<{ previous: string; expected: string } | null>(null);
  useEffect(() => {
    if (name !== baseline) return;
    const localSave = localSaveRef.current;
    if (localSave !== null) {
      if (duration.name === localSave.previous) return;
      localSaveRef.current = null;
      if (duration.name === localSave.expected) return;
    }
    if (duration.name === baseline) return;
    setName(duration.name);
    setBaseline(duration.name);
  }, [baseline, duration.name, name]);

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      await rename({
        projectId,
        timelineId,
        durationId: duration._id,
        name,
      });
      const savedName = name.trim();
      localSaveRef.current = { previous: duration.name, expected: savedName };
      setName(savedName);
      setBaseline(savedName);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Duration update failed.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="workspace-editor-form" onSubmit={(event) => void saveName(event)}>
      <div className="flex items-end gap-2">
        <label className="field min-w-0 flex-1">
          <span>Duration name</span>
          <Input
            value={name}
            maxLength={100}
            required
            disabled={pending}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Updating..." : "Update Name"}
        </Button>
      </div>
      <p className="muted">Renaming this Duration affects all relationships that use it.</p>
      <ErrorMessage error={error} />
    </form>
  );
}

function DeleteButton({
  children,
  disabled,
  label,
  onClick,
}: {
  children: ReactNode;
  disabled: boolean;
  label: string;
  onClick: () => Promise<void>;
}) {
  return (
    <Button
      type="button"
      variant="destructive"
      disabled={disabled}
      aria-label={label}
      onClick={() => void onClick()}
    >
      {children}
    </Button>
  );
}

export function DurationWorkspaceEditor(props: DurationWorkspaceEditorProps) {
  const {
    selection,
    durations,
    relationships,
    durationStatus,
    relationshipStatus,
  } = props;
  if (selection === null) {
    return <p className="empty-state">Select a Duration or Duration relationship to edit it.</p>;
  }
  if (selection.kind === "duration") {
    const duration = durations.find((item) => item._id === selection.id);
    return duration ? (
      <DurationSelectedEditor key={duration._id} {...props} duration={duration} />
    ) : <MissingSelection kind="Duration" status={durationStatus} />;
  }
  const relationship = relationships.find(
    (item) => item._id === selection.id,
  );
  return relationship ? (
    <RelationshipSelectedEditor
      key={relationship._id}
      {...props}
      relationship={relationship}
    />
  ) : <MissingSelection kind="Duration relationship" status={relationshipStatus} />;
}

export function DurationCreateForm(props: DurationCreateFormProps) {
  return <DurationCreateEditor {...props} />;
}

export function DurationRelationshipCreateForm(
  props: DurationRelationshipCreateFormProps,
) {
  return <RelationshipCreateEditor {...props} />;
}
