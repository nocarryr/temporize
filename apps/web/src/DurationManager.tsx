import { useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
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
import {
  authoredExactDate,
  entityDisplayName,
  momentResolutionLabel,
} from "./momentDisplay";
import type { MomentResolution } from "./momentDisplay";
import { relationshipTarget } from "./relationshipNavigation";

const units: readonly CalendarDurationUnit[] = ["years", "months", "weeks", "days"];

type BoundDraft = {
  expression: { components: CalendarDurationComponent[] };
  inclusive: boolean;
};
type BoundsDraft = { minimum?: BoundDraft; maximum?: BoundDraft };

function describeComponents(components: readonly CalendarDurationComponent[]): string {
  return components.map(({ value, unit }) =>
    `${value} ${Math.abs(value) === 1 ? unit.slice(0, -1) : unit}`,
  ).join(", then ");
}

function describeDuration(duration: Doc<"durations">): string {
  if (Number(duration.components !== undefined) + Number(duration.bounds !== undefined) +
    Number(duration.unresolved === true) !== 1) return "Invalid specification";
  if (duration.unresolved) return "Unresolved";
  if (duration.components) return `Exact: ${describeComponents(duration.components)}`;
  if (duration.bounds) {
    const { minimum, maximum } = duration.bounds;
    return [
      minimum && `${minimum.inclusive ? "At least" : "More than"} ${describeComponents(minimum.expression.components)}`,
      maximum && `${maximum.inclusive ? "At most" : "Less than"} ${describeComponents(maximum.expression.components)}`,
    ].filter(Boolean).join("; ");
  }
  return "Invalid specification";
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

function parseAuthoredDateRange(range: NonNullable<ReturnType<typeof authoredDateRange>>) {
  return {
    lower: { ...range.lower, value: parseIsoPlainDate(range.lower.value) },
    upper: { ...range.upper, value: parseIsoPlainDate(range.upper.value) },
  };
}

function checkedBounds(bounds: BoundsDraft): CalendarDurationBounds & BoundsDraft {
  if (!bounds.minimum && !bounds.maximum) {
    throw new RangeError("Add at least one minimum or maximum bound.");
  }
  for (const bound of [bounds.minimum, bounds.maximum]) {
    if (bound && (bound.expression.components.length === 0 ||
      bound.expression.components.some((component) => !Number.isSafeInteger(component.value)))) {
      throw new RangeError("Bound components must contain safe integers.");
    }
  }
  if (bounds.minimum !== undefined) {
    return {
      minimum: bounds.minimum,
      ...(bounds.maximum === undefined ? {} : { maximum: bounds.maximum }),
    };
  }
  if (bounds.maximum === undefined) throw new RangeError("Add at least one minimum or maximum bound.");
  return { maximum: bounds.maximum };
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
    <fieldset disabled={disabled}>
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
              <input type="checkbox" checked={bound !== undefined}
                onChange={(event) => setBound(event.target.checked
                  ? { expression: { components: [{ unit: "days", value: requireEntry ? NaN : 1 }] }, inclusive: true }
                  : undefined)} />
              {label} bound{suffix}
            </label>
            {bound ? (
              <fieldset>
                <legend>{label} components{suffix}</legend>
                {bound.expression.components.map((component, index) => (
                  <div className="duration-component" key={index}>
                    <label className="field">
                      <span>{label} component {index + 1} value{suffix}</span>
                      <input type="number" step="1" required
                        value={Number.isNaN(component.value) ? "" : component.value}
                        onChange={(event) => {
                          const value = event.currentTarget.valueAsNumber;
                          setBound({ ...bound, expression: { components: bound.expression.components.map(
                            (item, position) => position === index ? { ...item, value } : item,
                          ) } });
                        }} />
                    </label>
                    <label className="field">
                      <span>{label} component {index + 1} unit{suffix}</span>
                      <select value={component.unit} onChange={(event) => {
                        const unit = units.find((item) => item === event.target.value);
                        if (unit) setBound({ ...bound, expression: { components: bound.expression.components.map(
                          (item, position) => position === index ? { ...item, unit } : item,
                        ) } });
                      }}>
                        {units.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
                      </select>
                    </label>
                    <button type="button" className="secondary-button"
                      disabled={bound.expression.components.length === 1}
                      aria-label={`Remove ${key} component ${index + 1}${suffix}`}
                      onClick={() => setBound({ ...bound, expression: { components:
                        bound.expression.components.filter((_, position) => position !== index),
                      } })}>Remove</button>
                  </div>
                ))}
                <button type="button" className="secondary-button"
                  aria-label={`Add ${key} component${suffix}`}
                  onClick={() => setBound({ ...bound, expression: { components: [
                    ...bound.expression.components, { unit: "days", value: requireEntry ? NaN : 1 },
                  ] } })}>Add component</button>
                <label className="field">
                  <span>{label} boundary{suffix}</span>
                  <select value={bound.inclusive ? "inclusive" : "exclusive"}
                    onChange={(event) => setBound({ ...bound, inclusive: event.target.value === "inclusive" })}>
                    <option value="inclusive">Inclusive</option>
                    <option value="exclusive">Exclusive</option>
                  </select>
                </label>
              </fieldset>
            ) : null}
          </div>
        );
      })}
    </fieldset>
  );
}

