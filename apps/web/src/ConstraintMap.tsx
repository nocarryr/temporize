import { parseEntityId } from "@temporize/core";
import { analyzeCalculationDependencies } from "@temporize/engine";
import type { Doc } from "../../../convex/_generated/dataModel";
import { entityDisplayName } from "./momentDisplay";
import { EditRelationshipLink, relationshipTarget } from "./relationshipNavigation";

export type RelationshipSelection =
  | { kind: "order"; id: Doc<"momentConstraints">["_id"] }
  | { kind: "duration"; id: Doc<"durationConstraints">["_id"] }
  | { kind: "bound"; momentId: Doc<"moments">["_id"]; assertionId: string; side: "minimum" | "maximum" };

export function referenceBounds(moments: readonly Doc<"moments">[]) {
  return moments.flatMap((moment) =>
    (moment.specifications ?? []).flatMap((specification) => {
      if (specification.kind !== "bounded") return [];
      return (["minimum", "maximum"] as const).flatMap((side) => {
        const endpoint = specification.range[side];
        if (endpoint?.kind !== "reference") return [];
        return [{ moment, specification, side, endpoint }];
      });
    }));
}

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
  selectedRelationship: RelationshipSelection | null;
  onSelectRelationship: (selection: RelationshipSelection | null) => void;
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
  selectedRelationship, onSelectRelationship,
}: Props) {
  const momentById = new Map(moments.map((moment) => [moment.entityId, moment]));
  const durationById = new Map(durations.map((duration) => [duration.entityId, duration]));
  const incomplete = [
    ["Moments", momentStatus],
    ["Moment relationships", orderStatus],
    ["Durations", durationStatus],
    ["Duration relationships", durationConstraintStatus],
  ].filter(([, status]) => status !== "Exhausted").map(([name]) => name);
  const momentName = (id: string) => {
    const moment = momentById.get(id);
    return moment ? entityDisplayName(moment, moments)
      : `Moment ${momentStatus === "Exhausted" ? "missing" : "not loaded (or missing)"} (${id})`;
  };
  const durationName = (id: string) => {
    const duration = durationById.get(id);
    return duration ? entityDisplayName(duration, durations)
      : `Duration ${durationStatus === "Exhausted" ? "missing" : "not loaded (or missing)"} (${id})`;
  };
  const orderName = (order: Doc<"momentConstraints">) => {
    const name = `${momentName(order.subjectEntityId)} ${relationLabels[order.relation]} ${momentName(order.referenceEntityId)}`;
    return orders.some((other) => other._id !== order._id &&
      other.subjectEntityId === order.subjectEntityId && other.referenceEntityId === order.referenceEntityId &&
      other.relation === order.relation) ? `${name} (${order.constraintId})` : name;
  };
  const durationRelationshipName = (edge: Doc<"durationConstraints">) => {
    const name = `${momentName(edge.startEntityId)} + ${durationName(edge.durationEntityId)} = ${momentName(edge.endEntityId)}`;
    return durationConstraints.some((other) => other._id !== edge._id &&
      other.startEntityId === edge.startEntityId && other.endEntityId === edge.endEntityId &&
      other.durationEntityId === edge.durationEntityId) ? `${name} (${edge.constraintId})` : name;
  };
  function momentRef(id: string) {
    const moment = momentById.get(id);
    if (!moment) {
      return (
        <span className="map-entity-missing">
          Moment {momentStatus === "Exhausted" ? "missing" : "not loaded (or missing)"} ({id})
        </span>
      );
    }
    return (
      <span className="map-entity">
        <button type="button" className="map-moment" aria-pressed={id === selectedEntityId}
          aria-label={`Select Moment ${momentName(id)}`}
          onClick={() => onSelectMoment(id)}>
          Moment: {entityDisplayName(moment, moments)}
        </button>
        <EditRelationshipLink target={relationshipTarget("moment", moment._id)}
          label={`Edit Moment ${momentName(id)}`} linkText="Edit Moment"
          onNavigate={() => onSelectMoment(id)} />
      </span>
    );
  }

  function durationRef(id: string) {
    const duration = durationById.get(id);
    if (!duration) {
      return <span className="map-duration">Duration: {durationStatus === "Exhausted"
        ? "missing" : "not loaded (or missing)"} ({id})</span>;
    }
    const editable = Number(duration.components !== undefined) + Number(duration.bounds !== undefined) +
      Number(duration.unresolved === true) === 1;
    return <span className="map-entity">
      <span className="map-duration">Duration: {entityDisplayName(duration, durations)}</span>
      {editable ? <EditRelationshipLink target={relationshipTarget("duration-entity", duration._id)}
        label={`Edit Duration ${durationName(id)}`} linkText="Edit Duration" /> : <span> (invalid specification)</span>}
    </span>;
  }

  const bounds = referenceBounds(moments);
  const boundName = (moment: Doc<"moments">, assertionId: string, side: "minimum" | "maximum") => {
    const name = `${side} bound for Moment ${momentName(moment.entityId)}`;
    return bounds.some((item) => item.moment._id === moment._id && item.side === side &&
      item.specification.id !== assertionId) ? `${name}, assertion ${assertionId}` : name;
  };
  const dependencies = [
    ...durationConstraints
      .filter((edge) => momentById.has(edge.startEntityId) && momentById.has(edge.endEntityId))
      .map((edge) => ({ input: edge.startEntityId, result: edge.endEntityId })),
    ...bounds
      .filter(({ endpoint }) => momentById.has(endpoint.reference.id))
      .map(({ moment, endpoint }) => ({ input: endpoint.reference.id, result: moment.entityId })),
  ];
  const cycles = analyzeCalculationDependencies(dependencies.map(({ input, result }) => ({
    input: { kind: "moment" as const, id: parseEntityId(input) },
    result: { kind: "moment" as const, id: parseEntityId(result) },
  })));

  return (
    <section className="constraint-map" aria-labelledby="constraint-map-heading">
      <h3 id="constraint-map-heading">Constraint and dependency map</h3>
      <p className="muted">Select a relationship to identify its endpoints on the timeline.
        Select a Moment at any endpoint to select it independently in the workspace.
        Arrows describe the authored direction, not a calculated date.</p>
      {selectedRelationship ? (
        <button type="button" className="secondary-button"
          onClick={() => onSelectRelationship(null)}>Clear relationship selection</button>
      ) : null}
      <p role="status" className="muted">{incomplete.length
        ? `Incomplete pages: ${incomplete.join(", ")}. The map and cycle warnings may be incomplete. Use the existing load more controls.`
        : "All map pages loaded. References absent from their loaded type are missing."}</p>
      {cycles.kind === "cyclic" ? (
        <div className="map-warning">
          <p>Dependency cycle warning: these are structural dependencies, not necessarily
            contradictions. Review the relationships below; cyclic dependencies may block
            calculation until resolved.</p>
          <ul>{cycles.cycles.map((cycle) => {
            const ids = new Set<string>(cycle.entities.map((entity) => entity.id));
            const durationEdges = durationConstraints.filter((edge) =>
              ids.has(edge.startEntityId) && ids.has(edge.endEntityId),
            );
            const boundEdges = bounds.filter(({ moment, endpoint }) =>
              ids.has(moment.entityId) && ids.has(endpoint.reference.id),
            );
            return (
              <li key={JSON.stringify(cycle.entities.map((entity) => entity.id))}>
                {cycle.entities.map((entity, index) => (
                  <span key={entity.id}>{index > 0 ? ", " : ""}{momentRef(entity.id)}</span>
                ))}
                <ul aria-label="Relationships involved in this cycle">
                  {durationEdges.map((edge) => (
                    <li key={`duration-${edge._id}`}>
                      Duration relationship {durationRelationshipName(edge)}
                      <EditRelationshipLink target={relationshipTarget("duration", edge._id)}
                        label={`Edit cyclic Duration relationship ${durationRelationshipName(edge)}`} />
                    </li>
                  ))}
                  {boundEdges.map(({ moment, specification, side }) => (
                    <li key={`bound-${moment._id}-${specification.id}-${side}`}>
                      {boundName(moment, specification.id, side)}
                      <EditRelationshipLink target={relationshipTarget("bound", moment._id, specification.id)}
                        label={`Edit cyclic ${boundName(moment, specification.id, side)}`} />
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}</ul>
        </div>
      ) : null}
      <p className="muted">Cycle warnings cover loaded Duration start → end and authored
        Moment-reference bound dependencies. Order relationships are not included in cycle analysis.</p>
      {orders.length + durationConstraints.length + bounds.length === 0 ? (
        <p>No relationships in the loaded pages.</p>
      ) : (
        <ul className="map-relations" aria-label="Loaded constraints and dependencies">
          {orders.map((order) => (
            <li key={`order-${order._id}`} className={selectedRelationship?.kind === "order" &&
              selectedRelationship.id === order._id ? "map-relationship-selected" : undefined}>
              <div className="map-relation-controls">
                <button type="button" className="map-relationship-select"
                  aria-pressed={selectedRelationship?.kind === "order" && selectedRelationship.id === order._id}
                  aria-label={`Select Moment relationship ${orderName(order)}`}
                  onClick={() => onSelectRelationship({ kind: "order", id: order._id })}>
                  {selectedRelationship?.kind === "order" && selectedRelationship.id === order._id
                    ? "Endpoints highlighted" : "Highlight endpoints"}
                </button>
                <EditRelationshipLink target={relationshipTarget("order", order._id)}
                  label={`Edit Moment relationship ${orderName(order)}`} linkText="Edit relationship" />
              </div>
              <p className="map-relation-summary">
                <strong>Order:</strong> {momentRef(order.subjectEntityId)}{" "}
                {relationLabels[order.relation]} → {momentRef(order.referenceEntityId)}
              </p>
            </li>
          ))}
          {durationConstraints.map((edge) => (
            <li key={`duration-${edge._id}`} className={selectedRelationship?.kind === "duration" &&
              selectedRelationship.id === edge._id ? "map-relationship-selected" : undefined}>
              <div className="map-relation-controls">
                <button type="button" className="map-relationship-select"
                  aria-pressed={selectedRelationship?.kind === "duration" && selectedRelationship.id === edge._id}
                  aria-label={`Select Duration relationship ${durationRelationshipName(edge)}`}
                  onClick={() => onSelectRelationship({ kind: "duration", id: edge._id })}>
                  {selectedRelationship?.kind === "duration" && selectedRelationship.id === edge._id
                    ? "Endpoints highlighted" : "Highlight endpoints"}
                </button>
                <EditRelationshipLink target={relationshipTarget("duration", edge._id)}
                  label={`Edit Duration relationship ${durationRelationshipName(edge)}`} linkText="Edit relationship" />
              </div>
              <p className="map-relation-summary">
                <strong>Duration relationship:</strong> start {momentRef(edge.startEntityId)} → end{" "}
                {momentRef(edge.endEntityId)}; using {durationRef(edge.durationEntityId)}
              </p>
            </li>
          ))}
          {bounds.map(({ moment, specification, side, endpoint }) => {
            const selected = selectedRelationship?.kind === "bound" &&
              selectedRelationship.momentId === moment._id &&
              selectedRelationship.assertionId === specification.id && selectedRelationship.side === side;
            return (
              <li key={JSON.stringify(["bound", moment._id, specification.id, side])}
                className={selected ? "map-relationship-selected" : undefined}>
                <div className="map-relation-controls">
                  <button type="button" className="map-relationship-select" aria-pressed={selected}
                    aria-label={`Select ${boundName(moment, specification.id, side)}`}
                    onClick={() => onSelectRelationship({
                      kind: "bound", momentId: moment._id, assertionId: specification.id, side,
                    })}>
                    {selected ? "Endpoints highlighted" : "Highlight endpoints"}
                  </button>
                  <EditRelationshipLink target={relationshipTarget("bound", moment._id, specification.id)}
                    label={`Edit ${boundName(moment, specification.id, side)}`}
                    linkText="Edit bound" />
                </div>
                <p className="map-relation-summary">
                  <strong>Authored {side} bound:</strong> {momentRef(moment.entityId)}{" "}
                  {side === "minimum"
                    ? (endpoint.inclusive ? "is on or after" : "is after")
                    : (endpoint.inclusive ? "is on or before" : "is before")} →{" "}
                  {momentRef(endpoint.reference.id)} ({endpoint.inclusive ? "inclusive" : "exclusive"})
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
