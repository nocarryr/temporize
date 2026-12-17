import { useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Doc } from "../../../convex/_generated/dataModel";
import {
  describeMomentSpecification,
  entityDisplayName,
  momentResolutionLabel,
} from "./momentDisplay";
import type { MomentResolution } from "./momentDisplay";
import { relationshipTarget } from "./relationshipNavigation";

type Specification = NonNullable<Doc<"moments">["specifications"]>[number];
type Endpoint = NonNullable<Extract<Specification, { kind: "bounded" }>["range"]["minimum"]>;
type EndpointDraft = { kind: "none" | "value" | "reference"; value: string; inclusive: boolean };
type BoundDraft = { minimum: EndpointDraft; maximum: EndpointDraft };

const endpointChoices = {
  minimum: [
    { value: "none", kind: "none", inclusive: true, label: "No minimum" },
    { value: "date-inclusive", kind: "value", inclusive: true, label: "On or after date" },
    { value: "date-exclusive", kind: "value", inclusive: false, label: "After date" },
    { value: "moment-inclusive", kind: "reference", inclusive: true, label: "On or after Moment" },
    { value: "moment-exclusive", kind: "reference", inclusive: false, label: "After Moment" },
  ],
  maximum: [
    { value: "none", kind: "none", inclusive: true, label: "No maximum" },
    { value: "date-inclusive", kind: "value", inclusive: true, label: "On or before date" },
    { value: "date-exclusive", kind: "value", inclusive: false, label: "Before date" },
    { value: "moment-inclusive", kind: "reference", inclusive: true, label: "On or before Moment" },
    { value: "moment-exclusive", kind: "reference", inclusive: false, label: "Before Moment" },
  ],
} as const;

function endpointDraft(endpoint?: Endpoint): EndpointDraft {
  if (endpoint === undefined) return { kind: "none", value: "", inclusive: true };
  return {
    kind: endpoint.kind,
    value: endpoint.kind === "value" ? endpoint.value : endpoint.reference.id,
    inclusive: endpoint.inclusive,
  };
}

export function initialBoundDraft(specification: Specification): BoundDraft {
  if (specification.kind === "bounded") {
    return {
      minimum: endpointDraft(specification.range.minimum),
      maximum: endpointDraft(specification.range.maximum),
    };
  }
  const exact = specification.kind === "exact"
    ? { kind: "value" as const, value: specification.value, inclusive: true }
    : undefined;
  return { minimum: endpointDraft(exact), maximum: endpointDraft(exact) };
}

export function boundEndpoints(draft: BoundDraft): { minimum?: Endpoint; maximum?: Endpoint } {
  function endpoint(item: EndpointDraft): Endpoint | undefined {
    if (item.kind === "none") return undefined;
    if (!item.value) throw new Error("Choose a date or Moment for each endpoint.");
    return item.kind === "value"
      ? { kind: "value", value: item.value, inclusive: item.inclusive }
      : { kind: "reference", reference: { kind: "moment", id: item.value }, inclusive: item.inclusive };
  }
  const minimum = endpoint(draft.minimum);
  const maximum = endpoint(draft.maximum);
  if (minimum === undefined && maximum === undefined) {
    throw new Error("Choose at least one endpoint.");
  }
  return { ...(minimum === undefined ? {} : { minimum }), ...(maximum === undefined ? {} : { maximum }) };
}

