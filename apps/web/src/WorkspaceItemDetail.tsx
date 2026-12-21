import type { PaginationStatus } from "convex/react";
import type { ReactNode } from "react";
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
}

type Specification = NonNullable<Doc<"moments">["specifications"]>[number];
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

function missingReferenceLabel(
  kind: "Moment" | "Duration",
  status: PaginationStatus,
): string {
  return status === "Exhausted" ? `Missing ${kind}` : `${kind} not loaded`;
}

function PaginationNote({
  sources,
}: {
  sources: readonly { label: string; status: PaginationStatus }[];
}) {
  const incomplete = sources.filter(({ status }) => status !== "Exhausted");
  if (incomplete.length === 0) return null;
  return (
    <p role="status">
      This reverse-reference list is incomplete. More {incomplete
        .map(({ label }) => label)
        .join(", ")} pages may contain relationships that are not shown.
    </p>
  );
}

function DetailHeader({ title, onEdit }: { title: string; onEdit?: (() => void) | undefined }) {
  return (
    <header className="workspace-item-detail-header">
      <h3>{title}</h3>
      {onEdit && <Button type="button" onClick={onEdit}>Edit</Button>}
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
  entityId,
  role,
  moments,
  momentStatus,
  momentResolutions,
  onSelect,
}: {
  entityId: string;
  role: string;
  moments: readonly Doc<"moments">[];
  momentStatus: PaginationStatus;
  momentResolutions?: ReadonlyMap<string, MomentResolution> | undefined;
  onSelect: (selection: WorkspaceSelection) => void;
}) {
  const moment = moments.find((item) => item.entityId === entityId);
  if (moment === undefined) {
    return <DetailField label={role}>
      {momentStatus === "Exhausted" ? "Missing Moment" : "Moment not loaded"}
    </DetailField>;
  }
  return (
    <DetailField label={role}>
      <ReferenceButton selection={{ kind: "moment", id: moment._id }} onSelect={onSelect}>
        {entityDisplayName(moment, moments)}
      </ReferenceButton>
      <small className="field-hint">
        {momentResolutionLabel(moment, momentResolutions?.get(moment.entityId))}
      </small>
    </DetailField>
  );
}

function DurationReference({
  entityId,
  role,
  durations,
  durationStatus,
  onSelect,
}: {
  entityId: string;
  role: string;
  durations: readonly Doc<"durations">[];
  durationStatus: PaginationStatus;
  onSelect: (selection: WorkspaceSelection) => void;
}) {
  const duration = durations.find((item) => item.entityId === entityId);
  if (duration === undefined) {
    return <DetailField label={role}>
      {durationStatus === "Exhausted" ? "Missing Duration" : "Duration not loaded"}
    </DetailField>;
  }
  return (
    <DetailField label={role}>
      <ReferenceButton selection={{ kind: "duration", id: duration._id }} onSelect={onSelect}>
        {entityDisplayName(duration, durations)}
      </ReferenceButton>
      <small className="field-hint">{durationValue(duration)}</small>
    </DetailField>
  );
}

function EndpointValue({
  endpoint,
  moments,
  momentStatus,
  onSelect,
}: {
  endpoint: BoundEndpoint;
  moments: readonly Doc<"moments">[];
  momentStatus: PaginationStatus;
  onSelect: (selection: WorkspaceSelection) => void;
}) {
  if (endpoint.kind === "value") return <>{endpoint.value}</>;
  const moment = moments.find((item) => item.entityId === endpoint.reference.id);
  if (moment === undefined) {
    return momentStatus === "Exhausted" ? <>Missing Moment</> : <>Moment not loaded</>;
  }
  return (
    <ReferenceButton selection={{ kind: "moment", id: moment._id }} onSelect={onSelect}>
      {entityDisplayName(moment, moments)}
    </ReferenceButton>
  );
}

