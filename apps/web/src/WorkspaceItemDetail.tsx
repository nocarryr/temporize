import type { PaginationStatus } from "convex/react";
import type { ReactNode } from "react";
import { PencilIcon } from "lucide-react";
import { authoredMomentSpecifications } from "@temporize/persistence";
import type {
  CanonicalDuration,
  CanonicalMoment,
  CanonicalTarget,
  CanonicalTemporalModel,
} from "@temporize/engine";
import type { Doc } from "../../../convex/_generated/dataModel";
import {
  describeMomentOffset,
  entityDisplayName,
  momentResolutionLabel,
  type MomentResolution,
} from "./momentDisplay";
import { Button } from "./components/ui/button";
import { DurationRelationshipDiagnostics } from "./DurationWorkspaceEditor";
import {
  describeDuration,
  selectionKey,
  type WorkspaceItem,
  type WorkspaceSelection,
} from "./workspaceModel";

export interface WorkspaceItemDetailProps {
  model?: CanonicalTemporalModel | undefined;
  recoveryReferencesAvailable?: boolean;
  selection: WorkspaceSelection | null;
  moments: readonly Doc<"moments">[];
  orders: readonly Doc<"momentConstraints">[];
  durations: readonly Doc<"durations">[];
  durationConstraints: readonly Doc<"durationConstraints">[];
  momentStatus: PaginationStatus;
  orderStatus: PaginationStatus;
  durationStatus: PaginationStatus;
  durationConstraintStatus: PaginationStatus;
  items?: readonly WorkspaceItem[];
  momentResolutions?: ReadonlyMap<string, MomentResolution> | undefined;
  onSelect: (selection: WorkspaceSelection) => void;
  onEdit?: (() => void) | undefined;
  editDisabled?: boolean | undefined;
}

type Specification = ReturnType<typeof authoredMomentSpecifications>[number];
type BoundedSpecification = Extract<Specification, { kind: "bounded" }>;
type BoundEndpoint = NonNullable<BoundedSpecification["range"]["minimum"]>;
type BoundSide = "minimum" | "maximum";

const relationLabels = {
  before: "is before",
  after: "is after",
  at: "is at",
  atOrBefore: "is at or before",
  atOrAfter: "is at or after",
} as const;

function provenanceLabel(provenance: { source?: string | undefined }): string {
  return provenance.source === undefined
    ? "Authored"
    : `Authored; source: ${provenance.source}`;
}

function componentLabel(
  components: readonly { value: number; unit: string }[],
): string {
  return components.map(({ value, unit }) =>
    `${value} ${Math.abs(value) === 1 ? unit.slice(0, -1) : unit}`,
  ).join(", then ");
}

function durationValue(duration: Doc<"durations">): string {
  const authoredKinds = Number(duration.components !== undefined) +
    Number(duration.bounds !== undefined) +
    Number(duration.unresolved === true);
  if (authoredKinds !== 1) {
    const values = [
      ...(duration.components === undefined
        ? []
        : [`expression: ${componentLabel(duration.components)}`]),
      ...(duration.bounds === undefined ? [] : [`bounds: ${describeDuration(duration)}`]),
      ...(duration.unresolved === true ? ["unresolved"] : []),
    ];
    return values.length === 0
      ? "Invalid authored specification: no value is present."
      : `Invalid authored specification: ${values.join("; ")}.`;
  }
  return describeDuration(duration);
}

function unavailableSelection(label: string, status: PaginationStatus) {
  return (
    <section className="workspace-item-detail" aria-label={`${label} details`}>
      <p role="status">
        This {label.toLocaleLowerCase()} {status === "Exhausted"
          ? "is missing"
          : "has not loaded yet"}.
      </p>
    </section>
  );
}

function relationshipModelUnavailable(label: string) {
  return (
    <section className="workspace-item-detail" aria-label={`${label} details`}>
      <ModelUnavailable />
    </section>
  );
}

