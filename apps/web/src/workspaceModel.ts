import type { Doc } from "../../../convex/_generated/dataModel";
import type { CalendarDurationComponent, MomentDuration } from "@temporize/core";
import {
  authoredExactDate,
  entityDisplayName,
  type MomentResolution,
} from "./momentDisplay";

export type WorkspaceSelection =
  | { kind: "moment"; id: Doc<"moments">["_id"] }
  | { kind: "duration"; id: Doc<"durations">["_id"] }
  | { kind: "order"; id: Doc<"momentConstraints">["_id"] }
  | { kind: "duration-relationship"; id: Doc<"durationConstraints">["_id"] }
  | {
    kind: "bound";
    momentId: Doc<"moments">["_id"];
    assertionId: string;
    side: "minimum" | "maximum";
  };

export function selectionKey(selection: WorkspaceSelection): string {
  return selection.kind === "bound"
    ? JSON.stringify([selection.kind, selection.momentId, selection.assertionId, selection.side])
    : JSON.stringify([selection.kind, selection.id]);
}

export type WorkspaceItem = {
  key: string;
  selection: WorkspaceSelection;
  typeLabel: string;
  name: string;
  summary: string;
  createdAt: number;
  chronologicalDate?: string | undefined;
};

export type GraphNode = {
  id: string;
  label: string;
  subtitle: string;
  kind: "moment" | "duration" | "relationship" | "missing";
  selection?: WorkspaceSelection;
  chronologicalDate?: string | undefined;
};

export type GraphLink = {
  id: string;
  source: string;
  target: string;
  label: string;
};

const relationLabels = {
  before: "is before",
  after: "is after",
  at: "is at",
  atOrBefore: "is at or before",
  atOrAfter: "is at or after",
} as const;

function describeComponents(
  components: readonly CalendarDurationComponent[],
): string {
  return components.map(({ value, unit }) =>
    `${value} ${Math.abs(value) === 1 ? unit.slice(0, -1) : unit}`,
  ).join(", then ");
}

export function describeDuration(duration: Doc<"durations">): string {
  const specificationCount =
    Number(duration.components !== undefined) +
    Number(duration.bounds !== undefined) +
    Number(duration.unresolved === true);
  if (specificationCount !== 1) return "Invalid specification";
  if (duration.unresolved === true) return "Unresolved";
  if (duration.components !== undefined) return `Exact: ${describeComponents(duration.components)}`;
  const bounds = duration.bounds;
  if (bounds === undefined) return "Invalid specification";
  const { minimum, maximum } = bounds;
  return [
    minimum && `${minimum.inclusive ? "At least" : "More than"} ${describeComponents(minimum.expression.components)}`,
    maximum && `${maximum.inclusive ? "At most" : "Less than"} ${describeComponents(maximum.expression.components)}`,
  ].filter(Boolean).join("; ");
}

export function describeMomentDuration(duration: MomentDuration): string {
  if (duration.kind === "unresolved") return "Unresolved";
  if (duration.kind === "exact") return `Exact: ${describeComponents(duration.expression.components)}`;
  const { minimum, maximum } = duration.bounds;
  return [
    minimum && `${minimum.inclusive ? "At least" : "More than"} ${describeComponents(minimum.expression.components)}`,
    maximum && `${maximum.inclusive ? "At most" : "Less than"} ${describeComponents(maximum.expression.components)}`,
  ].filter(Boolean).join("; ");
}