function MomentSpecification({
  moment,
  specification,
  index,
  count,
  moments,
  momentStatus,
  onSelect,
}: {
  moment: Doc<"moments">;
  specification: Specification;
  index: number;
  count: number;
  moments: readonly Doc<"moments">[];
  momentStatus: PaginationStatus;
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
                  moments={moments}
                  momentStatus={momentStatus}
                  onSelect={onSelect}
                />{" "}
                ({inclusive}).
                {endpoint.kind === "reference" ? (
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
  orders,
  durationConstraints,
  moments,
  durations,
  momentStatus,
  durationStatus,
  orderStatus,
  durationConstraintStatus,
  items,
  onSelect,
}: Pick<
  WorkspaceItemDetailProps,
  | "orders"
  | "durationConstraints"
  | "moments"
  | "durations"
  | "momentStatus"
  | "durationStatus"
  | "orderStatus"
  | "durationConstraintStatus"
  | "items"
  | "onSelect"
> & { moment: Doc<"moments"> }) {
  const references: {
    key: string; label: string; selection: WorkspaceSelection; roles: string[];
  }[] = [];

  for (const order of orders) {
    const roles = [
      ...(order.subjectEntityId === moment.entityId ? ["subject"] : []),
      ...(order.referenceEntityId === moment.entityId ? ["reference"] : []),
    ];
    if (roles.length === 0) continue;
    const subject = moments.find((item) => item.entityId === order.subjectEntityId);
    const reference = moments.find((item) => item.entityId === order.referenceEntityId);
    references.push({
      key: String(order._id),
      selection: { kind: "order", id: order._id },
      roles,
      label: `${subject ? entityDisplayName(subject, moments)
        : missingReferenceLabel("Moment", momentStatus)} ` +
        `${relationLabels[order.relation]} ` +
        `${reference ? entityDisplayName(reference, moments)
          : missingReferenceLabel("Moment", momentStatus)}` +
        ` (${roles.join(" and ")})`,
    });
  }

  for (const relationship of durationConstraints) {
    const roles = [
      ...(relationship.startEntityId === moment.entityId ? ["start"] : []),
      ...(relationship.endEntityId === moment.entityId ? ["end"] : []),
    ];
    if (roles.length === 0) continue;
    const start = moments.find((item) => item.entityId === relationship.startEntityId);
    const end = moments.find((item) => item.entityId === relationship.endEntityId);
    const duration = durations.find(
      (item) => item.entityId === relationship.durationEntityId,
    );
    references.push({
      key: String(relationship._id),
      selection: { kind: "duration-relationship", id: relationship._id },
      roles,
      label: `${start ? entityDisplayName(start, moments)
        : missingReferenceLabel("Moment", momentStatus)} + ` +
        `${duration ? entityDisplayName(duration, durations)
          : missingReferenceLabel("Duration", durationStatus)} = ` +
        `${end ? entityDisplayName(end, moments)
          : missingReferenceLabel("Moment", momentStatus)}` +
        ` (${roles.join(" and ")})`,
    });
  }

  for (const owner of moments) {
    for (const specification of owner.specifications ?? []) {
      if (specification.kind !== "bounded") continue;
      for (const side of ["minimum", "maximum"] as const) {
        const endpoint = specification.range[side];
        if (endpoint?.kind !== "reference") continue;
        const roles = [
          ...(owner._id === moment._id ? ["bound owner"] : []),
          ...(endpoint.reference.id === moment.entityId ? [`${side} reference`] : []),
        ];
        if (roles.length === 0) continue;
        references.push({
          key: `${owner._id}-${specification.id}-${side}`,
          selection: { kind: "bound", momentId: owner._id, assertionId: specification.id, side },
          roles,
          label: `${side === "minimum" ? "Minimum" : "Maximum"} reference bound on ` +
            `${entityDisplayName(owner, moments)} (${roles.join(" and ")})`,
        });
      }
    }
  }

  return (
    <section>
      <h4>Relationships referencing this Moment</h4>
      {references.length === 0 ? <p>No loaded relationship references this Moment.</p> : (
        <ul>
          {references.map((reference) => {
            const name = items?.find((item) => item.key === selectionKey(reference.selection))?.name;
            return (
              <li key={reference.key}>
                <ReferenceButton selection={reference.selection} onSelect={onSelect}>
                  {name ? `${name} (${reference.roles.join(" and ")})` : reference.label}
                </ReferenceButton>
              </li>
            );
          })}
        </ul>
      )}
      <PaginationNote sources={[
        { label: "Moment", status: momentStatus },
        { label: "Duration", status: durationStatus },
        { label: "order", status: orderStatus },
        { label: "duration relationship", status: durationConstraintStatus },
      ]} />
    </section>
  );
}

function DurationReverseReferences({
  duration,
  durationConstraints,
  moments,
  durations,
  momentStatus,
  durationConstraintStatus,
  items,
  onSelect,
}: Pick<
  WorkspaceItemDetailProps,
  | "durationConstraints"
  | "moments"
  | "durations"
  | "momentStatus"
  | "durationConstraintStatus"
  | "items"
  | "onSelect"
> & { duration: Doc<"durations"> }) {
  const references = durationConstraints.filter(
    (item) => item.durationEntityId === duration.entityId,
  );
  return (
    <section>
      <h4>Duration relationships using this Duration</h4>
      {references.length === 0 ? <p>No loaded relationship references this Duration.</p> : (
        <ul>
          {references.map((relationship) => {
            const start = moments.find((item) => item.entityId === relationship.startEntityId);
            const end = moments.find((item) => item.entityId === relationship.endEntityId);
            return (
              <li key={relationship._id}>
                <ReferenceButton
                  selection={{ kind: "duration-relationship", id: relationship._id }}
                  onSelect={onSelect}
                >
                  {items?.find((item) => item.key === selectionKey({
                    kind: "duration-relationship", id: relationship._id,
                  }))?.name ?? (
                    `${start ? entityDisplayName(start, moments)
                      : missingReferenceLabel("Moment", momentStatus)} + ` +
                    `${entityDisplayName(duration, durations)} = ` +
                    `${end ? entityDisplayName(end, moments)
                      : missingReferenceLabel("Moment", momentStatus)}`
                  )}
                </ReferenceButton>
              </li>
            );
          })}
        </ul>
      )}
      <PaginationNote sources={[
        { label: "Moment", status: momentStatus },
        { label: "duration relationship", status: durationConstraintStatus },
      ]} />
    </section>
  );
}

function momentSpecifications(moment: Doc<"moments">): Specification[] {
  if (moment.specifications !== undefined) return moment.specifications;
  if (moment.date === undefined) return [];
  return [{
    kind: "exact",
    id: moment.assertionId ?? "legacy",
    value: moment.date,
    provenance: {
      kind: "authored",
      ...(moment.provenanceSource === undefined ? {} : { source: moment.provenanceSource }),
    },
  }];
}

function MomentDetail(props: WorkspaceItemDetailProps & { moment: Doc<"moments"> }) {
  const { moment, moments, momentResolutions, ...rest } = props;
  const specifications = momentSpecifications(moment);
  const resolution = momentResolutions?.get(moment.entityId);
  return (
    <section className="workspace-item-detail" aria-label={`Moment ${moment.name} details`}>
      <DetailHeader title={entityDisplayName(moment, moments)} onEdit={props.onEdit} />
      <dl className="workspace-detail-list">
        <DetailField label="Type">Moment</DetailField>
        <DetailField label="Resolution">
          {resolution === undefined
            ? "No calculated resolution is available for this loaded snapshot."
            : momentResolutionLabel(moment, resolution)}
        </DetailField>
      </dl>
      <h4>Authored values</h4>
      {specifications.length === 0 ? (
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
              moments={moments}
              momentStatus={rest.momentStatus}
              onSelect={rest.onSelect}
            />
          ))}
        </ul>
      )}
      <MomentReverseReferences moment={moment} moments={moments} {...rest} />
    </section>
  );
}