function ModelUnavailable() {
  return (
    <p role="status">
      Relationship details are unavailable while the complete temporal model is loading or
      unavailable.
    </p>
  );
}

function momentName(model: CanonicalTemporalModel, target: CanonicalTarget<"moment", CanonicalMoment>) {
  if (target.status === "missing") return "Missing Moment";
  return entityDisplayName(
    target.entity.source,
    model.moments.map((moment) => moment.source),
  );
}

function durationName(
  model: CanonicalTemporalModel,
  target: CanonicalTarget<"duration", CanonicalDuration>,
) {
  if (target.status === "missing") return "Missing Duration";
  return entityDisplayName(
    target.entity.source,
    model.durations.map((duration) => duration.source),
  );
}

function DetailHeader({ title, onEdit, editDisabled }: {
  title: string;
  onEdit?: (() => void) | undefined;
  editDisabled?: boolean | undefined;
}) {
  return (
    <header className="workspace-item-detail-header">
      <h3>{title}</h3>
      {onEdit && (
        <Button type="button" onClick={onEdit} disabled={editDisabled}>
          <PencilIcon aria-hidden="true" data-icon="inline-start" />
          Edit
        </Button>
      )}
    </header>
  );
}

function DetailField({ label, children }: { label: string; children: ReactNode }) {
  return <div className="workspace-detail-field"><dt>{label}</dt><dd>{children}</dd></div>;
}

function ReferenceButton({
  selection,
  children,
  onSelect,
}: {
  selection: WorkspaceSelection;
  children: ReactNode;
  onSelect: (selection: WorkspaceSelection) => void;
}) {
  return (
    <Button type="button" variant="link" size="sm" className="workspace-detail-link"
      onClick={() => onSelect(selection)}>
      {children}
    </Button>
  );
}

function MomentReference({
  target,
  role,
  model,
  momentResolutions,
  onSelect,
}: {
  target: CanonicalTarget<"moment", CanonicalMoment>;
  role: string;
  model: CanonicalTemporalModel;
  momentResolutions?: ReadonlyMap<string, MomentResolution> | undefined;
  onSelect: (selection: WorkspaceSelection) => void;
}) {
  if (target.status === "missing") return <DetailField label={role}>Missing Moment</DetailField>;
  const moment = target.entity;
  return (
    <DetailField label={role}>
      <ReferenceButton selection={{ kind: "moment", id: moment.source._id }} onSelect={onSelect}>
        {momentName(model, target)}
      </ReferenceButton>
      <small className="field-hint">
        {momentResolutionLabel(
          moment.source as Doc<"moments">,
          momentResolutions?.get(moment.id),
        )}
      </small>
    </DetailField>
  );
}

function DurationReference({
  target,
  role,
  model,
  onSelect,
}: {
  target: CanonicalTarget<"duration", CanonicalDuration>;
  role: string;
  model: CanonicalTemporalModel;
  onSelect: (selection: WorkspaceSelection) => void;
}) {
  if (target.status === "missing") return <DetailField label={role}>Missing Duration</DetailField>;
  return (
    <DetailField label={role}>
      <ReferenceButton
        selection={{ kind: "duration", id: target.entity.source._id }}
        onSelect={onSelect}
      >
        {durationName(model, target)}
      </ReferenceButton>
      <small className="field-hint">
        {durationValue(target.entity.source as Doc<"durations">)}
      </small>
    </DetailField>
  );
}

