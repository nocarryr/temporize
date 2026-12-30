import type {
  CanonicalDuration,
  CanonicalMoment,
  CanonicalTarget,
  CanonicalTemporalModel,
} from "@temporize/engine";
import type { Doc } from "../../../convex/_generated/dataModel";
import {
  describeDurationComponents,
  describeMomentOffset,
  describeMomentDuration,
  type MomentResolution,
} from "./momentDisplay";
import { compareSidebarChronologicalDates } from "./workspaceOrdering";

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
  sidebarChronologicalDate?: SidebarChronologicalDate | undefined;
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

export type SidebarChronologicalDate = Extract<
  CanonicalMoment["interpretation"],
  { readonly status: "exact" }
>["value"];

const relationLabels = {
  before: "is before",
  after: "is after",
  at: "is at",
  atOrBefore: "is at or before",
  atOrAfter: "is at or after",
} as const;

export function describeDuration(duration: Doc<"durations">): string {
  const specificationCount =
    Number(duration.components !== undefined) +
    Number(duration.bounds !== undefined) +
    Number(duration.unresolved === true);
  if (specificationCount !== 1) return "Invalid specification";
  if (duration.unresolved === true) return "Unresolved";
  if (duration.components !== undefined) return `Exact: ${describeDurationComponents(duration.components)}`;
  const bounds = duration.bounds;
  if (bounds === undefined) return "Invalid specification";
  const { minimum, maximum } = bounds;
  return [
    minimum && `${minimum.inclusive ? "At least" : "More than"} ${describeDurationComponents(minimum.expression.components)}`,
    maximum && `${maximum.inclusive ? "At most" : "Less than"} ${describeDurationComponents(maximum.expression.components)}`,
  ].filter(Boolean).join("; ");
}

function describeCanonicalDuration(duration: CanonicalDuration): string {
  const interpretation = duration.interpretation;
  if (interpretation.status === "unresolved") return "Unresolved";
  if (interpretation.status === "exact") {
    return `Exact: ${describeDurationComponents(interpretation.expression.components)}`;
  }
  const { minimum, maximum } = interpretation.bounds;
  return [
    minimum && `${minimum.inclusive ? "At least" : "More than"} ${describeDurationComponents(minimum.expression.components)}`,
    maximum && `${maximum.inclusive ? "At most" : "Less than"} ${describeDurationComponents(maximum.expression.components)}`,
  ].filter(Boolean).join("; ");
}

function canonicalExactDate(moment: CanonicalMoment): string | undefined {
  const specifications = moment.authored.specifications;
  return specifications.length === 1 && specifications[0]?.kind === "exact"
    ? specifications[0].value.toString()
    : undefined;
}

function canonicalSidebarExactDate(
  moment: CanonicalMoment,
): SidebarChronologicalDate | undefined {
  return moment.interpretation.status === "exact"
    ? moment.interpretation.value
    : undefined;
}

function canonicalTargetSidebarDate(
  target: CanonicalTarget<"moment", CanonicalMoment>,
): SidebarChronologicalDate | undefined {
  return target.status === "resolved"
    ? canonicalSidebarExactDate(target.entity)
    : undefined;
}

function earliestCanonicalTargetDate(
  ...targets: CanonicalTarget<"moment", CanonicalMoment>[]
): SidebarChronologicalDate | undefined {
  return targets
    .map(canonicalTargetSidebarDate)
    .filter((date): date is SidebarChronologicalDate => date !== undefined)
    .sort(compareSidebarChronologicalDates)[0];
}