function DurationDetail(props: WorkspaceItemDetailProps & { duration: Doc<"durations"> }) {
  const { duration, durations } = props;
  return (
    <section className="workspace-item-detail" aria-label={`Duration ${duration.name} details`}>
      <DetailHeader title={entityDisplayName(duration, durations)} onEdit={props.onEdit} />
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
  return (
    <section className="workspace-item-detail" aria-label="Moment relationship details">
      <DetailHeader title="Order relationship" onEdit={props.onEdit} />
      <dl className="workspace-detail-list">
        <MomentReference
          entityId={order.subjectEntityId}
          role="Subject"
          moments={props.moments}
          momentStatus={props.momentStatus}
          momentResolutions={props.momentResolutions}
          onSelect={props.onSelect}
        />
        <DetailField label="Authored relation">{relationLabels[order.relation]}.</DetailField>
        <MomentReference
          entityId={order.referenceEntityId}
          role="Reference"
          moments={props.moments}
          momentStatus={props.momentStatus}
          momentResolutions={props.momentResolutions}
          onSelect={props.onSelect}
        />
        <DetailField label="Provenance">{provenanceLabel(order.provenance)}.</DetailField>
      </dl>
      {props.momentStatus !== "Exhausted" || props.orderStatus !== "Exhausted" ? (
        <p role="status">
          Complete-model order diagnostics are unavailable while related pages remain unloaded.
        </p>
      ) : null}
    </section>
  );
}

function DurationRelationshipDetail(props: WorkspaceItemDetailProps & {
  relationship: Doc<"durationConstraints">;
}) {
  const { relationship } = props;
  return (
    <section className="workspace-item-detail" aria-label="Duration relationship details">
      <DetailHeader title="Duration relationship" onEdit={props.onEdit} />
      <dl className="workspace-detail-list">
        <MomentReference
          entityId={relationship.startEntityId}
          role="Start Moment"
          moments={props.moments}
          momentStatus={props.momentStatus}
          momentResolutions={props.momentResolutions}
          onSelect={props.onSelect}
        />
        <DurationReference
          entityId={relationship.durationEntityId}
          role="Duration"
          durations={props.durations}
          durationStatus={props.durationStatus}
          onSelect={props.onSelect}
        />
        <MomentReference
          entityId={relationship.endEntityId}
          role="End Moment"
          moments={props.moments}
          momentStatus={props.momentStatus}
          momentResolutions={props.momentResolutions}
          onSelect={props.onSelect}
        />
      </dl>
      <dl className="workspace-detail-list">
        <DetailField label="Provenance">{provenanceLabel(relationship.provenance)}.</DetailField>
      </dl>
      <DurationRelationshipDiagnostics
        relationship={relationship}
        moments={props.moments}
        durations={props.durations}
        momentResolutions={props.momentResolutions}
        momentStatus={props.momentStatus}
        durationStatus={props.durationStatus}
        relationshipStatus={props.durationConstraintStatus}
      />
    </section>
  );
}

function BoundDetail(props: WorkspaceItemDetailProps & {
  moment: Doc<"moments">;
  specification: Extract<Specification, { kind: "bounded" }>;
  side: BoundSide;
}) {
  const { moment, specification, side } = props;
  const endpoint = specification.range[side];
  if (endpoint === undefined || endpoint.kind !== "reference") {
    return unavailableSelection(
      `${side === "minimum" ? "minimum" : "maximum"} reference bound`,
      "Exhausted",
    );
  }
  return (
    <section className="workspace-item-detail" aria-label="Reference bound details">
      <DetailHeader title={`${side === "minimum" ? "Minimum" : "Maximum"} reference bound`}
        onEdit={props.onEdit} />
      <dl className="workspace-detail-list">
        <MomentReference
          entityId={moment.entityId}
          role="Bound owner"
          moments={props.moments}
          momentStatus={props.momentStatus}
          momentResolutions={props.momentResolutions}
          onSelect={props.onSelect}
        />
        <MomentReference
          entityId={endpoint.reference.id}
          role="Referenced Moment"
          moments={props.moments}
          momentStatus={props.momentStatus}
          momentResolutions={props.momentResolutions}
          onSelect={props.onSelect}
        />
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
      {props.momentStatus !== "Exhausted" ? (
        <p role="status">
          Additional loaded-Moment data is incomplete; a reverse list or complete resolution may
          change as more pages load.
        </p>
      ) : null}
    </section>
  );
}

export function WorkspaceItemDetail(props: WorkspaceItemDetailProps) {
  const { selection } = props;
  if (selection === null) {
    return <p className="empty-state">Select an item to view its details.</p>;
  }

  if (selection.kind === "order") {
    const order = props.orders.find((item) => item._id === selection.id);
    return order === undefined
      ? unavailableSelection("order relationship", props.orderStatus)
      : <OrderDetail {...props} order={order} />;
  }
  if (selection.kind === "duration-relationship") {
    const relationship = props.durationConstraints.find(
      (item) => item._id === selection.id,
    );
    return relationship === undefined
      ? unavailableSelection("duration relationship", props.durationConstraintStatus)
      : <DurationRelationshipDetail {...props} relationship={relationship} />;
  }
  if (selection.kind === "duration") {
    const duration = props.durations.find((item) => item._id === selection.id);
    return duration === undefined
      ? unavailableSelection("duration", props.durationStatus)
      : <DurationDetail {...props} duration={duration} />;
  }

  const moment = props.moments.find(
    (item) => item._id === (selection.kind === "bound" ? selection.momentId : selection.id),
  );
  if (moment === undefined) return unavailableSelection("Moment", props.momentStatus);
  if (selection.kind === "moment") return <MomentDetail {...props} moment={moment} />;

  const specification = momentSpecifications(moment).find(
    (item): item is BoundedSpecification =>
      item.id === selection.assertionId && item.kind === "bounded",
  );
  return specification === undefined
    ? unavailableSelection("reference bound", props.momentStatus)
    : <BoundDetail
      {...props}
      moment={moment}
      specification={specification}
      side={selection.side}
    />;
}

export default WorkspaceItemDetail;