function EndpointValue({
  endpoint,
  ownerId,
  assertionId,
  side,
  model,
  onSelect,
}: {
  endpoint: BoundEndpoint;
  ownerId: string;
  assertionId: string;
  side: BoundSide;
  model?: CanonicalTemporalModel | undefined;
  onSelect: (selection: WorkspaceSelection) => void;
}) {
  if (endpoint.kind === "value") return <>{endpoint.value}</>;
  if (model === undefined) return <>Relationship details unavailable</>;
  const relationship = model.referenceRelationships.find((item) =>
    item.source.moment.id === ownerId &&
    item.authoredAssertionId === assertionId &&
    item.source.side === side
  );
  if (relationship === undefined) return <>Relationship details unavailable</>;
  if (relationship.reference.status === "missing") return <>Missing Moment</>;
  return (
    <ReferenceButton
      selection={{ kind: "moment", id: relationship.reference.entity.source._id }}
      onSelect={onSelect}
    >
      {momentName(model, relationship.reference)}
    </ReferenceButton>
  );
}

function MomentSpecification({
  moment,
  specification,
  index,
  count,
  model,
  onSelect,
}: {
  moment: Doc<"moments">;
  specification: Specification;
  index: number;
  count: number;
  model?: CanonicalTemporalModel | undefined;
  onSelect: (selection: WorkspaceSelection) => void;
}) {
  return (
    <li>
      <strong>
        {count === 1 ? "Authored specification" : `Authored specification ${index + 1}`}
      </strong>
      {specification.kind === "exact" ? (
        <p>Exact date: {specification.value}.</p>
      ) : specification.kind === "unresolved" ? (
        <p>Unresolved; no authored date or bound.</p>
      ) : (
        <ul>
          {(["minimum", "maximum"] as const).map((side) => {
            const endpoint = specification.range[side];
            if (endpoint === undefined) return null;
            const inclusive = endpoint.inclusive ? "inclusive" : "exclusive";
            return (
              <li key={side}>
                {side === "minimum" ? "Minimum" : "Maximum"}:{" "}
                <EndpointValue
                  endpoint={endpoint}
                  ownerId={moment.entityId}
                  assertionId={specification.id}
                  side={side}
                  model={model}
                  onSelect={onSelect}
                />{" "}
                ({inclusive}).
                {endpoint.kind === "reference" &&
                model?.referenceRelationships.some((relationship) =>
                  relationship.source.moment.id === moment.entityId &&
                  relationship.authoredAssertionId === specification.id &&
                  relationship.source.side === side
                ) ? (
                  <>
                    {" "}
                    <ReferenceButton
                      selection={{
                        kind: "bound",
                        momentId: moment._id,
                        assertionId: specification.id,
                        side,
                      }}
                      onSelect={onSelect}
                    >
                      View {side} reference bound
                    </ReferenceButton>
                  </>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <p className="muted">Provenance: {provenanceLabel(specification.provenance)}.</p>
    </li>
  );
}

function MomentReverseReferences({
  moment,
  model,
  items,
  onSelect,
}: Pick<WorkspaceItemDetailProps, "items" | "onSelect"> & {
  moment: Doc<"moments">;
  model?: CanonicalTemporalModel | undefined;
}) {
  if (model === undefined) {
    return <section><h4>Relationships referencing this Moment</h4><ModelUnavailable /></section>;
  }
  const canonicalMoment = model.moments.find((item) => item.id === moment.entityId);
  if (canonicalMoment === undefined) {
    return <section><h4>Relationships referencing this Moment</h4><ModelUnavailable /></section>;
  }
  const references: {
    key: string;
    label: string;
    selection: WorkspaceSelection;
    roles: string[];
  }[] = [];

  for (const order of model.momentConstraints) {
    const roles = [
      ...(order.subject.key.id === canonicalMoment.id ? ["subject"] : []),
      ...(order.reference.key.id === canonicalMoment.id ? ["reference"] : []),
    ];
    if (roles.length === 0) continue;
    references.push({
      key: String(order.source._id),
      selection: { kind: "order", id: order.source._id },
      roles,
      label: `${momentName(model, order.subject)} ${relationLabels[order.source.relation]} ` +
        `${momentName(model, order.reference)} (${roles.join(" and ")})`,
    });
  }

  for (const relationship of model.durationConstraints) {
    const roles = [
      ...(relationship.start.key.id === canonicalMoment.id ? ["start"] : []),
      ...(relationship.end.key.id === canonicalMoment.id ? ["end"] : []),
    ];
    if (roles.length === 0) continue;
    references.push({
      key: String(relationship.source._id),
      selection: { kind: "duration-relationship", id: relationship.source._id },
      roles,
      label: `${momentName(model, relationship.start)} + ` +
        `${durationName(model, relationship.duration)} = ` +
        `${momentName(model, relationship.end)} (${roles.join(" and ")})`,
    });
  }

  for (const relationship of model.referenceRelationships) {
    const roles = [
      ...(relationship.subject.key.id === canonicalMoment.id ? ["bound owner"] : []),
      ...(relationship.reference.key.id === canonicalMoment.id
        ? [`${relationship.source.side} reference`]
        : []),
    ];
    if (roles.length === 0 || relationship.subject.status === "missing") continue;
    references.push({
      key: `${relationship.subject.entity.source._id}-${relationship.authoredAssertionId}-${relationship.source.side}`,
      selection: {
        kind: "bound",
        momentId: relationship.subject.entity.source._id,
        assertionId: relationship.authoredAssertionId,
        side: relationship.source.side,
      },
      roles,
      label: `${relationship.source.side === "minimum" ? "Minimum" : "Maximum"} ` +
        `reference bound on ${momentName(model, relationship.subject)} ` +
        `(${roles.join(" and ")})`,
    });
  }

  return (
    <section>
      <h4>Relationships referencing this Moment</h4>
      {references.length === 0 ? <p>No relationship references this Moment.</p> : (
        <ul>
          {references.map((reference) => {
            const name = items?.find((item) => item.key === selectionKey(reference.selection))?.name;
            return <li key={reference.key}>
              <ReferenceButton selection={reference.selection} onSelect={onSelect}>
                {name ? `${name} (${reference.roles.join(" and ")})` : reference.label}
              </ReferenceButton>
            </li>;
          })}
        </ul>
      )}
    </section>
  );
}

function DurationReverseReferences({
  duration,
  model,
  items,
  onSelect,
  durationConstraints,
  recoveryReferencesAvailable,
}: Pick<WorkspaceItemDetailProps, "items" | "onSelect" | "durationConstraints" | "recoveryReferencesAvailable"> & {
  duration: Doc<"durations">;
  model?: CanonicalTemporalModel | undefined;
}) {
  if (model === undefined) {
    if (recoveryReferencesAvailable) {
      const references = durationConstraints.filter((relationship) =>
        relationship.ownerId === duration.ownerId &&
        relationship.projectId === duration.projectId &&
        relationship.timelineId === duration.timelineId &&
        relationship.durationEntityId === duration.entityId,
      );
      return (
        <section>
          <h4>Authored Duration references for recovery</h4>
          <p>Temporal analysis is unavailable; these are saved references, not interpreted relationships.</p>
          {references.length === 0 ? <p>No saved Duration references found.</p> : (
            <ul>
              {references.map((relationship) => (
                <li key={relationship._id}>
                  <ReferenceButton
                    selection={{ kind: "duration-relationship", id: relationship._id }}
                    onSelect={onSelect}
                  >
                    {items?.find((item) => item.key === selectionKey({
                      kind: "duration-relationship", id: relationship._id,
                    }))?.name ?? `Duration relationship (${relationship.constraintId})`}
                  </ReferenceButton>
                </li>
              ))}
            </ul>
          )}
        </section>
      );
    }
    return <section><h4>Duration relationships using this Duration</h4><ModelUnavailable /></section>;
  }
  const canonicalDuration = model.durations.find((item) => item.id === duration.entityId);
  if (canonicalDuration === undefined) {
    return <section><h4>Duration relationships using this Duration</h4><ModelUnavailable /></section>;
  }
  const references = model.durationConstraints.filter(
    (item) => item.duration.key.id === canonicalDuration.id,
  );
  return (
    <section>
      <h4>Duration relationships using this Duration</h4>
      {references.length === 0 ? <p>No relationship references this Duration.</p> : (
        <ul>
          {references.map((relationship) => <li key={relationship.source._id}>
            <ReferenceButton
              selection={{ kind: "duration-relationship", id: relationship.source._id }}
              onSelect={onSelect}
            >
              {items?.find((item) => item.key === selectionKey({
                kind: "duration-relationship", id: relationship.source._id,
              }))?.name ?? `${momentName(model, relationship.start)} + ` +
                `${durationName(model, relationship.duration)} = ` +
                `${momentName(model, relationship.end)}`}
            </ReferenceButton>
          </li>)}
        </ul>
      )}
    </section>
  );
}

function readMomentSpecifications(moment: Doc<"moments">):
  | { specifications: Specification[]; error: null }
  | { specifications: null; error: Error } {
  try {
    return { specifications: authoredMomentSpecifications(moment), error: null };
  } catch (cause) {
    return {
      specifications: null,
      error: cause instanceof Error ? cause : new Error(String(cause)),
    };
  }
}

function MomentDetail(props: WorkspaceItemDetailProps & { moment: Doc<"moments"> }) {
  const { moment, moments, model, momentResolutions, ...rest } = props;
  const authored = readMomentSpecifications(moment);
  const specifications = authored.specifications ?? [];
  const canonicalMoment = model?.moments.find((item) => item.id === moment.entityId);
  return (
    <section className="workspace-item-detail" aria-label={`Moment ${moment.name} details`}>
      <DetailHeader title={entityDisplayName(moment, moments)} onEdit={props.onEdit} editDisabled={props.editDisabled} />
      <dl className="workspace-detail-list">
        <DetailField label="Type">Moment</DetailField>
        <DetailField label="Resolution">
          {model === undefined || canonicalMoment === undefined
            ? "Calculated resolution is unavailable."
            : momentResolutionLabel(moment, momentResolutions?.get(moment.entityId))}
        </DetailField>
      </dl>
      <h4>Authored values</h4>
      {authored.error !== null ? (
        <p role="alert">
          Could not display authored Moment specifications: {authored.error.message}
        </p>
      ) : specifications.length === 0 ? (
        <p>No recoverable authored specification is present.</p>
      ) : (
        <ul className="workspace-detail-list">
          {specifications.map((specification, index) => (
            <MomentSpecification
              key={`${specification.kind}-${specification.id}`}
              moment={moment}
              specification={specification}
              index={index}
              count={specifications.length}
              model={model}
              onSelect={rest.onSelect}
            />
          ))}
        </ul>
      )}
      <MomentReverseReferences moment={moment} model={model} {...rest} />
    </section>
  );
}

function DurationDetail(props: WorkspaceItemDetailProps & { duration: Doc<"durations"> }) {
  const { duration, durations } = props;
  return (
    <section className="workspace-item-detail" aria-label={`Duration ${duration.name} details`}>
      <DetailHeader title={entityDisplayName(duration, durations)} onEdit={props.onEdit} editDisabled={props.editDisabled} />
      <dl className="workspace-detail-list">
        <DetailField label="Type">Duration</DetailField>
        <DetailField label="Authored value">{durationValue(duration)}.</DetailField>
        <DetailField label="Provenance">{provenanceLabel(duration.provenance)}.</DetailField>
      </dl>
      <DurationReverseReferences {...props} duration={duration} />
    </section>
  );
}

function OrderDetail(props: WorkspaceItemDetailProps & {
  order: Doc<"momentConstraints">;
}) {
  const { order } = props;
  const canonicalOrder = props.model?.momentConstraints.find(
    (item) => item.source._id === order._id,
  );
  return (
    <section className="workspace-item-detail" aria-label="Moment relationship details">
      <DetailHeader title="Order relationship" onEdit={props.onEdit} editDisabled={props.editDisabled} />
      <dl className="workspace-detail-list">
        {props.model === undefined || canonicalOrder === undefined ? (
          <DetailField label="Participants"><ModelUnavailable /></DetailField>
        ) : (
          <MomentReference
            target={canonicalOrder.subject}
            role="Subject"
            model={props.model}
            momentResolutions={props.momentResolutions}
            onSelect={props.onSelect}
          />
        )}
        <DetailField label="Authored relation">{relationLabels[order.relation]}.</DetailField>
        {props.model !== undefined && canonicalOrder !== undefined ? (
          <MomentReference
            target={canonicalOrder.reference}
            role="Reference"
            model={props.model}
            momentResolutions={props.momentResolutions}
            onSelect={props.onSelect}
          />
        ) : (
          <DetailField label="Reference">Relationship details unavailable</DetailField>
        )}
        <DetailField label="Provenance">{provenanceLabel(order.provenance)}.</DetailField>
      </dl>
    </section>
  );
}

function DurationRelationshipDetail(props: WorkspaceItemDetailProps & {
  relationship: Doc<"durationConstraints">;
}) {
  const { relationship } = props;
  const canonicalRelationship = props.model?.durationConstraints.find(
    (item) => item.source._id === relationship._id,
  );
  return (
    <section className="workspace-item-detail" aria-label="Duration relationship details">
      <DetailHeader title="Duration relationship" onEdit={props.onEdit} editDisabled={props.editDisabled} />
      <dl className="workspace-detail-list">
        {props.model === undefined || canonicalRelationship === undefined ? (
          <DetailField label="Participants"><ModelUnavailable /></DetailField>
        ) : (
          <>
            <MomentReference
              target={canonicalRelationship.start}
              role="Start Moment"
              model={props.model}
              momentResolutions={props.momentResolutions}
              onSelect={props.onSelect}
            />
            <DurationReference
              target={canonicalRelationship.duration}
              role="Duration"
              model={props.model}
              onSelect={props.onSelect}
            />
            <MomentReference
              target={canonicalRelationship.end}
              role="End Moment"
              model={props.model}
              momentResolutions={props.momentResolutions}
              onSelect={props.onSelect}
            />
          </>
        )}
      </dl>
      <dl className="workspace-detail-list">
        <DetailField label="Provenance">{provenanceLabel(relationship.provenance)}.</DetailField>
      </dl>
      {props.model === undefined || canonicalRelationship === undefined ? <ModelUnavailable /> : (
        <DurationRelationshipDiagnostics
          relationship={relationship}
          model={props.model}
        />
      )}
    </section>
  );
}

function BoundDetail(props: WorkspaceItemDetailProps & {
  moment: Doc<"moments">;
  specification: Extract<Specification, { kind: "bounded" }>;
  side: BoundSide;
}) {
  const { moment, specification, side } = props;
  if (props.model === undefined) {
    return relationshipModelUnavailable("reference bound");
  }
  const endpoint = specification.range[side];
  if (endpoint === undefined || endpoint.kind !== "reference") {
    return unavailableSelection(
      `${side === "minimum" ? "minimum" : "maximum"} reference bound`,
      "Exhausted",
    );
  }
  const canonicalRelationship = props.model?.referenceRelationships.find(
    (item) =>
      item.source.moment.id === moment.entityId &&
      item.authoredAssertionId === specification.id &&
      item.source.side === side,
  );
  return (
    <section className="workspace-item-detail" aria-label="Reference bound details">
      <DetailHeader title={`${side === "minimum" ? "Minimum" : "Maximum"} reference bound`}
        onEdit={props.onEdit} editDisabled={props.editDisabled} />
      <dl className="workspace-detail-list">
        {props.model === undefined || canonicalRelationship === undefined ? (
          <DetailField label="Participants"><ModelUnavailable /></DetailField>
        ) : (
          <>
            <MomentReference
              target={canonicalRelationship.subject}
              role="Bound owner"
              model={props.model}
              momentResolutions={props.momentResolutions}
              onSelect={props.onSelect}
            />
            <MomentReference
              target={canonicalRelationship.reference}
              role="Referenced Moment"
              model={props.model}
              momentResolutions={props.momentResolutions}
              onSelect={props.onSelect}
            />
          </>
        )}
        <DetailField label="Authored value">
          The owner is{" "}
          {side === "minimum"
            ? endpoint.inclusive ? "on or after" : "after"
            : endpoint.inclusive ? "on or before" : "before"}{" "}
          the referenced Moment ({endpoint.inclusive ? "inclusive" : "exclusive"})
          {endpoint.offset === undefined ? "." : ` by ${describeMomentOffset(endpoint.offset)}.`}
        </DetailField>
        <DetailField label="Provenance">{provenanceLabel(specification.provenance)}.</DetailField>
      </dl>
    </section>
  );
}

export function WorkspaceItemDetail(props: WorkspaceItemDetailProps) {
  const { selection } = props;
  if (selection === null) {
    return <p className="empty-state">Select an item to view its details.</p>;
  }

  if (selection.kind === "order") {
    const order = props.model === undefined
      ? props.orders.find((item) => item._id === selection.id)
      : props.model.momentConstraints.find((item) => item.source._id === selection.id)?.source as
        | Doc<"momentConstraints">
        | undefined;
    return order === undefined
      ? props.model === undefined
        ? relationshipModelUnavailable("order relationship")
        : unavailableSelection("order relationship", "Exhausted")
      : <OrderDetail {...props} order={order} />;
  }
  if (selection.kind === "duration-relationship") {
    const relationship = props.model === undefined
      ? props.durationConstraints.find((item) => item._id === selection.id)
      : props.model.durationConstraints.find(
        (item) => item.source._id === selection.id,
      )?.source as Doc<"durationConstraints"> | undefined;
    return relationship === undefined
      ? props.model === undefined
        ? relationshipModelUnavailable("duration relationship")
        : unavailableSelection("duration relationship", "Exhausted")
      : <DurationRelationshipDetail {...props} relationship={relationship} />;
  }
  if (selection.kind === "duration") {
    const duration = props.durations.find((item) => item._id === selection.id);
    return duration === undefined
      ? unavailableSelection("duration", props.durationStatus)
      : <DurationDetail {...props} duration={duration} />;
  }

  const selectedMomentId = selection.kind === "bound" ? selection.momentId : selection.id;
  const moment = selection.kind === "bound" && props.model !== undefined
    ? props.model.moments.find((item) => item.source._id === selectedMomentId)?.source as
      | Doc<"moments">
      | undefined
    : props.moments.find((item) => item._id === selectedMomentId);
  if (moment === undefined) {
    return selection.kind === "bound" && props.model === undefined
      ? relationshipModelUnavailable("reference bound")
      : unavailableSelection("Moment", props.momentStatus);
  }
  if (selection.kind === "moment") return <MomentDetail {...props} moment={moment} />;

  const authored = readMomentSpecifications(moment);
  if (authored.error !== null) {
    return (
      <section className="workspace-item-detail" aria-label="Reference bound details">
        <p role="alert">
          Could not display this reference bound: {authored.error.message}
        </p>
      </section>
    );
  }
  const specification = authored.specifications.find(
    (item): item is BoundedSpecification =>
      item.id === selection.assertionId && item.kind === "bounded",
  );
  return specification === undefined
    ? props.model === undefined
      ? relationshipModelUnavailable("reference bound")
      : unavailableSelection("reference bound", "Exhausted")
    : <BoundDetail
      {...props}
      moment={moment}
      specification={specification}
      side={selection.side}
    />;
}

export default WorkspaceItemDetail;