export function DurationManager({
  project,
  timeline,
  moments,
  momentResolutions,
  momentStatus,
  durationPage,
  constraintPage,
}: {
  project: Doc<"projects">;
  timeline: Doc<"timelines">;
  moments: readonly Doc<"moments">[];
  momentResolutions?: ReadonlyMap<string, MomentResolution> | undefined;
  momentStatus: string;
  durationPage: { results: readonly Doc<"durations">[]; status: string; loadMore: (count: number) => void };
  constraintPage: { results: readonly Doc<"durationConstraints">[]; status: string; loadMore: (count: number) => void };
}) {
  const [name, setName] = useState("");
  const [durationKind, setDurationKind] = useState<"exact" | "bounded" | "unresolved">("exact");
  const [bounds, setBounds] = useState<BoundsDraft>({});
  const [components, setComponents] = useState<CalendarDurationComponent[]>([
    { unit: "days", value: 1 },
  ]);
  const [startId, setStartId] = useState("");
  const [endId, setEndId] = useState("");
  const [durationId, setDurationId] = useState("");
  const [durationNames, setDurationNames] = useState<Record<string, string>>({});
  const [durationComponents, setDurationComponents] = useState<
    Record<string, CalendarDurationComponent[]>
  >({});
  const [durationBounds, setDurationBounds] = useState<Record<string, BoundsDraft>>({});
  const [conversionDrafts, setConversionDrafts] = useState<Record<string, {
    kind: "" | "exact" | "bounded";
    components: CalendarDurationComponent[];
    bounds: BoundsDraft;
  }>>({});
  const [constraintDrafts, setConstraintDrafts] = useState<
    Record<
      string,
      {
        startEntityId: string;
        endEntityId: string;
        durationEntityId: string;
      }
    >
  >({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { results: durations, status, loadMore } = durationPage;
  const {
    results: constraints,
    status: constraintStatus,
    loadMore: loadMoreConstraints,
  } = constraintPage;
  const createDuration = useMutation(api.durations.create);
  const updateDuration = useMutation(api.durations.update);
  const createBounded = useMutation(api.durations.createBounded);
  const createUnresolved = useMutation(api.durations.createUnresolved);
  const updateBounded = useMutation(api.durations.updateBounded);
  const updateUnresolved = useMutation(api.durations.updateUnresolved);
  const convertDuration = useMutation(api.durations.convert);
  const removeDuration = useMutation(api.durations.remove);
  const createConstraint = useMutation(api.durations.createConstraint);
  const updateConstraintMutation = useMutation(api.durations.updateConstraint);
  const removeConstraint = useMutation(api.durations.removeConstraint);
  const referencesAreComplete =
    momentStatus === "Exhausted" && status === "Exhausted";
  const diagnosticsAreComplete =
    referencesAreComplete && constraintStatus === "Exhausted";

  const selectedStart = moments.some((item) => item.entityId === startId)
    ? startId
    : moments[0]?.entityId ?? "";
  const selectedEnd = moments.some((item) => item.entityId === endId)
    ? endId
    : moments[1]?.entityId ?? moments[0]?.entityId ?? "";
  const selectedDuration = durations.some((item) => item.entityId === durationId)
    ? durationId
    : durations[0]?.entityId ?? "";
  const momentHint = (id: string) => {
    const moment = moments.find((item) => item.entityId === id);
    return moment ? momentResolutionLabel(moment, momentResolutions?.get(id)) : undefined;
  };
  const durationHint = (id: string) => {
    const duration = durations.find((item) => item.entityId === id);
    return duration ? describeDuration(duration) : undefined;
  };

  async function runAction(action: () => Promise<unknown>, onSuccess?: () => void) {
    setError(null);
    setPending(true);
    try {
      await action();
      onSuccess?.();
    } catch (cause) {
      console.error("Duration request failed:", cause);
      setError(cause instanceof Error ? cause.message : "Duration request failed.");
    } finally {
      setPending(false);
    }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runAction(
      async () => durationKind === "unresolved"
        ? createUnresolved({ projectId: project._id, timelineId: timeline._id, name })
        : durationKind === "bounded"
        ? createBounded({ projectId: project._id, timelineId: timeline._id,
          name, bounds: checkedBounds(bounds) })
        : createDuration({ projectId: project._id, timelineId: timeline._id,
          name, components }),
      () => {
        setName("");
        setComponents([{ unit: "days", value: 1 }]);
        setBounds({});
      },
    );
  }

  return (
    <>
    {error ? <p className="error-message" role="alert">{error}</p> : null}
    <section className="relationship-panel" aria-labelledby="duration-heading">
      <details className="workspace-group">
      <summary><h3 id="duration-heading">Calendar durations ({durations.length}{status === "Exhausted" ? "" : " loaded"})</h3></summary>
      <div className="section-heading">
        <p className="muted">
          Components are applied in order to the start Moment. A relationship
          compares the resulting date with the end Moment.
        </p>
      </div>
      <form className="duration-create" onSubmit={create}>
        <label className="field">
          <span>Duration name</span>
          <input value={name} onChange={(event) => setName(event.target.value)}
            maxLength={100} required disabled={pending} />
        </label>
        <label className="field">
          <span>Duration type</span>
          <select value={durationKind} disabled={pending}
            onChange={(event) => setDurationKind(event.target.value as "exact" | "bounded" | "unresolved")}>
            <option value="exact">Exact</option>
            <option value="bounded">Bounded</option>
            <option value="unresolved">Unresolved</option>
          </select>
        </label>
        {durationKind === "bounded" ? (
          <BoundsFields bounds={bounds} onChange={setBounds} disabled={pending} />
        ) : durationKind === "exact" ? <>
        {components.map((component, index) => (
          <div className="duration-component" key={index}>
            <label className="field">
              <span>Component {index + 1} value</span>
              <input
                type="number" step="1"
                value={Number.isNaN(component.value) ? "" : component.value} required
                disabled={pending}
                onChange={(event) => {
                  const value = event.currentTarget.valueAsNumber;
                  setComponents((current) => current.map((item, position) =>
                    position === index ? { ...item, value } : item,
                  ));
                }}
              />
            </label>
            <label className="field">
              <span>Component {index + 1} unit</span>
              <select value={component.unit} disabled={pending}
                onChange={(event) => {
                  const unit = units.find((item) => item === event.target.value);
                  if (unit !== undefined) {
                    setComponents((current) => current.map((item, position) =>
                      position === index ? { ...item, unit } : item,
                    ));
                  }
                }}>
                {units.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
              </select>
            </label>
            <button type="button" className="secondary-button"
              disabled={pending || components.length === 1}
              aria-label={`Remove component ${index + 1}`}
              onClick={() => setComponents((current) =>
                current.filter((_, position) => position !== index),
              )}>Remove</button>
          </div>
        ))}
        <button type="button" className="secondary-button" disabled={pending}
          onClick={() => setComponents((current) => [...current, { unit: "days", value: 1 }])}>
          Add component
        </button>{" "}
        </> : <p className="muted">No calendar value is specified yet.</p>}
        <button type="submit" className="primary-button" disabled={pending}>
          Create Duration
        </button>
      </form>
      {(status === "LoadingFirstPage" || status === "LoadingMore") &&
      durations.length === 0 ? (
        <p className="empty-state">Loading Durations...</p>
      ) : status === "CanLoadMore" && durations.length === 0 ? (
        <p className="empty-state">
          More Durations are available. Load the next page to review them.
        </p>
      ) : durations.length === 0 ? (
        <p className="empty-state">No Durations yet.</p>
      ) : (
        <ul className="project-list">
          {durations.map((duration) => {
            if (Number(duration.components !== undefined) + Number(duration.bounds !== undefined) +
                Number(duration.unresolved === true) !== 1) {
              return (
                <li className="project-item" key={duration.entityId}>
                  <p className="error-message" role="alert">
                    Duration {duration.name} has an invalid specification and cannot be edited.
                  </p>
                </li>
              );
            }
            const editedName = durationNames[duration._id] ?? duration.name;
            const editedComponents =
              durationComponents[duration._id] ?? duration.components ?? [];
            const editedBounds = durationBounds[duration._id] ?? duration.bounds;
            const hasDraft = durationNames[duration._id] !== undefined ||
              durationComponents[duration._id] !== undefined ||
              durationBounds[duration._id] !== undefined;
            const conversion = conversionDrafts[duration._id] ?? {
              kind: "" as const, components: [{ unit: "days" as const, value: NaN }], bounds: {},
            };
            const setConversion = (next: typeof conversion) => setConversionDrafts((current) => ({
              ...current, [duration._id]: next,
            }));
            return (
              <li className="project-item" key={duration.entityId}>
                <details className="duration-details">
                <summary>
                  <strong>{entityDisplayName(duration, durations)}</strong>
                  <span>{describeDuration(duration)}</span>
                </summary>
                <form
                  id={relationshipTarget("duration-entity", duration._id)}
                  tabIndex={-1}
                  aria-label={`Edit Duration ${duration.name}`}
                  onSubmit={(event) => {
                    event.preventDefault();
                    void runAction(
                      async () =>
                        duration.unresolved === true
                        ? updateUnresolved({
                          projectId: project._id, timelineId: timeline._id,
                          durationId: duration._id, name: editedName,
                        })
                        : editedBounds !== undefined
                        ? updateBounded({
                          projectId: project._id,
                          timelineId: timeline._id,
                          durationId: duration._id,
                          name: editedName,
                          bounds: checkedBounds(editedBounds),
                        })
                        : updateDuration({
                          projectId: project._id,
                          timelineId: timeline._id,
                          durationId: duration._id,
                          name: editedName,
                          components: editedComponents,
                        }),
                      () => {
                        setDurationNames((current) => {
                          const next = { ...current };
                          delete next[duration._id];
                          return next;
                        });
                        setDurationComponents((current) => {
                          const next = { ...current };
                          delete next[duration._id];
                          return next;
                        });
                        setDurationBounds((current) => {
                          const next = { ...current };
                          delete next[duration._id];
                          return next;
                        });
                      },
                    );
                  }}
                >
                  <label className="field">
                    <span>Duration name for {duration.name}</span>
                    <input
                      value={editedName}
                      onChange={(event) =>
                        setDurationNames((current) => ({
                          ...current,
                          [duration._id]: event.target.value,
                        }))
                      }
                      maxLength={100}
                      required
                      disabled={pending}
                    />
                  </label>
                  {duration.unresolved === true ? (
                    <p className="muted">Unresolved — no calendar value specified.</p>
                  ) : editedBounds !== undefined ? (
                    <BoundsFields bounds={editedBounds} disabled={pending}
                      suffix={` for ${duration.name}`}
                      onChange={(next) => setDurationBounds((current) => ({
                        ...current, [duration._id]: next,
                      }))} />
                  ) : <>
                  {editedComponents.map((component, index) => (
                    <div className="duration-component" key={index}>
                      <label className="field">
                        <span>
                          Component {index + 1} value for {duration.name}
                        </span>
                        <input
                          type="number"
                          step="1"
                          value={
                            Number.isNaN(component.value) ? "" : component.value
                          }
                          required
                          disabled={pending}
                          onChange={(event) => {
                            const value = event.currentTarget.valueAsNumber;
                            setDurationComponents((current) => ({
                              ...current,
                              [duration._id]: editedComponents.map(
                                (item, position) =>
                                  position === index ? { ...item, value } : item,
                              ),
                            }));
                          }}
                        />
                      </label>
                      <label className="field">
                        <span>
                          Component {index + 1} unit for {duration.name}
                        </span>
                        <select
                          value={component.unit}
                          disabled={pending}
                          onChange={(event) => {
                            const unit = units.find(
                              (item) => item === event.target.value,
                            );
                            if (unit !== undefined) {
                              setDurationComponents((current) => ({
                                ...current,
                                [duration._id]: editedComponents.map(
                                  (item, position) =>
                                    position === index
                                      ? { ...item, unit }
                                      : item,
                                ),
                              }));
                            }
                          }}
                        >
                          {units.map((unit) => (
                            <option key={unit} value={unit}>
                              {unit}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={pending || editedComponents.length === 1}
                        aria-label={`Remove component ${index + 1} from ${duration.name}`}
                        onClick={() =>
                          setDurationComponents((current) => ({
                            ...current,
                            [duration._id]: editedComponents.filter(
                              (_, position) => position !== index,
                            ),
                          }))
                        }
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={pending}
                    aria-label={`Add component to ${duration.name}`}
                    onClick={() =>
                      setDurationComponents((current) => ({
                        ...current,
                        [duration._id]: [
                          ...editedComponents,
                          { unit: "days", value: 1 },
                        ],
                      }))
                    }
                  >
                    Add component
                  </button>{" "}
                  </>}
                  <button
                    type="submit"
                    className="secondary-button"
                    disabled={pending}
                    aria-label={`Update ${duration.name}`}
                  >
                    Update
                  </button>{" "}
                  <button
                    type="button"
                    className="danger-button"
                    disabled={pending}
                    aria-label={`Delete ${duration.name}`}
                    onClick={() =>
                      void runAction(() =>
                        removeDuration({
                          projectId: project._id,
                          timelineId: timeline._id,
                          durationId: duration._id,
                        }),
                      )
                    }
                  >
                    Delete
                  </button>
                </form>
                <details>
                  <summary>Convert {duration.name}</summary>
                  <p className="muted">
                    Conversion replaces the saved specification but preserves references.
                    {duration.bounds !== undefined
                      ? " The selected bound becomes exact and endpoint inclusivity is discarded." : ""}
                    {hasDraft ? " Save pending edits before converting." : ""}
                  </p>
                  {duration.unresolved === true ? (
                    <form onSubmit={(event) => {
                      event.preventDefault();
                      void runAction(async () => {
                        if (conversion.kind === "exact") {
                          if (conversion.components.length === 0 ||
                              conversion.components.some((component) => !Number.isSafeInteger(component.value))) {
                            throw new RangeError("Enter safe integer values for all components.");
                          }
                          return convertDuration({
                            projectId: project._id, timelineId: timeline._id, durationId: duration._id,
                            specification: { kind: "exact", components: conversion.components },
                          });
                        }
                        if (conversion.kind === "bounded") return convertDuration({
                          projectId: project._id, timelineId: timeline._id, durationId: duration._id,
                          specification: { kind: "bounded", bounds: checkedBounds(conversion.bounds) },
                        });
                        throw new RangeError("Choose a Duration type.");
                      }, () => setConversionDrafts((current) => {
                        const next = { ...current };
                        delete next[duration._id];
                        return next;
                      }));
                    }}>
                      <label className="field">
                        <span>Convert {duration.name} to</span>
                        <select value={conversion.kind} disabled={pending || hasDraft}
                          onChange={(event) => setConversion({
                            ...conversion, kind: event.target.value as "" | "exact" | "bounded",
                          })}>
                          <option value="">Choose a type</option>
                          <option value="exact">Exact</option>
                          <option value="bounded">Bounded</option>
                        </select>
                      </label>
                      {conversion.kind === "exact" ? <>
                        {conversion.components.map((component, index) => (
                          <div className="duration-component" key={index}>
                            <label className="field">
                              <span>Conversion component {index + 1} value for {duration.name}</span>
                              <input type="number" step="1" required disabled={pending || hasDraft}
                                value={Number.isNaN(component.value) ? "" : component.value}
                                onChange={(event) => {
                                  const value = event.currentTarget.valueAsNumber;
                                  setConversion({ ...conversion, components: conversion.components.map(
                                    (item, position) => position === index ? { ...item, value } : item,
                                  ) });
                                }} />
                            </label>
                            <label className="field">
                              <span>Conversion component {index + 1} unit for {duration.name}</span>
                              <select value={component.unit} disabled={pending || hasDraft}
                                onChange={(event) => {
                                  const unit = units.find((item) => item === event.target.value);
                                  if (unit) setConversion({ ...conversion, components: conversion.components.map(
                                    (item, position) => position === index ? { ...item, unit } : item,
                                  ) });
                                }}>
                                {units.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
                              </select>
                            </label>
                            <button type="button" className="secondary-button"
                              disabled={pending || hasDraft || conversion.components.length === 1}
                              aria-label={`Remove conversion component ${index + 1} from ${duration.name}`}
                              onClick={() => setConversion({ ...conversion, components: conversion.components.filter(
                                (_, position) => position !== index,
                              ) })}>Remove</button>
                          </div>
                        ))}
                        <button type="button" className="secondary-button" disabled={pending || hasDraft}
                          aria-label={`Add conversion component to ${duration.name}`}
                          onClick={() => setConversion({ ...conversion, components: [
                            ...conversion.components, { unit: "days", value: NaN },
                          ] })}>Add component</button>
                      </> : conversion.kind === "bounded" ? (
                        <BoundsFields bounds={conversion.bounds} disabled={pending || hasDraft}
                          suffix={` for conversion of ${duration.name}`} requireEntry
                          onChange={(bounds) => setConversion({ ...conversion, bounds })} />
                      ) : null}
                      <button type="submit" className="secondary-button"
                        disabled={pending || hasDraft || conversion.kind === ""}
                        aria-label={`Convert unresolved ${duration.name}`}>Convert</button>
                    </form>
                  ) : duration.components !== undefined ? (
                    <button type="button" className="secondary-button"
                      disabled={pending || hasDraft}
                      onClick={() => {
                        const components = duration.components;
                        if (components === undefined) throw new Error("Duration expression is missing.");
                        const bound = { expression: { components }, inclusive: true };
                        void runAction(() => convertDuration({
                          projectId: project._id, timelineId: timeline._id, durationId: duration._id,
                          specification: { kind: "bounded", bounds: { minimum: bound, maximum: bound } },
                        }));
                      }}>
                      Convert to bounded using saved expression
                    </button>
                  ) : (["minimum", "maximum"] as const).map((side) => {
                    const bound = duration.bounds?.[side];
                    return bound === undefined ? null : (
                      <button key={side} type="button" className="secondary-button"
                        disabled={pending || hasDraft}
                        onClick={() => void runAction(() => convertDuration({
                          projectId: project._id, timelineId: timeline._id, durationId: duration._id,
                          specification: { kind: "exact", components: bound.expression.components },
                        }))}>
                        Convert to exact using saved {side}
                      </button>
                    );
                  })}
                  {duration.unresolved !== true ? (
                    <button type="button" className="secondary-button"
                      disabled={pending || hasDraft}
                      aria-label={`Convert ${duration.name} to unresolved`}
                      onClick={() => void runAction(() => convertDuration({
                        projectId: project._id, timelineId: timeline._id, durationId: duration._id,
                        specification: { kind: "unresolved" },
                      }))}>Convert to unresolved (discard saved specification)</button>
                  ) : null}
                </details>
                </details>
              </li>
            );
          })}
        </ul>
      )}
      {status === "CanLoadMore" || status === "LoadingMore" ? (
        <button type="button" className="secondary-button load-more"
          disabled={status === "LoadingMore"} onClick={() => loadMore(25)}>
          {status === "LoadingMore" ? "Loading..." : "Load more Durations"}
        </button>
      ) : null}
      </details>
    </section>
    <section className="relationship-panel" aria-labelledby="duration-relationships-heading">
      <details className="workspace-group">
      <summary><h3 id="duration-relationships-heading">Duration relationships ({constraints.length}{constraintStatus === "Exhausted" ? "" : " loaded"})</h3></summary>
      {moments.length === 0 || durations.length === 0 ? (
        <p className="empty-state">
          {(moments.length === 0 && momentStatus !== "Exhausted") ||
          (durations.length === 0 && status !== "Exhausted")
            ? "Load Moments and Durations to create a relationship."
            : "Add a Moment and a Duration to create a relationship."}
        </p>
      ) : (
        <form className="create-constraint" onSubmit={(event) => {
          event.preventDefault();
          void runAction(() => createConstraint({
            projectId: project._id,
            timelineId: timeline._id,
            startEntityId: selectedStart,
            endEntityId: selectedEnd,
            durationEntityId: selectedDuration,
          }));
        }}>
          <label className="field"><span>Start Moment</span>
            <select aria-label="Start Moment" aria-describedby="new-duration-start-hint"
              value={selectedStart} onChange={(event) => setStartId(event.target.value)} disabled={pending}>
              {moments.map((moment) => <option key={moment.entityId} value={moment.entityId}>
                {entityDisplayName(moment, moments)}
              </option>)}
            </select>
            <small id="new-duration-start-hint" className="field-hint">{momentHint(selectedStart)}</small>
          </label>
          <label className="field"><span>Duration</span>
            <select aria-label="Duration" aria-describedby="new-duration-value-hint"
              value={selectedDuration} onChange={(event) => setDurationId(event.target.value)} disabled={pending}>
              {durations.map((duration) => <option key={duration.entityId} value={duration.entityId}>
                {entityDisplayName(duration, durations)}
              </option>)}
            </select>
            <small id="new-duration-value-hint" className="field-hint">{durationHint(selectedDuration)}</small>
          </label>
          <label className="field"><span>End Moment</span>
            <select aria-label="End Moment" aria-describedby="new-duration-end-hint"
              value={selectedEnd} onChange={(event) => setEndId(event.target.value)} disabled={pending}>
              {moments.map((moment) => <option key={moment.entityId} value={moment.entityId}>
                {entityDisplayName(moment, moments)}
              </option>)}
            </select>
            <small id="new-duration-end-hint" className="field-hint">{momentHint(selectedEnd)}</small>
          </label>
          <button type="submit" className="primary-button" disabled={pending}>Add duration relationship</button>
        </form>
      )}
      {(constraintStatus === "LoadingFirstPage" ||
        constraintStatus === "LoadingMore") &&
      constraints.length === 0 ? (
        <p className="empty-state">Loading duration relationships...</p>
      ) : constraintStatus === "CanLoadMore" && constraints.length === 0 ? (
        <p className="empty-state">
          More duration relationships are available. Load the next page to
          review them.
        </p>
      ) : constraints.length === 0 ? (
        <p className="empty-state">No duration relationships yet.</p>
      ) : (
        <ul className="project-list">
          {constraints.map((constraint) => {
            const start = moments.find((item) => item.entityId === constraint.startEntityId);
            const end = moments.find((item) => item.entityId === constraint.endEntityId);
            const duration = durations.find((item) => item.entityId === constraint.durationEntityId);
            const missingMoment = momentStatus === "Exhausted" ? "Missing Moment" : "Moment not loaded";
            const missingDuration = status === "Exhausted" ? "Missing Duration" : "Duration not loaded";
            const relationshipName = `${start ? entityDisplayName(start, moments) : missingMoment} + ${
              duration ? entityDisplayName(duration, durations) : missingDuration
            } = ${end ? entityDisplayName(end, moments) : missingMoment}`;
            const duplicate = constraints.some((other) =>
              other._id !== constraint._id && other.startEntityId === constraint.startEntityId &&
              other.endEntityId === constraint.endEntityId && other.durationEntityId === constraint.durationEntityId,
            );
            const accessibleRelationshipName = duplicate
              ? `${relationshipName} (${constraint.constraintId})` : relationshipName;
            let elapsedDays: number | undefined;
            let elapsedError: string | undefined;
            let envelope: { lower: number; upper: number } | undefined;
            let envelopeError: string | undefined;
            const startDate = start && authoredExactDate(start);
            const endDate = end && authoredExactDate(end);
            const resolvedStartDate = start === undefined
              ? undefined
              : momentResolutions?.get(start.entityId)?.date ?? startDate;
            const resolvedEndDate = end === undefined
              ? undefined
              : momentResolutions?.get(end.entityId)?.date ?? endDate;
            const resolutionIsConditional = Boolean(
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
                  envelopeError = `Cannot calculate authored-input elapsed-day envelope: ${cause.message}`;
                }
              }
            }
            const draft = constraintDrafts[constraint.constraintId] ?? {
              startEntityId: constraint.startEntityId,
              endEntityId: constraint.endEntityId,
              durationEntityId: constraint.durationEntityId,
            };
            let result = "Load referenced items to calculate this relationship.";
            if (!diagnosticsAreComplete) {
              result = "Load all Moments, Durations, and duration relationships to calculate complete diagnostics.";
            } else if (duration &&
              Number(duration.components !== undefined) + Number(duration.bounds !== undefined) +
                Number(duration.unresolved === true) !== 1) {
              result = "Cannot calculate relationship because the Duration has an invalid specification.";
            } else if (duration?.unresolved === true && start && end) {
              result = "This relationship is unresolved because the Duration is unresolved.";
            } else if (start && end && duration && resolvedStartDate !== undefined) {
              try {
                const relationship = {
                  id: parseEntityId(constraint.constraintId),
                  start: { kind: "moment" as const, id: parseEntityId(start.entityId) },
                  end: { kind: "moment" as const, id: parseEntityId(end.entityId) },
                  duration: { kind: "duration" as const, id: parseEntityId(duration.entityId) },
                  provenance: constraint.provenance,
                };
                const base = {
                  id: parseEntityId(duration.entityId),
                  kind: "duration" as const,
                  name: duration.name,
                  provenance: duration.provenance,
                };
                if (duration.bounds) {
                  const evaluation = evaluateBoundedCalendarDurationConstraint(
                    relationship, { ...base, bounds: checkedBounds(duration.bounds) },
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
                      ? resolutionIsConditional ? "This relationship is conditionally consistent" : "This relationship is consistent"
                      : evaluation.kind === "derived"
                        ? resolutionIsConditional ? "This relationship has a conditionally derived end range" : "This relationship has a derived end range"
                        : "This relationship conflicts"}: expected ${range}.`;
                  }
                } else if (duration.components) {
                  const evaluation = evaluateCalendarDurationConstraint(
                    relationship, { ...base, expression: { components: duration.components } },
                    parseIsoPlainDate(resolvedStartDate),
                    resolvedEndDate === undefined ? undefined : parseIsoPlainDate(resolvedEndDate),
                  );
                  result = evaluation.kind === "unresolved"
                    ? "This relationship remains unresolved because its Duration has no usable anchor."
                    : evaluation.kind === "derived"
                      ? `${resolutionIsConditional ? "This relationship conditionally derives" : "This relationship derives"} end date ${evaluation.expectedEnd.toString()}.`
                      : `${evaluation.kind === "consistent"
                        ? resolutionIsConditional
                          ? "This relationship is conditionally consistent with the resolved Moment dates"
                          : "This relationship is consistent with the resolved Moment dates"
                        : "This relationship conflicts"}: expected ${evaluation.expectedEnd.toString()}.`;
                } else {
                  result = "Cannot calculate relationship because the Duration has no specification.";
                }
              } catch (cause) {
                if (!(cause instanceof RangeError)) {
                  throw cause;
                }
                result = `Cannot calculate relationship: ${cause.message}`;
              }
            } else if (start && end && duration) {
              result = "This relationship remains unresolved because the dependency graph has not determined the start Moment.";
            } else if (referencesAreComplete) {
              result = "Cannot calculate relationship because a referenced item is missing.";
            }
            const momentOptions = (selectedId: string) => (
              <>
                {!moments.some((moment) => moment.entityId === selectedId) ? (
                  <option value={selectedId}>{missingMoment}</option>
                ) : null}
                {moments.map((moment) => (
                  <option key={moment.entityId} value={moment.entityId}>
                    {entityDisplayName(moment, moments)}
                  </option>
                ))}
              </>
            );
            return (
              <li className="project-item" key={constraint.constraintId}>
                <form
                  id={relationshipTarget("duration", constraint._id)}
                  tabIndex={-1}
                  aria-label={`Edit Duration relationship ${accessibleRelationshipName}`}
                  onSubmit={(event) => {
                    event.preventDefault();
                    void runAction(
                      () =>
                        updateConstraintMutation({
                          projectId: project._id,
                          timelineId: timeline._id,
                          constraintId: constraint.constraintId,
                          ...draft,
                        }),
                      () =>
                        setConstraintDrafts((current) => {
                          const next = { ...current };
                          delete next[constraint.constraintId];
                          return next;
                        }),
                    );
                  }}
                >
                  <p>
                    {relationshipName}
                  </p>
                  <div className="create-constraint">
                    <label className="field">
                      <span>Start Moment</span>
                      <select
                        aria-label={`Edit start Moment for ${accessibleRelationshipName}`}
                        aria-describedby={`duration-start-hint-${constraint._id}`}
                        value={draft.startEntityId}
                        disabled={pending}
                        onChange={(event) =>
                          setConstraintDrafts((current) => ({
                            ...current,
                            [constraint.constraintId]: {
                              ...draft,
                              startEntityId: event.target.value,
                            },
                          }))
                        }
                      >
                        {momentOptions(draft.startEntityId)}
                      </select>
                      <small className="field-hint" id={`duration-start-hint-${constraint._id}`}>
                        {momentHint(draft.startEntityId)}
                      </small>
                    </label>
                    <label className="field">
                      <span>Duration</span>
                      <select
                        aria-label={`Edit Duration for ${accessibleRelationshipName}`}
                        aria-describedby={`duration-value-hint-${constraint._id}`}
                        value={draft.durationEntityId}
                        disabled={pending}
                        onChange={(event) =>
                          setConstraintDrafts((current) => ({
                            ...current,
                            [constraint.constraintId]: {
                              ...draft,
                              durationEntityId: event.target.value,
                            },
                          }))
                        }
                      >
                        {!durations.some(
                          (item) => item.entityId === draft.durationEntityId,
                        ) ? (
                          <option value={draft.durationEntityId}>
                            {missingDuration}
                          </option>
                        ) : null}
                        {durations.map((item) => (
                          <option key={item.entityId} value={item.entityId}>
                            {entityDisplayName(item, durations)}
                          </option>
                        ))}
                      </select>
                      <small className="field-hint" id={`duration-value-hint-${constraint._id}`}>
                        {durationHint(draft.durationEntityId)}
                      </small>
                    </label>
                    <label className="field">
                      <span>End Moment</span>
                      <select
                        aria-label={`Edit end Moment for ${accessibleRelationshipName}`}
                        aria-describedby={`duration-end-hint-${constraint._id}`}
                        value={draft.endEntityId}
                        disabled={pending}
                        onChange={(event) =>
                          setConstraintDrafts((current) => ({
                            ...current,
                            [constraint.constraintId]: {
                              ...draft,
                              endEntityId: event.target.value,
                            },
                          }))
                        }
                      >
                        {momentOptions(draft.endEntityId)}
                      </select>
                      <small className="field-hint" id={`duration-end-hint-${constraint._id}`}>
                        {momentHint(draft.endEntityId)}
                      </small>
                    </label>
                    <button
                      type="submit"
                      className="secondary-button"
                      disabled={pending}
                    >
                      Update relationship
                    </button>
                  </div>
                  <p role="status">{result}</p>
                  {elapsedError === undefined ? null : <p role="alert">{elapsedError}</p>}
                  {envelopeError === undefined ? null : <p role="alert">{envelopeError}</p>}
                  {elapsedDays === undefined ? null : (
                    <p className="muted">
                      Derived signed elapsed calendar days (start to end):{" "}
                      {elapsedDays >= 0 ? "+" : ""}{elapsedDays} days. This is separate
                      from the authored Duration assertion and does not establish
                      full-model consistency.
                    </p>
                  )}
                  {envelope === undefined ? null : (
                    <p className="muted">
                      Authored-input elapsed-day envelope (start to end):{" "}
                      {envelope.lower >= 0 ? "+" : ""}{envelope.lower} to{" "}
                      {envelope.upper >= 0 ? "+" : ""}{envelope.upper} days, inclusive.
                      This independently combines the authored input ranges and ignores all
                      relationships and other constraints. It is NOT a complete-model feasible
                      range; correlations and contradictions are not considered.
                    </p>
                  )}
                  <button
                    type="button"
                    className="danger-button"
                    disabled={pending}
                    aria-label={`Delete duration relationship ${accessibleRelationshipName}`}
                    onClick={() =>
                      void runAction(() =>
                        removeConstraint({
                          projectId: project._id,
                          timelineId: timeline._id,
                          constraintId: constraint.constraintId,
                        }),
                      )
                    }
                  >
                    Delete relationship
                  </button>
                </form>
              </li>
            );
          })}
        </ul>
      )}
      {constraintStatus === "CanLoadMore" || constraintStatus === "LoadingMore" ? (
        <button type="button" className="secondary-button load-more"
          disabled={constraintStatus === "LoadingMore"} onClick={() => loadMoreConstraints(25)}>
          {constraintStatus === "LoadingMore" ? "Loading..." : "Load more duration relationships"}
        </button>
      ) : null}
      </details>
    </section>
    </>
  );
}
