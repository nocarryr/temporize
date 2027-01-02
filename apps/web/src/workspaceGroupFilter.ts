import type { CanonicalTemporalModel } from "@temporize/engine";
import type { Id, Doc } from "../../../convex/_generated/dataModel";
import type {
  GraphLink,
  GraphNode,
  WorkspaceItem,
  WorkspaceSelection,
} from "./workspaceModel";
import { selectionKey } from "./workspaceModel";

export type WorkspaceGroupFilter = {
  groupIds: ReadonlySet<Id<"groups">>;
  unassigned: boolean;
};

export type WorkspaceGroupAvailability = {
  groupIds: ReadonlySet<Id<"groups">>;
  unassigned: boolean;
};

type GroupedMomentDocument = Doc<"moments"> & {
  readonly groupId?: Id<"groups"> | undefined;
};

type GroupedDurationDocument = Doc<"durations"> & {
  readonly groupId?: Id<"groups"> | undefined;
};

export type WorkspaceGroupProjection = {
  items: WorkspaceItem[];
  nodes: GraphNode[];
  links: GraphLink[];
};

type Participant = {
  kind: "moment" | "duration";
  entityId: string;
};

export type WorkspaceGroupFilterInput = {
  projection: WorkspaceGroupProjection;
  filter: WorkspaceGroupFilter;
  moments: readonly GroupedMomentDocument[];
  durations: readonly GroupedDurationDocument[];
  momentConstraints?: readonly Doc<"momentConstraints">[] | undefined;
  durationConstraints?: readonly Doc<"durationConstraints">[] | undefined;
  model?: CanonicalTemporalModel | undefined;
};

export function deriveWorkspaceGroupAvailability(input: {
  moments: readonly GroupedMomentDocument[];
  durations: readonly GroupedDurationDocument[];
}): WorkspaceGroupAvailability {
  const groupIds = new Set<Id<"groups">>();
  let unassigned = false;

  for (const document of [...input.moments, ...input.durations]) {
    if (document.groupId === undefined) {
      unassigned = true;
    } else {
      groupIds.add(document.groupId);
    }
  }

  return { groupIds, unassigned };
}

export function filterWorkspaceByGroups(
  input: WorkspaceGroupFilterInput,
): WorkspaceGroupProjection {
  const { projection, filter } = input;
  if (filter.groupIds.size === 0 && !filter.unassigned) return projection;

  const momentVisibility = entityVisibility(input.moments, filter);
  const durationVisibility = entityVisibility(input.durations, filter);
  const momentsById = new Map(input.moments.map((moment) => [moment._id, moment]));
  const durationsById = new Map(input.durations.map((duration) => [duration._id, duration]));
  const visibleEntity = (participant: Participant): boolean => {
    if (participant.kind === "moment") {
      return momentVisibility.get(participant.entityId) ?? false;
    }
    return durationVisibility.get(participant.entityId) ?? false;
  };
  const participants = relationshipParticipants(input);
  const itemVisibility = new Map<string, boolean>();

  for (const item of projection.items) {
    itemVisibility.set(item.key, selectionVisible(
      item.selection,
      filter,
      momentsById,
      durationsById,
      visibleEntity,
      participants,
    ));
  }

  const visibleNodes = projection.nodes.filter((node) =>
    node.selection === undefined
      ? false
      : itemVisibility.get(selectionKey(node.selection)) ?? false,
  );
  const visibleNodeIds = new Set(visibleNodes.map((node) => node.id));

  return {
    items: projection.items.filter((item) => itemVisibility.get(item.key) === true),
    nodes: visibleNodes,
    links: projection.links.filter((link) =>
      visibleNodeIds.has(link.source) && visibleNodeIds.has(link.target),
    ),
  };
}

function entityVisibility(
  documents: readonly (GroupedMomentDocument | GroupedDurationDocument)[],
  filter: WorkspaceGroupFilter,
): ReadonlyMap<string, boolean> {
  const visibility = new Map<string, boolean>();
  const ambiguous = new Set<string>();
  for (const document of documents) {
    if (visibility.has(document.entityId)) ambiguous.add(document.entityId);
    visibility.set(document.entityId, matchesGroup(document, filter));
  }
  for (const entityId of ambiguous) visibility.set(entityId, false);
  return visibility;
}

function matchesGroup(
  document: GroupedMomentDocument | GroupedDurationDocument,
  filter: WorkspaceGroupFilter,
): boolean {
  return document.groupId === undefined
    ? filter.unassigned
    : filter.groupIds.has(document.groupId);
}

