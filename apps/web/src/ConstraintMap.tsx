import { parseEntityId } from "@temporize/core";
import { analyzeCalculationDependencies } from "@temporize/engine";
import type { Doc } from "../../../convex/_generated/dataModel";

type Props = {
  moments: readonly Doc<"moments">[];
  orders: readonly Doc<"momentConstraints">[];
  durations: readonly Doc<"durations">[];
  durationConstraints: readonly Doc<"durationConstraints">[];
  momentStatus: string;
  orderStatus: string;
  durationStatus: string;
  durationConstraintStatus: string;
  selectedEntityId: string;
  onSelectMoment: (id: string) => void;
};

const relationLabels = {
  before: "is before",
  after: "is after",
  at: "is at",
  atOrBefore: "is at or before",
  atOrAfter: "is at or after",
} as const;

export function ConstraintMap({
  moments, orders, durations, durationConstraints, momentStatus, orderStatus,
  durationStatus, durationConstraintStatus, selectedEntityId, onSelectMoment,
}: Props) {
  const momentById = new Map(moments.map((moment) => [moment.entityId, moment]));
  const durationById = new Map(durations.map((duration) => [duration.entityId, duration]));
  const incomplete = [
    ["Moments", momentStatus],
    ["Moment relationships", orderStatus],
    ["Durations", durationStatus],
    ["Duration relationships", durationConstraintStatus],
  ].filter(([, status]) => status !== "Exhausted").map(([name]) => name);
  const cycles = analyzeCalculationDependencies(durationConstraints
    .filter((edge) => momentById.has(edge.startEntityId) && momentById.has(edge.endEntityId))
    .map((edge) => ({
      input: { kind: "moment" as const, id: parseEntityId(edge.startEntityId) },
      result: { kind: "moment" as const, id: parseEntityId(edge.endEntityId) },
    })));

  function momentRef(id: string) {
    const moment = momentById.get(id);
    if (!moment) {
      return <span>Moment {momentStatus === "Exhausted" ? "missing" : "not loaded (or missing)"} ({id})</span>;
    }
    return (
      <button type="button" className="map-moment" aria-pressed={id === selectedEntityId}
        aria-label={`Select Moment ${moment.name} (${id})`}
        onClick={() => onSelectMoment(id)}>
        Moment: {moment.name} ({id})
      </button>
    );
  }

  function durationRef(id: string) {
    const duration = durationById.get(id);
    return <span className="map-duration">Duration: {duration
      ? `${duration.name} (${id})`
      : `${durationStatus === "Exhausted" ? "missing" : "not loaded (or missing)"} (${id})`}</span>;
  }

  const bounds = moments.flatMap((moment) =>
    (moment.specifications ?? []).flatMap((specification) => {
      if (specification.kind !== "bounded") return [];
      return (["minimum", "maximum"] as const).flatMap((side) => {
        const endpoint = specification.range[side];
        if (endpoint?.kind !== "reference") return [];
        return [{ moment, specification, side, endpoint }];
      });
    }));

  return (
    <section className="constraint-map" aria-labelledby="constraint-map-heading">
      <h3 id="constraint-map-heading">Constraint and dependency map</h3>
      <p className="muted">Select a Moment at any endpoint to select it in the workspace.
        Arrows describe the authored direction, not a calculated date.</p>
      <p role="status" className="muted">{incomplete.length
        ? `Incomplete pages: ${incomplete.join(", ")}. The map and cycle warnings may be incomplete. Use the existing load more controls.`
        : "All map pages loaded. References absent from their loaded type are missing."}</p>
      {cycles.kind === "cyclic" ? (
        <div className="map-warning">
          <p>Dependency cycle warning: these Duration relationships form calculation cycles,
            not necessarily contradictions.</p>
          <ul>{cycles.cycles.map((cycle) => (
            <li key={cycle.entities.map((entity) => entity.id).join("|")}>
              {cycle.entities.map((entity, index) => (
                <span key={entity.id}>{index > 0 ? ", " : ""}{momentRef(entity.id)}</span>
              ))}
            </li>
          ))}</ul>
        </div>
      ) : null}
      <p className="muted">Cycle warnings cover loaded Duration start → end dependencies;
        order relationships and reference bounds are not included in cycle analysis.</p>
      {orders.length + durationConstraints.length + bounds.length === 0 ? (
        <p>No relationships in the loaded pages.</p>
      ) : (
        <ul className="map-relations" aria-label="Loaded constraints and dependencies">
          {orders.map((order) => (
            <li key={`order-${order._id}`}>
              <strong>Order:</strong> {momentRef(order.subjectEntityId)}{" "}
              {relationLabels[order.relation]} → {momentRef(order.referenceEntityId)}
            </li>
          ))}
          {durationConstraints.map((edge) => (
            <li key={`duration-${edge._id}`}>
              <strong>Duration relationship:</strong> start {momentRef(edge.startEntityId)} → end{" "}
              {momentRef(edge.endEntityId)}; using {durationRef(edge.durationEntityId)}
            </li>
          ))}
          {bounds.map(({ moment, specification, side, endpoint }) => (
            <li key={`bound-${moment._id}-${specification.id}-${side}`}>
              <strong>Authored {side} bound:</strong> {momentRef(moment.entityId)}{" "}
              {side === "minimum"
                ? (endpoint.inclusive ? "is on or after" : "is after")
                : (endpoint.inclusive ? "is on or before" : "is before")} →{" "}
              {momentRef(endpoint.reference.id)} ({endpoint.inclusive ? "inclusive" : "exclusive"})
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