export function describeMoment(
  moment: Doc<"moments">,
  resolution?: MomentResolution,
): string {
  const authoredDate = authoredExactDate(moment);
  const duration = resolution?.durationEnd;
  const authoredDuration = moment.duration === undefined ? undefined : `Duration: ${describeMomentDuration(moment.duration)}`;
  const resolvedDuration = duration === undefined ? undefined
    : duration.kind === "exact" ? `End: ${duration.date ?? duration.range ?? "range unresolved"}`
      : duration.kind === "bounded" ? `End: ${duration.range ?? "bounded range"}`
        : duration.kind === "contradiction" ? "Duration bounds conflict" : "Duration end unresolved";
  const durationLabel = [authoredDuration, resolvedDuration].filter(Boolean).join("; ") || undefined;
  if (authoredDate !== undefined) return [authoredDate, durationLabel].filter(Boolean).join("; ");
  if (resolution?.state === "derived" && resolution.date !== undefined) {
    return [`Derived: ${resolution.date}${resolution.conditional ? " (conditional)" : ""}`, durationLabel].filter(Boolean).join("; ");
  }
  return ["Unresolved", durationLabel].filter(Boolean).join("; ");
}

function stableRelationshipName(
  baseName: string,
  domainId: string,
  documentId: string,
  names: ReadonlyMap<string, readonly { domainId: string; documentId: string }[]>,
): string {
  const duplicates = names.get(baseName) ?? [];
  if (duplicates.length === 1) return baseName;
  const sameDomainId = duplicates.filter((item) => item.domainId === domainId);
  return sameDomainId.length === 1
    ? `${baseName} (${domainId})`
    : `${baseName} (${domainId}, ${documentId})`;
}

