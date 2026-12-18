import { parseEntityId } from "@temporize/core";
import { analyzeCalculationDependencies } from "@temporize/engine";
import type { Doc } from "../../../convex/_generated/dataModel";
import { entityDisplayName } from "./momentDisplay";
import { projectTimeline } from "./timelineProjection";

export type WorkspaceDiagnosticsProps = {
  moments: readonly Doc<"moments">[];
  orders: readonly Doc<"momentConstraints">[];
  durations: readonly Doc<"durations">[];
  durationConstraints: readonly Doc<"durationConstraints">[];
  complete: boolean;
};

type ReferenceBound = {
  moment: Doc<"moments">;
  assertionId: string;
  side: "minimum" | "maximum";
  referenceId: string;
};

type MissingReference = {
  kind: "Moment" | "Duration";
  id: string;
  uses: Set<string>;
};

const relationLabels = {
  before: "is before",
  after: "is after",
  at: "is at",
  atOrBefore: "is at or before",
  atOrAfter: "is at or after",
} as const;

function referenceBounds(moments: readonly Doc<"moments">[]): ReferenceBound[] {
  return moments.flatMap((moment) =>
    (moment.specifications ?? []).flatMap((specification) => {
      if (specification.kind !== "bounded") return [];
      return (["minimum", "maximum"] as const).flatMap((side) => {
        const endpoint = specification.range[side];
        return endpoint?.kind === "reference"
          ? [{ moment, assertionId: specification.id, side, referenceId: endpoint.reference.id }]
          : [];
      });
    }));
}

function uniqueUses(
  items: readonly MissingReference[],
): readonly MissingReference[] {
  return [...items]
    .map((item) => ({ ...item, uses: new Set(item.uses) }))
    .sort((left, right) => left.kind.localeCompare(right.kind) || left.id.localeCompare(right.id));
}

function missingReferences(
  moments: readonly Doc<"moments">[],
  orders: readonly Doc<"momentConstraints">[],
  durations: readonly Doc<"durations">[],
  durationConstraints: readonly Doc<"durationConstraints">[],
  bounds: readonly ReferenceBound[],
): readonly MissingReference[] {
  const momentIds = new Set(moments.map((moment) => moment.entityId));
  const durationIds = new Set(durations.map((duration) => duration.entityId));
  const missing = new Map<string, MissingReference>();
  const add = (kind: "Moment" | "Duration", id: string, use: string) => {
    const key = `${kind}:${id}`;
    const existing = missing.get(key);
    if (existing) {
      existing.uses.add(use);
    } else {
      missing.set(key, { kind, id, uses: new Set([use]) });
    }
  };
  for (const order of orders) {
    if (!momentIds.has(order.subjectEntityId)) {
      add("Moment", order.subjectEntityId, "Moment relationship subject");
    }
    if (!momentIds.has(order.referenceEntityId)) {
      add("Moment", order.referenceEntityId, "Moment relationship reference");
    }
  }
  for (const edge of durationConstraints) {
    if (!momentIds.has(edge.startEntityId)) {
      add("Moment", edge.startEntityId, "Duration relationship start");
    }
    if (!momentIds.has(edge.endEntityId)) {
      add("Moment", edge.endEntityId, "Duration relationship end");
    }
    if (!durationIds.has(edge.durationEntityId)) {
      add("Duration", edge.durationEntityId, "Duration relationship");
    }
  }
  for (const bound of bounds) {
    if (!momentIds.has(bound.referenceId)) {
      add(
        "Moment",
        bound.referenceId,
        `${bound.side} bound on Moment ${bound.moment.name}`,
      );
    }
  }
  return uniqueUses([...missing.values()]);
}

function authoredSummary(moment: Doc<"moments">): string {
  if (moment.specifications === undefined) {
    return moment.date === undefined
      ? "no recoverable authored assertion"
      : `authored exact date ${moment.date}`;
  }
  if (moment.specifications.length === 0) return "no authored assertions";
  const exact = moment.specifications
    .filter((specification) => specification.kind === "exact")
    .map((specification) => specification.value);
  const bounded = moment.specifications.filter((specification) => specification.kind === "bounded").length;
  const unresolved = moment.specifications.filter((specification) => specification.kind === "unresolved").length;
  const details = [
    ...exact.map((date) => `authored exact date ${date}`),
    ...(bounded > 0 ? [`${bounded} authored bounded assertion${bounded === 1 ? "" : "s"}`] : []),
    ...(unresolved > 0 ? [`${unresolved} authored unresolved assertion${unresolved === 1 ? "" : "s"}`] : []),
  ];
  return details.join("; ");
}