function describeCanonicalMoment(
  moment: CanonicalMoment,
  resolution?: MomentResolution,
): string {
  const duration = resolution?.durationEnd;
  const authoredDuration = moment.authored.duration === undefined
    ? undefined
    : `Duration: ${describeMomentDuration(moment.authored.duration)}`;
  const resolvedDuration = duration === undefined ? undefined
    : duration.kind === "exact" ? `End: ${duration.date ?? duration.range ?? "range unresolved"}`
      : duration.kind === "bounded" ? `End: ${duration.range ?? "bounded range"}`
        : duration.kind === "contradiction" ? "Duration bounds conflict" : "Duration end unresolved";
  const durationLabel = [authoredDuration, resolvedDuration].filter(Boolean).join("; ") || undefined;
  if (moment.interpretation.status === "contradiction" ||
      resolution?.state === "contradiction") {
    return ["Contradiction", durationLabel].filter(Boolean).join("; ");
  }
  const authoredDate = canonicalExactDate(moment);
  if (authoredDate !== undefined) {
    return [authoredDate, durationLabel].filter(Boolean).join("; ");
  }
  if (resolution?.state === "derived" && resolution.date !== undefined) {
    return [`Derived: ${resolution.date}`, durationLabel]
      .filter(Boolean).join("; ");
  }
  const interpretation = moment.interpretation;
  if (interpretation.status === "exact") {
    const label = interpretation.origin === "derived"
      ? `Derived: ${interpretation.value.toString()}`
      : interpretation.value.toString();
    return [label, durationLabel]
      .filter(Boolean).join("; ");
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
  model: CanonicalTemporalModel;
  momentResolutions?: ReadonlyMap<string, MomentResolution> | undefined;
}): { items: WorkspaceItem[]; nodes: GraphNode[]; links: GraphLink[] } {
  const { model } = input;
  const moments = model.moments;
  const durations = model.durations;
  const orders = model.momentConstraints;
  const durationConstraints = model.durationConstraints;
  const momentByEntityId = new Map<string, CanonicalMoment>(
    moments.map((moment) => [String(moment.id), moment]),
  );
  const momentDisplayName = (moment: CanonicalMoment) =>
    moments.some((other) => other.id !== moment.id && other.authored.name === moment.authored.name)
      ? `${moment.authored.name} (${moment.id})`
      : moment.authored.name;
  const durationDisplayName = (duration: CanonicalDuration) =>
    durations.some((other) => other.id !== duration.id && other.authored.name === duration.authored.name)
      ? `${duration.authored.name} (${duration.id})`
      : duration.authored.name;
  const momentDate = (id: string): string | undefined => {
    const moment = momentByEntityId.get(id);
    if (moment === undefined) return undefined;
    const resolution = input.momentResolutions?.get(id);
    if (moment.interpretation.status === "contradiction" ||
        resolution?.state === "contradiction") {
      return undefined;
    }
    if (resolution?.date !== undefined) return resolution.date;
    const authored = canonicalExactDate(moment);
    if (authored !== undefined) return authored;
    return moment.interpretation.status === "exact"
      ? moment.interpretation.value.toString()
      : undefined;
  };
  const earliestMomentDate = (...ids: string[]): string | undefined =>
    ids.map(momentDate).filter((date): date is string => date !== undefined)
      .sort((left, right) => left.localeCompare(right))[0];
  const momentTargetLabel = (target: CanonicalTarget<"moment", CanonicalMoment>) =>
    target.status === "resolved"
      ? momentDisplayName(target.entity)
      : `Moment missing (${target.key.id})`;
  const durationTargetLabel = (target: CanonicalTarget<"duration", CanonicalDuration>) =>
    target.status === "resolved"
      ? durationDisplayName(target.entity)
      : `Duration missing (${target.key.id})`;

  const orderBaseNames = new Map<string, { domainId: string; documentId: string }[]>();
  for (const order of orders) {
    const baseName = `${momentTargetLabel(order.subject)} ` +
      `${relationLabels[order.authored.relation]} ` +
      `${momentTargetLabel(order.reference)}` +
      (order.authored.offset === undefined ? "" : ` by ${describeMomentDuration(order.authored.offset)}`);
    const values = orderBaseNames.get(baseName) ?? [];
    values.push({ domainId: order.id, documentId: String(order.source._id) });
    orderBaseNames.set(baseName, values);
  }
  const durationBaseNames = new Map<string, { domainId: string; documentId: string }[]>();
  for (const constraint of durationConstraints) {
    const baseName = `${momentTargetLabel(constraint.start)} + ` +
      `${durationTargetLabel(constraint.duration)} = ` +
      momentTargetLabel(constraint.end);
    const values = durationBaseNames.get(baseName) ?? [];
    values.push({ domainId: constraint.id, documentId: String(constraint.source._id) });
    durationBaseNames.set(baseName, values);
  }

  const bounds = model.referenceRelationships;

  const items: WorkspaceItem[] = [
    ...moments.map((moment) => {
      const selection: WorkspaceSelection = { kind: "moment", id: moment.source._id };
      return {
        key: selectionKey(selection),
        selection,
        typeLabel: "Moment",
        name: momentDisplayName(moment),
        summary: describeCanonicalMoment(
          moment,
          input.momentResolutions?.get(moment.id),
        ),
        createdAt: moment.source.createdAt,
        chronologicalDate: momentDate(String(moment.id)),
        sidebarChronologicalDate: canonicalSidebarExactDate(moment),
      };
    }),
    ...durations.map((duration) => {
      const selection: WorkspaceSelection = { kind: "duration", id: duration.source._id };
      return {
        key: selectionKey(selection),
        selection,
        typeLabel: "Duration",
        name: durationDisplayName(duration),
        summary: describeCanonicalDuration(duration),
        createdAt: duration.source.createdAt,
      };
    }),
    ...orders.map((order) => {
      const selection: WorkspaceSelection = { kind: "order", id: order.source._id };
      const subject = momentTargetLabel(order.subject);
      const reference = momentTargetLabel(order.reference);
      const offset = order.authored.offset === undefined
        ? undefined
        : describeMomentDuration(order.authored.offset);
      const baseName = `${subject} ${relationLabels[order.authored.relation]} ${reference}` +
        (offset === undefined ? "" : ` by ${offset}`);
      return {
        key: selectionKey(selection),
        selection,
        typeLabel: "Order relationship",
        name: stableRelationshipName(
          baseName, order.id, String(order.source._id), orderBaseNames,
        ),
        summary: `Subject: ${subject}; reference: ${reference}` +
          (offset === undefined ? "" : `; duration offset: ${offset}`),
        createdAt: order.source.createdAt,
        chronologicalDate: earliestMomentDate(
          String(order.authored.subject.id), String(order.authored.reference.id),
        ),
        sidebarChronologicalDate: earliestCanonicalTargetDate(
          order.subject,
          order.reference,
        ),
      };
    }),
    ...durationConstraints.map((constraint) => {
      const selection: WorkspaceSelection = {
        kind: "duration-relationship",
        id: constraint.source._id,
      };
      const start = momentTargetLabel(constraint.start);
      const end = momentTargetLabel(constraint.end);
      const duration = durationTargetLabel(constraint.duration);
      const baseName = `${start} + ${duration} = ${end}`;
      return {
        key: selectionKey(selection),
        selection,
        typeLabel: "Duration relationship",
        name: stableRelationshipName(
          baseName, constraint.id, String(constraint.source._id), durationBaseNames,
        ),
        summary: `Start: ${start}; duration: ${duration}; end: ${end}`,
        createdAt: constraint.source.createdAt,
        chronologicalDate: earliestMomentDate(
          String(constraint.authored.start.id), String(constraint.authored.end.id),
        ),
        sidebarChronologicalDate: earliestCanonicalTargetDate(
          constraint.start,
          constraint.end,
        ),
      };
    }),
    ...bounds.map((bound) => {
      if (bound.subject.status !== "resolved") {
        throw new Error(`Canonical reference-bound owner is missing: ${bound.source.moment.id}`);
      }
      const moment = bound.subject.entity;
      const side = bound.source.side;
      const endpoint = bound.source.endpoint;
      const selection: WorkspaceSelection = {
        kind: "bound",
        momentId: moment.source._id,
        assertionId: bound.authoredAssertionId,
        side,
      };
      const owner = momentDisplayName(moment);
      const reference = momentTargetLabel(bound.reference);
      const repeated = bounds.some((other) =>
        other.source.moment.id === moment.id &&
        other.source.side === side &&
        other.authoredAssertionId !== bound.authoredAssertionId,
      );
      return {
        key: selectionKey(selection),
        selection,
        typeLabel: "Reference bound",
        name: `${side === "minimum" ? "Minimum" : "Maximum"} bound for ${owner}` +
          (repeated ? `, assertion ${bound.authoredAssertionId}` : ""),
        summary: `${owner} ${side === "minimum"
          ? (endpoint.inclusive ? "is on or after" : "is after")
          : (endpoint.inclusive ? "is on or before" : "is before")} ${reference}` +
          ` (${endpoint.inclusive ? "inclusive" : "exclusive"})` +
          (endpoint.offset === undefined ? "" : ` by ${describeMomentOffset(endpoint.offset)}`),
        createdAt: moment.source.createdAt,
        chronologicalDate: momentDate(String(moment.id)),
        sidebarChronologicalDate: canonicalSidebarExactDate(moment),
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
    target: CanonicalTarget<"moment", CanonicalMoment> |
      CanonicalTarget<"duration", CanonicalDuration>,
  ): string => {
    if (target.status === "resolved" && target.key.kind === "moment") {
      const momentTarget = target as Extract<
        CanonicalTarget<"moment", CanonicalMoment>,
        { readonly status: "resolved" }
      >;
      return selectionKey({ kind: "moment", id: momentTarget.entity.source._id });
    }
    if (target.status === "resolved" && target.key.kind === "duration") {
      const durationTarget = target as Extract<
        CanonicalTarget<"duration", CanonicalDuration>,
        { readonly status: "resolved" }
      >;
      return selectionKey({ kind: "duration", id: durationTarget.entity.source._id });
    }
    const domainId = target.key.id;
    const key = JSON.stringify(["missing", type, domainId]);
    if (!placeholderNodes.has(key)) {
      const labelType = type === "moment" ? "Moment" : "Duration";
      placeholderNodes.set(key, {
        id: key,
        label: `${labelType} missing (${domainId})`,
        subtitle: `Missing ${labelType}`,
        kind: "missing",
      });
    }
    return key;
  };
  const addLink = (
    relationship: WorkspaceSelection,
    participantType: "moment" | "duration",
    participant: CanonicalTarget<"moment", CanonicalMoment> |
      CanonicalTarget<"duration", CanonicalDuration>,
    role: string,
  ) => {
    const relationshipId = selectionKey(relationship);
    const target = endpointNode(participantType, participant);
    links.push({
      id: JSON.stringify([relationshipId, role, participantType, participant.key.id]),
      source: relationshipId,
      target,
      label: role,
    });
  };

  for (const order of orders) {
    const selection: WorkspaceSelection = { kind: "order", id: order.source._id };
    addLink(selection, "moment", order.subject, "subject");
    addLink(selection, "moment", order.reference, "reference");
  }
  for (const constraint of durationConstraints) {
    const selection: WorkspaceSelection = {
      kind: "duration-relationship",
      id: constraint.source._id,
    };
    addLink(selection, "moment", constraint.start, "start");
    addLink(selection, "duration", constraint.duration, "duration");
    addLink(selection, "moment", constraint.end, "end");
  }
  for (const bound of bounds) {
    if (bound.subject.status !== "resolved") continue;
    const moment = bound.subject.entity;
    const side = bound.source.side;
    const selection: WorkspaceSelection = {
      kind: "bound",
      momentId: moment.source._id,
      assertionId: bound.authoredAssertionId,
      side,
    };
    addLink(selection, "moment", bound.subject, "bound owner");
    addLink(selection, "moment", bound.reference, `${side} reference`);
  }

  return {
    items,
    nodes: [...nodes, ...placeholderNodes.values()].sort((left, right) =>
      left.id.localeCompare(right.id),
    ),
    links: links.sort((left, right) => left.id.localeCompare(right.id)),
  };
}