function selectionVisible(
  selection: WorkspaceSelection,
  filter: WorkspaceGroupFilter,
  moments: ReadonlyMap<Id<"moments">, GroupedMomentDocument>,
  durations: ReadonlyMap<Id<"durations">, GroupedDurationDocument>,
  visibleEntity: (participant: Participant) => boolean,
  participants: ReadonlyMap<string, readonly Participant[]>,
): boolean {
  if (selection.kind === "moment") {
    const document = moments.get(selection.id);
    return document !== undefined && matchesGroup(document, filter);
  }
  if (selection.kind === "duration") {
    const document = durations.get(selection.id);
    return document !== undefined && matchesGroup(document, filter);
  }

  const relationshipParticipants = participants.get(selectionKey(selection));
  return relationshipParticipants !== undefined &&
    relationshipParticipants.every(visibleEntity);
}

function relationshipParticipants(
  input: WorkspaceGroupFilterInput,
): ReadonlyMap<string, readonly Participant[]> {
  const participants = new Map<string, Participant[]>();
  const put = (selection: WorkspaceSelection, values: readonly Participant[]) => {
    participants.set(selectionKey(selection), [...values]);
  };

  if (input.model !== undefined) {
    for (const order of input.model.momentConstraints) {
      put({ kind: "order", id: order.source._id }, [
        { kind: "moment", entityId: String(order.authored.subject.id) },
        { kind: "moment", entityId: String(order.authored.reference.id) },
      ]);
    }
    for (const constraint of input.model.durationConstraints) {
      put({ kind: "duration-relationship", id: constraint.source._id }, [
        { kind: "moment", entityId: String(constraint.authored.start.id) },
        { kind: "duration", entityId: String(constraint.authored.duration.id) },
        { kind: "moment", entityId: String(constraint.authored.end.id) },
      ]);
    }
    for (const bound of input.model.referenceRelationships) {
      if (bound.subject.status !== "resolved") continue;
      put({
        kind: "bound",
        momentId: bound.subject.entity.source._id,
        assertionId: bound.authoredAssertionId,
        side: bound.source.side,
      }, [
        { kind: "moment", entityId: String(bound.source.moment.id) },
        { kind: "moment", entityId: String(bound.source.endpoint.reference.id) },
      ]);
    }
  } else {
    for (const order of input.momentConstraints ?? []) {
      put({ kind: "order", id: order._id }, [
        { kind: "moment", entityId: order.subjectEntityId },
        { kind: "moment", entityId: order.referenceEntityId },
      ]);
    }
    for (const constraint of input.durationConstraints ?? []) {
      put({ kind: "duration-relationship", id: constraint._id }, [
        { kind: "moment", entityId: constraint.startEntityId },
        { kind: "duration", entityId: constraint.durationEntityId },
        { kind: "moment", entityId: constraint.endEntityId },
      ]);
    }
    addAuthoredBounds(input.moments, put);
  }

  addProjectedParticipants(input.projection, input.moments, input.durations, participants);
  return participants;
}

function addAuthoredBounds(
  moments: readonly GroupedMomentDocument[],
  put: (selection: WorkspaceSelection, participants: readonly Participant[]) => void,
): void {
  for (const moment of moments) {
    for (const specification of moment.specifications ?? []) {
      if (specification.kind !== "bounded") continue;
      for (const [side, endpoint] of [
        ["minimum", specification.range.minimum],
        ["maximum", specification.range.maximum],
      ] as const) {
        if (endpoint?.kind !== "reference") continue;
        put({
          kind: "bound",
          momentId: moment._id,
          assertionId: specification.id,
          side,
        }, [
          { kind: "moment", entityId: moment.entityId },
          { kind: "moment", entityId: endpoint.reference.id },
        ]);
      }
    }
  }
}

function addProjectedParticipants(
  projection: WorkspaceGroupProjection,
  moments: readonly GroupedMomentDocument[],
  durations: readonly GroupedDurationDocument[],
  participants: Map<string, Participant[]>,
): void {
  const nodeById = new Map(projection.nodes.map((node) => [node.id, node]));
  const entityByDocumentId = new Map<string, Participant>([
    ...moments.map((moment) => [String(moment._id), {
      kind: "moment" as const,
      entityId: moment.entityId,
    }] as const),
    ...durations.map((duration) => [String(duration._id), {
      kind: "duration" as const,
      entityId: duration.entityId,
    }] as const),
  ]);
  const authoredRelationshipKeys = new Set(participants.keys());

  for (const link of projection.links) {
    if (authoredRelationshipKeys.has(link.source)) continue;
    const target = nodeById.get(link.target)?.selection;
    if (target?.kind !== "moment" && target?.kind !== "duration") continue;
    const participant = entityByDocumentId.get(String(target.id));
    if (participant === undefined) continue;
    const existing = participants.get(link.source) ?? [];
    participants.set(link.source, [...existing, participant]);
  }

  for (const link of projection.links) {
    if (authoredRelationshipKeys.has(link.source)) continue;
    const target = nodeById.get(link.target);
    if (target?.selection === undefined) {
      participants.set(link.source, [{
        kind: "moment",
        entityId: `missing:${link.target}`,
      }]);
    }
  }
}