function durationSummary(duration: Doc<"durations">): string {
  const variants = Number(duration.components !== undefined) +
    Number(duration.bounds !== undefined) + Number(duration.unresolved === true);
  if (variants !== 1) return "invalid authored specification";
  if (duration.unresolved === true) return "authored unresolved";
  return duration.bounds !== undefined ? "authored bounded Duration" : "authored Duration expression";
}

export function WorkspaceDiagnostics({
  moments,
  orders,
  durations,
  durationConstraints,
  complete,
}: WorkspaceDiagnosticsProps) {
  const momentById = new Map(moments.map((moment) => [moment.entityId, moment]));
  const durationById = new Map(durations.map((duration) => [duration.entityId, duration]));
  const momentName = (id: string) => {
    const moment = momentById.get(id);
    return moment === undefined ? "a missing Moment" : `Moment ${entityDisplayName(moment, moments)}`;
  };
  const durationName = (id: string) => {
    const duration = durationById.get(id);
    return duration === undefined
      ? "a missing Duration"
      : `Duration ${entityDisplayName(duration, durations)}`;
  };
  const bounds = referenceBounds(moments);

  if (!complete) {
    return (
      <section className="workspace-diagnostics" aria-label="Workspace diagnostics">
        <p className="workspace-diagnostics-incomplete" role="status">
          Diagnostics incomplete: one or more Moment, Moment relationship, Duration, or Duration
          relationship pages have not loaded.
        </p>
        <p>
          This loaded snapshot cannot establish a calculated consistency result, contradiction,
          unresolved result, dependency cycle, or missing reference. Those conclusions are withheld.
        </p>
        <p>
          Loaded Moment participants: {moments.length === 0
            ? "none"
            : moments.map((moment) => entityDisplayName(moment, moments)).join(", ")}.
        </p>
        <p>
          Loaded Duration participants: {durations.length === 0
            ? "none"
            : durations.map((duration) => entityDisplayName(duration, durations)).join(", ")}.
        </p>
      </section>
    );
  }

  const dependencies = [
    ...durationConstraints
      .filter((edge) => momentById.has(edge.startEntityId) && momentById.has(edge.endEntityId))
      .map((edge) => ({
        input: { kind: "moment" as const, id: parseEntityId(edge.startEntityId) },
        result: { kind: "moment" as const, id: parseEntityId(edge.endEntityId) },
      })),
    ...bounds
      .filter((bound) => momentById.has(bound.referenceId))
      .map((bound) => ({
        input: { kind: "moment" as const, id: parseEntityId(bound.referenceId) },
        result: { kind: "moment" as const, id: parseEntityId(bound.moment.entityId) },
      })),
  ];
  const cycles = analyzeCalculationDependencies(dependencies);
  const missing = missingReferences(
    moments,
    orders,
    durations,
    durationConstraints,
    bounds,
  );
  let projection: ReturnType<typeof projectTimeline> | null = null;
  let projectionError: string | null = null;
  try {
    projection = projectTimeline(moments, orders, durations, durationConstraints);
  } catch (error) {
    projectionError = error instanceof Error ? error.message : String(error);
  }

  return (
    <section className="workspace-diagnostics" aria-label="Workspace diagnostics">
      <p>Diagnostics complete: all four workspace data sources are loaded.</p>
      {projectionError !== null ? (
        <p className="workspace-diagnostics-error" role="alert">
          The complete data could not be evaluated: {projectionError}. No calculated conclusion
          is available.
        </p>
      ) : projection?.status === "consistent" ? (
        <p className="workspace-diagnostics-consistent" role="status">
          The complete combined temporal model is consistent.
        </p>
      ) : projection?.status === "unresolved" ? (
        <p className="workspace-diagnostics-unresolved" role="status">
          The complete combined temporal model is unresolved. A calculated result is not available
          for every participant; any displayed derived result is conditional.
        </p>
      ) : (
        <p className="workspace-diagnostics-contradiction" role="status">
          The complete combined temporal model is contradictory. Derived results are conditional,
          not authoritative conclusions.
        </p>
      )}

      <h4>Moment results</h4>
      {moments.length === 0 ? <p>No Moment participants are present.</p> : (
        <ul>
          {moments.map((moment) => {
            const resolution = projection?.moments.get(moment.entityId);
            const authored = authoredSummary(moment);
            let result: string;
            if (projection === null) {
              result = "Not evaluated";
            } else if (resolution?.state === "derived") {
              result = `Derived ${resolution.date ?? resolution.range ?? "result"}${
                resolution.conditional ? " (conditional)" : ""
              }`;
            } else if (resolution?.state === "specified") {
              result = resolution.date === undefined
                ? `Authored bounded result${resolution.range === undefined
                    ? ""
                    : `: ${resolution.range}`}`
                : `Authored exact date ${resolution.date}`;
            } else {
              result = "Unresolved; no calculated date is available";
            }
            return (
              <li key={moment._id}>
                <strong>{momentName(moment.entityId)}</strong>: {result}. Authoring: {authored}.
              </li>
            );
          })}
        </ul>
      )}

      <h4>Duration participants</h4>
      {durations.length === 0 ? <p>No Duration participants are present.</p> : (
        <ul>
          {durations.map((duration) => (
            <li key={duration._id}>
              <strong>{durationName(duration.entityId)}</strong>: {durationSummary(duration)}.
            </li>
          ))}
        </ul>
      )}

      <h4>Missing references</h4>
      {missing.length === 0 ? <p>No references are missing from the complete data.</p> : (
        <ul>
          {missing.map((reference) => (
            <li key={`${reference.kind}-${reference.id}`}>
              <strong>Missing {reference.kind} reference</strong>: used by{" "}
              {[...reference.uses].join("; ")}.
            </li>
          ))}
        </ul>
      )}

      <h4>Dependency cycles</h4>
      {cycles.kind === "acyclic" ? (
        <p>No structural dependency cycle is present.</p>
      ) : (
        <div className="workspace-diagnostics-cycle">
          <p>
            Structural dependency cycle detected. Cycles are not necessarily temporal
            contradictions; this warning covers calculation dependencies only.
          </p>
          <ul>
            {cycles.cycles.map((cycle, index) => {
              const ids = new Set<string>(cycle.entities.map((entity) => entity.id));
              const edges = durationConstraints.filter(
                (edge) => ids.has(edge.startEntityId) && ids.has(edge.endEntityId),
              );
              const involvedBounds = bounds.filter(
                (bound) => ids.has(bound.moment.entityId) && ids.has(bound.referenceId),
              );
              return (
                <li key={`${index}-${cycle.entities.map((entity) => entity.id).join(",")}`}>
                  <strong>Participants:</strong>{" "}
                  {cycle.entities.map((entity) => momentName(entity.id)).join(", ")}.
                  <ul aria-label="Relationships in this dependency cycle">
                    {edges.map((edge) => (
                      <li key={`duration-${edge._id}`}>
                        Duration relationship: {momentName(edge.startEntityId)} +{" "}
                        {durationName(edge.durationEntityId)} → {momentName(edge.endEntityId)}.
                      </li>
                    ))}
                    {involvedBounds.map((bound) => (
                      <li key={`bound-${bound.moment._id}-${bound.assertionId}-${bound.side}`}>
                        Authored {bound.side} bound: {momentName(bound.moment.entityId)} depends on{" "}
                        {momentName(bound.referenceId)}.
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <p>
        Cycle analysis includes Duration start → end dependencies and authored Moment-reference
        bounds. Moment order relationships are excluded from cycle analysis.
      </p>

      <h4>Authored relationships</h4>
      {orders.length + durationConstraints.length + bounds.length === 0 ? (
        <p>No authored relationships are present.</p>
      ) : (
        <ul>
          {orders.map((order) => (
            <li key={`order-${order._id}`}>
              Order: {momentName(order.subjectEntityId)} {relationLabels[order.relation]}{" "}
              {momentName(order.referenceEntityId)}.
            </li>
          ))}
          {durationConstraints.map((edge) => (
            <li key={`duration-${edge._id}`}>
              Duration: {momentName(edge.startEntityId)} + {durationName(edge.durationEntityId)} →{" "}
              {momentName(edge.endEntityId)}.
            </li>
          ))}
          {bounds.map((bound) => (
            <li key={`bound-${bound.moment._id}-${bound.assertionId}-${bound.side}`}>
              Authored {bound.side} bound: {momentName(bound.moment.entityId)} references{" "}
              {momentName(bound.referenceId)}.
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
