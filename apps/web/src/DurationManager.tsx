import { useState, type FormEvent } from "react";
import { useMutation, usePaginatedQuery } from "convex/react";
import {
  parseEntityId,
  type CalendarDurationComponent,
  type CalendarDurationUnit,
} from "@temporize/core";
import {
  evaluateCalendarDurationConstraint,
  parseIsoPlainDate,
} from "@temporize/engine";
import { api } from "../../../convex/_generated/api";
import type { Doc } from "../../../convex/_generated/dataModel";
import { momentDateLabel } from "./momentDisplay";

const units: readonly CalendarDurationUnit[] = ["years", "months", "weeks", "days"];

export function DurationManager({
  project,
  timeline,
  moments,
  momentStatus,
}: {
  project: Doc<"projects">;
  timeline: Doc<"timelines">;
  moments: readonly Doc<"moments">[];
  momentStatus: string;
}) {
  const [name, setName] = useState("");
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
  const { results: durations, status, loadMore } = usePaginatedQuery(
    api.durations.list,
    { projectId: project._id, timelineId: timeline._id },
    { initialNumItems: 25 },
  );
  const {
    results: constraints,
    status: constraintStatus,
    loadMore: loadMoreConstraints,
  } = usePaginatedQuery(
    api.durations.listConstraints,
    { projectId: project._id, timelineId: timeline._id },
    { initialNumItems: 25 },
  );
  const createDuration = useMutation(api.durations.create);
  const updateDuration = useMutation(api.durations.update);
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
      () => createDuration({
        projectId: project._id,
        timelineId: timeline._id,
        name,
        components,
      }),
      () => {
        setName("");
        setComponents([{ unit: "days", value: 1 }]);
      },
    );
  }

  return (
    <section className="relationship-panel" aria-labelledby="duration-heading">
      <div className="section-heading">
        <h3 id="duration-heading">Calendar durations</h3>
        <p className="muted">
          Components are applied in order to the start Moment. A relationship
          compares the resulting date with the end Moment.
        </p>
      </div>
      <form onSubmit={create}>
        <label className="field">
          <span>Duration name</span>
          <input value={name} onChange={(event) => setName(event.target.value)}
            maxLength={100} required disabled={pending} />
        </label>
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
        <button type="submit" className="primary-button" disabled={pending}>
          Create Duration
        </button>
      </form>
      {error ? <p className="error-message" role="alert">{error}</p> : null}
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
            const editedName = durationNames[duration._id] ?? duration.name;
            const editedComponents =
              durationComponents[duration._id] ?? duration.components;
            return (
              <li className="project-item" key={duration.entityId}>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void runAction(
                      () =>
                        updateDuration({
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
      <h4>Duration relationships</h4>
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
            <select value={selectedStart} onChange={(event) => setStartId(event.target.value)} disabled={pending}>
              {moments.map((moment) => <option key={moment.entityId} value={moment.entityId}>
                {moment.name} ({momentDateLabel(moment)})
              </option>)}
            </select>
          </label>
          <label className="field"><span>Duration</span>
            <select value={selectedDuration} onChange={(event) => setDurationId(event.target.value)} disabled={pending}>
              {durations.map((duration) => <option key={duration.entityId} value={duration.entityId}>
                {duration.name}
              </option>)}
            </select>
          </label>
          <label className="field"><span>End Moment</span>
            <select value={selectedEnd} onChange={(event) => setEndId(event.target.value)} disabled={pending}>
              {moments.map((moment) => <option key={moment.entityId} value={moment.entityId}>
                {moment.name} ({momentDateLabel(moment)})
              </option>)}
            </select>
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
            const draft = constraintDrafts[constraint.constraintId] ?? {
              startEntityId: constraint.startEntityId,
              endEntityId: constraint.endEntityId,
              durationEntityId: constraint.durationEntityId,
            };
            let result = "Load referenced items to calculate this relationship.";
            if (!diagnosticsAreComplete) {
              result = "Load all Moments, Durations, and duration relationships to calculate complete diagnostics.";
            } else if (start && end && duration && (start.date === undefined || end.date === undefined)) {
              result = "This relationship is unresolved until both Moments have exact dates.";
            } else if (start && end && duration && start.date !== undefined && end.date !== undefined) {
              try {
                const evaluation = evaluateCalendarDurationConstraint({
                  id: parseEntityId(constraint.constraintId),
                  start: { kind: "moment", id: parseEntityId(start.entityId) },
                  end: { kind: "moment", id: parseEntityId(end.entityId) },
                  duration: { kind: "duration", id: parseEntityId(duration.entityId) },
                  provenance: constraint.provenance,
                }, {
                  id: parseEntityId(duration.entityId),
                  kind: "duration",
                  name: duration.name,
                  expression: { components: duration.components },
                  provenance: duration.provenance,
                }, parseIsoPlainDate(start.date), parseIsoPlainDate(end.date));
                result = evaluation.kind === "unresolved"
                  ? "This relationship is unresolved."
                  : `${evaluation.kind === "consistent"
                    ? "This relationship is consistent"
                    : "This relationship conflicts"}: expected ${evaluation.expectedEnd.toString()}.`;
              } catch (cause) {
                if (!(cause instanceof RangeError)) {
                  throw cause;
                }
                result = `Cannot calculate relationship: ${cause.message}`;
              }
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
                    {moment.name} ({momentDateLabel(moment)})
                  </option>
                ))}
              </>
            );
            return (
              <li className="project-item" key={constraint.constraintId}>
                <form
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
                    {start?.name ?? missingMoment} +{" "}
                    {duration?.name ?? missingDuration} ={" "}
                    {end?.name ?? missingMoment}
                  </p>
                  <div className="create-constraint">
                    <label className="field">
                      <span>
                        Edit start Moment for relationship{" "}
                        {constraint.constraintId}
                      </span>
                      <select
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
                    </label>
                    <label className="field">
                      <span>
                        Edit Duration for relationship{" "}
                        {constraint.constraintId}
                      </span>
                      <select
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
                            {item.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>
                        Edit end Moment for relationship{" "}
                        {constraint.constraintId}
                      </span>
                      <select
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
                  <button
                    type="button"
                    className="danger-button"
                    disabled={pending}
                    aria-label={`Delete duration relationship ${constraint.constraintId}`}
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
    </section>
  );
}