export function BoundEditor({
  project, timeline, moment, specification, index, moments, momentStatus,
  momentResolutions, pending, setPending,
}: {
  project: Doc<"projects">;
  timeline: Doc<"timelines">;
  moment: Doc<"moments">;
  specification: Specification;
  index: number;
  moments: readonly Doc<"moments">[];
  momentStatus: string;
  momentResolutions?: ReadonlyMap<string, MomentResolution> | undefined;
  pending: boolean;
  setPending: (pending: boolean) => void;
}) {
  const updateBound = useMutation(api.moments.updateBound);
  const updateMoment = useMutation(api.moments.update);
  const [draft, setDraft] = useState<BoundDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [conversion, setConversion] = useState<"" | "exact" | "unresolved">("");
  const [conversionDate, setConversionDate] = useState("");
  const [conversionError, setConversionError] = useState<string | null>(null);
  const [converting, setConverting] = useState(false);
  const current = draft ?? initialBoundDraft(specification);
  const momentMap = new Map(moments.map((item) => [item.entityId, item]));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    try {
      const endpoints = boundEndpoints(current);
      setPending(true);
      setSaving(true);
      try {
        await updateBound({
          projectId: project._id,
          timelineId: timeline._id,
          momentId: moment._id,
          assertionId: specification.id,
          ...endpoints,
        });
        setDraft(null);
      } finally {
        setSaving(false);
        setPending(false);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We couldn't update the assertion. Please try again.");
    }
  }

  async function convert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setConversionError(null);
    if (conversion === "" || (conversion === "exact" && conversionDate === "")) {
      setConversionError("Choose a conversion and enter a date for an exact assertion.");
      return;
    }
    setPending(true);
    setConverting(true);
    try {
      await updateMoment({
        projectId: project._id,
        timelineId: timeline._id,
        momentId: moment._id,
        name: moment.name,
        ...(conversion === "exact" ? { date: conversionDate } : {}),
      });
      setConversion("");
      setConversionDate("");
    } catch (cause) {
      setConversionError(cause instanceof Error ? cause.message : "We couldn't convert the assertion. Please try again.");
    } finally {
      setConverting(false);
      setPending(false);
    }
  }

  return (
    <li>
      <details>
        <summary>Authored specification {index + 1}: {describeMomentSpecification(specification, momentMap)}</summary>
        <form className="bound-editor" id={relationshipTarget("bound", moment._id, specification.id)}
          tabIndex={-1} aria-label={`Edit assertion ${specification.id} for ${moment.name}`}
          onSubmit={(event) => void submit(event)}>
          <p className="muted">Edit the authored bounds here. Derived dates are calculated from the dependency graph and remain separate from this specification.</p>
          {momentStatus !== "Exhausted" ? (
            <p className="muted">Moment choices may be incomplete. Load more moments to see other references.</p>
          ) : null}
          {(["minimum", "maximum"] as const).map((side) => {
            const item = current[side];
            const label = side === "minimum" ? "Minimum" : "Maximum";
            const choices = endpointChoices[side];
            const selectedChoice = choices.find((choice) =>
              choice.kind === item.kind && (choice.kind === "none" || choice.inclusive === item.inclusive),
            );
            const update = (changes: Partial<EndpointDraft>) =>
              setDraft((previous) => {
                const next = previous ?? initialBoundDraft(specification);
                return { ...next, [side]: { ...next[side], ...changes } };
              });
            return (
              <fieldset key={side} disabled={pending}>
                <legend>{label}</legend>
                <label className="field">
                  <span>{label} condition</span>
                  <select value={selectedChoice?.value ?? "none"} onChange={(event) => {
                    const choice = choices.find((candidate) => candidate.value === event.target.value);
                    if (choice) {
                      update({
                        kind: choice.kind,
                        value: choice.kind === item.kind ? item.value : "",
                        inclusive: choice.inclusive,
                      });
                    }
                  }}>
                    {choices.map((choice) => (
                      <option key={choice.value} value={choice.value}>{choice.label}</option>
                    ))}
                  </select>
                </label>
                {item.kind === "value" ? (
                  <label className="field"><span>{label} date</span>
                    <input type="date" required value={item.value}
                      onChange={(event) => update({ value: event.target.value })} />
                  </label>
                ) : item.kind === "reference" ? (
                  <label className="field"><span>{label} Moment</span>
                    <select required value={item.value} onChange={(event) => update({ value: event.target.value })}>
                      <option value="">Choose a Moment</option>
                      {item.value && !momentMap.has(item.value) ? (
                        <option value={item.value}>Moment not loaded or unavailable ({item.value})</option>
                      ) : null}
                      {moments.map((choice) => (
                        <option key={choice.entityId} value={choice.entityId}>
                          {entityDisplayName(choice, moments)} ({momentResolutionLabel(
                            choice,
                            momentResolutions?.get(choice.entityId),
                          )})
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </fieldset>
            );
          })}
          {error ? <p className="error-message" role="alert">{error}</p> : null}
          <button type="submit" className="secondary-button" disabled={pending}>
            {saving ? "Saving..." : "Save bound"}
          </button>
        </form>
        {specification.kind === "bounded" && moment.specifications?.length === 1 ? (
          <form className="bound-editor" onSubmit={(event) => void convert(event)}>
            <p className="muted">Convert this assertion to an exact date or unresolved. This removes its bounds and references.</p>
            <label className="field">
              <span>Convert assertion to</span>
              <select required disabled={pending} value={conversion} onChange={(event) => {
                const value = event.target.value;
                if (value === "" || value === "exact" || value === "unresolved") setConversion(value);
              }}>
                <option value="">Choose a conversion</option>
                <option value="exact">Exact date</option>
                <option value="unresolved">Unresolved</option>
              </select>
            </label>
            {conversion === "exact" ? (
              <label className="field"><span>Conversion exact date</span>
                <input type="date" required disabled={pending} value={conversionDate}
                  onChange={(event) => setConversionDate(event.target.value)} />
              </label>
            ) : null}
            {conversionError ? <p className="error-message" role="alert">{conversionError}</p> : null}
            <button type="submit" className="secondary-button" disabled={pending}>
              {converting ? "Converting..." : "Convert assertion"}
            </button>
          </form>
        ) : null}
      </details>
    </li>
  );
}