export function projectWorkspace(input: {
  moments: readonly Doc<"moments">[];
  durations: readonly Doc<"durations">[];
  orders: readonly Doc<"momentConstraints">[];
  durationConstraints: readonly Doc<"durationConstraints">[];
  momentStatus: string;
  durationStatus: string;
  orderStatus: string;
  durationConstraintStatus: string;
  momentResolutions?: ReadonlyMap<string, MomentResolution> | undefined;
}): { items: WorkspaceItem[]; nodes: GraphNode[]; links: GraphLink[] } {
  const {
    moments, durations, orders, durationConstraints,
    momentStatus, durationStatus,
  } = input;
  const momentByEntityId = new Map(moments.map((moment) => [moment.entityId, moment]));
  const durationByEntityId = new Map(durations.map((duration) => [duration.entityId, duration]));
  const momentName = (id: string) => {
    const moment = momentByEntityId.get(id);
    return moment === undefined ? undefined : entityDisplayName(moment, moments);
  };
  const durationName = (id: string) => {
    const duration = durationByEntityId.get(id);
    return duration === undefined ? undefined : entityDisplayName(duration, durations);
  };
  const momentDate = (id: string): string | undefined => {
    const resolved = input.momentResolutions?.get(id)?.date;
    if (resolved !== undefined) return resolved;
    const moment = momentByEntityId.get(id);
    return moment === undefined ? undefined : authoredExactDate(moment);
  };
  const earliestMomentDate = (...ids: string[]): string | undefined =>
    ids.map(momentDate).filter((date): date is string => date !== undefined)
      .sort((left, right) => left.localeCompare(right))[0];
  const momentLabel = (id: string) => momentName(id) ??
    `Moment ${momentStatus === "Exhausted" ? "missing" : "not loaded (or missing)"} (${id})`;
  const durationLabel = (id: string) => durationName(id) ??
    `Duration ${durationStatus === "Exhausted" ? "missing" : "not loaded (or missing)"} (${id})`;

  const orderBaseNames = new Map<string, { domainId: string; documentId: string }[]>();
  for (const order of orders) {
    const baseName = `${momentLabel(order.subjectEntityId)} ` +
      `${relationLabels[order.relation]} ` +
      `${momentLabel(order.referenceEntityId)}` +
      (order.offset === undefined ? "" : ` by ${describeMomentDuration(order.offset)}`);
    const values = orderBaseNames.get(baseName) ?? [];
    values.push({ domainId: order.constraintId, documentId: String(order._id) });
    orderBaseNames.set(baseName, values);
  }
  const durationBaseNames = new Map<string, { domainId: string; documentId: string }[]>();
  for (const constraint of durationConstraints) {
    const baseName = `${momentLabel(constraint.startEntityId)} + ` +
      `${durationLabel(constraint.durationEntityId)} = ` +
      momentLabel(constraint.endEntityId);
    const values = durationBaseNames.get(baseName) ?? [];
    values.push({ domainId: constraint.constraintId, documentId: String(constraint._id) });
    durationBaseNames.set(baseName, values);
  }

  const bounds = moments.flatMap((moment) =>
    (moment.specifications ?? []).flatMap((specification) => {
      if (specification.kind !== "bounded") return [];
      return (["minimum", "maximum"] as const).flatMap((side) => {
        const endpoint = specification.range[side];
        return endpoint?.kind === "reference"
          ? [{ moment, specification, side, endpoint }]
          : [];
      });
    }),
  );

  const items: WorkspaceItem[] = [
    ...moments.map((moment) => {
      const selection: WorkspaceSelection = { kind: "moment", id: moment._id };
      return {
        key: selectionKey(selection),
        selection,
        typeLabel: "Moment",
        name: entityDisplayName(moment, moments),
        summary: describeMoment(
          moment,
          input.momentResolutions?.get(moment.entityId),
        ),
        createdAt: moment.createdAt,
        chronologicalDate: momentDate(moment.entityId),
      };
    }),
    ...durations.map((duration) => {
      const selection: WorkspaceSelection = { kind: "duration", id: duration._id };
      return {
        key: selectionKey(selection),
        selection,
        typeLabel: "Duration",
        name: entityDisplayName(duration, durations),
        summary: describeDuration(duration),
        createdAt: duration.createdAt,
      };
    }),
    ...orders.map((order) => {
      const selection: WorkspaceSelection = { kind: "order", id: order._id };
      const subject = momentLabel(order.subjectEntityId);
      const reference = momentLabel(order.referenceEntityId);
      const offset = order.offset === undefined ? undefined : describeMomentDuration(order.offset);
      const baseName = `${subject} ${relationLabels[order.relation]} ${reference}` +
        (offset === undefined ? "" : ` by ${offset}`);
      return {
        key: selectionKey(selection),
        selection,
        typeLabel: "Order relationship",
        name: stableRelationshipName(
          baseName, order.constraintId, String(order._id), orderBaseNames,
        ),
        summary: `Subject: ${subject}; reference: ${reference}` +
          (offset === undefined ? "" : `; duration offset: ${offset}`),
        createdAt: order.createdAt,
        chronologicalDate: earliestMomentDate(
          order.subjectEntityId, order.referenceEntityId,
        ),
      };
    }),
    ...durationConstraints.map((constraint) => {
      const selection: WorkspaceSelection = {
        kind: "duration-relationship",
        id: constraint._id,
      };
      const start = momentLabel(constraint.startEntityId);
      const end = momentLabel(constraint.endEntityId);
      const duration = durationLabel(constraint.durationEntityId);
      const baseName = `${start} + ${duration} = ${end}`;
      return {
        key: selectionKey(selection),
        selection,
        typeLabel: "Duration relationship",
        name: stableRelationshipName(
          baseName, constraint.constraintId, String(constraint._id), durationBaseNames,
        ),
        summary: `Start: ${start}; duration: ${duration}; end: ${end}`,
        createdAt: constraint.createdAt,
        chronologicalDate: earliestMomentDate(
          constraint.startEntityId, constraint.endEntityId,
        ),
      };
    }),
    ...bounds.map(({ moment, specification, side, endpoint }) => {
      const selection: WorkspaceSelection = {
        kind: "bound",
        momentId: moment._id,
        assertionId: specification.id,
        side,
      };
      const owner = entityDisplayName(moment, moments);
      const reference = momentLabel(endpoint.reference.id);
      const repeated = bounds.some((other) =>
        other.moment._id === moment._id &&
        other.side === side &&
        other.specification.id !== specification.id,
      );
      return {
        key: selectionKey(selection),
        selection,
        typeLabel: "Reference bound",
        name: `${side === "minimum" ? "Minimum" : "Maximum"} bound for ${owner}` +
          (repeated ? `, assertion ${specification.id}` : ""),
        summary: `${owner} ${side === "minimum"
          ? (endpoint.inclusive ? "is on or after" : "is after")
          : (endpoint.inclusive ? "is on or before" : "is before")} ${reference}` +
          ` (${endpoint.inclusive ? "inclusive" : "exclusive"})`,
        createdAt: moment.createdAt,
        chronologicalDate: momentDate(moment.entityId),
      };
    }),
  ].sort((left, right) =>
    left.createdAt - right.createdAt || left.key.localeCompare(right.key),
  );

  const nodes = items.map<GraphNode>((item) => ({
    id: item.key,
    label: item.name,
    subtitle: `${item.typeLabel} · ${item.summary}`,
    kind: item.selection.kind === "moment"
      ? "moment"
      : item.selection.kind === "duration"
        ? "duration"
        : "relationship",
    selection: item.selection,
    chronologicalDate: item.chronologicalDate,
  }));
  const links: GraphLink[] = [];
  const placeholderNodes = new Map<string, GraphNode>();

  const endpointNode = (
    type: "moment" | "duration",
    domainId: string,
  ): string => {
    if (type === "moment") {
      const moment = momentByEntityId.get(domainId);
      if (moment !== undefined) return selectionKey({ kind: "moment", id: moment._id });
    } else {
      const duration = durationByEntityId.get(domainId);
      if (duration !== undefined) return selectionKey({ kind: "duration", id: duration._id });
    }
    const key = JSON.stringify(["missing", type, domainId]);
    if (!placeholderNodes.has(key)) {
      const complete = (type === "moment" ? momentStatus : durationStatus) === "Exhausted";
      const labelType = type === "moment" ? "Moment" : "Duration";
      placeholderNodes.set(key, {
        id: key,
        label: `${labelType} ${complete ? "missing" : "not loaded (or missing)"} (${domainId})`,
        subtitle: complete ? `Missing ${labelType}` : `${labelType} pages not exhausted`,
        kind: "missing",
      });
    }
    return key;
  };
  const addLink = (
    relationship: WorkspaceSelection,
    participantType: "moment" | "duration",
    participantId: string,
    role: string,
  ) => {
    const relationshipId = selectionKey(relationship);
    const target = endpointNode(participantType, participantId);
    links.push({
      id: JSON.stringify([relationshipId, role, participantType, participantId]),
      source: relationshipId,
      target,
      label: role,
    });
  };

  for (const order of orders) {
    const selection: WorkspaceSelection = { kind: "order", id: order._id };
    addLink(selection, "moment", order.subjectEntityId, "subject");
    addLink(selection, "moment", order.referenceEntityId, "reference");
  }
  for (const constraint of durationConstraints) {
    const selection: WorkspaceSelection = {
      kind: "duration-relationship",
      id: constraint._id,
    };
    addLink(selection, "moment", constraint.startEntityId, "start");
    addLink(selection, "duration", constraint.durationEntityId, "duration");
    addLink(selection, "moment", constraint.endEntityId, "end");
  }
  for (const { moment, specification, side, endpoint } of bounds) {
    const selection: WorkspaceSelection = {
      kind: "bound",
      momentId: moment._id,
      assertionId: specification.id,
      side,
    };
    addLink(selection, "moment", moment.entityId, "bound owner");
    addLink(selection, "moment", endpoint.reference.id, `${side} reference`);
  }

  return {
    items,
    nodes: [...nodes, ...placeholderNodes.values()].sort((left, right) =>
      left.id.localeCompare(right.id),
    ),
    links: links.sort((left, right) => left.id.localeCompare(right.id)),
  };
}
