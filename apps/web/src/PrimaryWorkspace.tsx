import { useCallback, useEffect, useMemo, useState } from "react";
import { buildCanonicalTemporalModel } from "@temporize/engine";
import { ArrowLeftIcon } from "lucide-react";
import type { Doc } from "../../../convex/_generated/dataModel";
import {
  DurationCreateForm,
  DurationRelationshipCreateForm,
  DurationWorkspaceEditor,
} from "./DurationWorkspaceEditor";
import {
  MomentCreateForm,
  MomentOrderCreateForm,
  MomentWorkspaceEditor,
} from "./MomentWorkspaceEditor";
import { Button } from "./components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "./components/ui/dialog";
import { GroupAssignment } from "./GroupAssignment";
import { GroupManager } from "./GroupManager";
import { WorkspaceCreateDialog, type WorkspaceCreateType } from "./WorkspaceCreateDialog";
import { WorkspaceFrame } from "./WorkspaceFrame";
import { WorkspaceGraph } from "./WorkspaceGraph";
import { WorkspaceGroupFilters } from "./WorkspaceGroupFilters";
import { WorkspaceItemDetail } from "./WorkspaceItemDetail";
import { filterWorkspaceItems, WorkspaceSidebar, type WorkspaceSort } from "./WorkspaceSidebar";
import { projectTimeline } from "./timelineProjection";
import { useWorkspaceData } from "./useWorkspaceData";
import { useProjectGroups } from "./useProjectGroups";
import { projectWorkspace, selectionKey, type WorkspaceItem, type WorkspaceSelection } from "./workspaceModel";
import {
  deriveWorkspaceGroupAvailability,
  filterWorkspaceByGroups,
  type WorkspaceGroupFilter,
} from "./workspaceGroupFilter";

type Creation = WorkspaceCreateType | "order" | "duration-relationship";

export function PrimaryWorkspace({
  project, timeline, onBack,
}: {
  project: Doc<"projects">;
  timeline: Doc<"timelines">;
  onBack: () => void;
}) {
  const { moments, orders, durations, durationConstraints, complete } = useWorkspaceData(project, timeline);
  const groups = useProjectGroups(project._id);
  const [selected, setSelected] = useState<WorkspaceSelection | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [awaitingCreated, setAwaitingCreated] = useState<WorkspaceSelection | null>(null);
  const [creation, setCreation] = useState<Creation | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [groupManagerOpen, setGroupManagerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<WorkspaceSort>("created");
  const [groupFilter, setGroupFilter] = useState<WorkspaceGroupFilter>({
    groupIds: new Set(), unassigned: false,
  });

  const analysis = useMemo(() => {
    if (!complete) return { result: null, error: null };
    try {
      const model = buildCanonicalTemporalModel({
        moments: moments.results,
        momentConstraints: orders.results,
        durations: durations.results,
        durationConstraints: durationConstraints.results,
      });
      if (model.scope !== undefined &&
          (model.scope.projectId !== project._id || model.scope.timelineId !== timeline._id)) {
        throw new Error("Workspace data does not belong to the selected timeline.");
      }
      return {
        result: model,
        error: null,
      };
    } catch (cause) {
      return {
        result: null,
        error: cause instanceof Error ? cause.message : String(cause),
      };
    }
  }, [complete, project._id, timeline._id, moments.results, orders.results, durations.results, durationConstraints.results]);
  const momentResolutions = useMemo(
    () => analysis.result === null ? undefined : projectTimeline(analysis.result),
    [analysis.result],
  );
  const projection = useMemo(
    () => {
      if (analysis.result !== null) return projectWorkspace({ model: analysis.result, momentResolutions });
      if (analysis.error === null) return { items: [], nodes: [], links: [] };

      const inScope = (item: { ownerId: string; projectId: string; timelineId: string }) =>
        item.ownerId === project.ownerId && item.projectId === project._id &&
        item.timelineId === timeline._id;
      const item = (selection: WorkspaceSelection, name: string, typeLabel: string, createdAt: number): WorkspaceItem => ({
        key: selectionKey(selection), selection, name, typeLabel, createdAt, summary: "Analysis unavailable",
      });
      return {
        items: [
          ...moments.results.filter(inScope).map((value) =>
            item({ kind: "moment", id: value._id }, value.name, "Moment", value.createdAt)),
          ...durations.results.filter(inScope).map((value) =>
            item({ kind: "duration", id: value._id }, value.name, "Duration", value.createdAt)),
          ...orders.results.filter(inScope).map((value) =>
            item({ kind: "order", id: value._id }, `Order relationship (${value.constraintId})`, "Order", value.createdAt)),
          ...durationConstraints.results.filter(inScope).map((value) =>
            item({ kind: "duration-relationship", id: value._id }, `Duration relationship (${value.constraintId})`, "Duration relationship", value.createdAt)),
        ],
        nodes: [],
        links: [],
      };
    },
    [analysis.result, analysis.error, project.ownerId, project._id, timeline._id,
      moments.results, durations.results, orders.results, durationConstraints.results, momentResolutions],
  );
  const scopedMoments = useMemo(() => moments.results.filter((item) =>
    item.ownerId === project.ownerId && item.projectId === project._id &&
    item.timelineId === timeline._id), [moments.results, project.ownerId, project._id, timeline._id]);
  const scopedDurations = useMemo(() => durations.results.filter((item) =>
    item.ownerId === project.ownerId && item.projectId === project._id &&
    item.timelineId === timeline._id), [durations.results, project.ownerId, project._id, timeline._id]);
  const groupAvailability = useMemo(() => deriveWorkspaceGroupAvailability({
    moments: scopedMoments, durations: scopedDurations,
  }), [scopedMoments, scopedDurations]);
  const groupFilterInput = useMemo(() => ({
    projection, moments: scopedMoments, durations: scopedDurations,
    momentConstraints: orders.results, durationConstraints: durationConstraints.results,
    model: analysis.result ?? undefined,
  }), [projection, scopedMoments, scopedDurations, orders.results, durationConstraints.results, analysis.result]);
  const filteredProjection = useMemo(() => filterWorkspaceByGroups({
    ...groupFilterInput, filter: groupFilter,
  }), [groupFilterInput, groupFilter]);
  const groupFiltered = groupFilter.groupIds.size > 0 || groupFilter.unassigned;
  const groupFilterKey = JSON.stringify([groupFilter.unassigned, ...[...groupFilter.groupIds].sort()]);
  const selectedKey = selected === null ? null : selectionKey(selected);
  const selectedItem = projection.items.find((item) => item.key === selectedKey);
  const awaitingKey = awaitingCreated === null ? null : selectionKey(awaitingCreated);
  const waitingForCreated = awaitingKey !== null && awaitingKey === selectedKey && selectedItem === undefined;

  useEffect(() => {
    if (awaitingKey === null || selectedItem === undefined || selectedItem.key !== awaitingKey) return;
    setAwaitingCreated(null);
    setSearch((current) =>
      filterWorkspaceItems([selectedItem], current, "created").length ? current : "",
    );
    if (!filteredProjection.items.some((item) => item.key === awaitingKey)) {
      setGroupFilter({ groupIds: new Set(), unassigned: false });
    }
  }, [awaitingKey, selectedItem, filteredProjection.items]);

  useEffect(() => {
    if (selected === null || selectedItem !== undefined || analysis.result === null || waitingForCreated || dirty) return;
    setEditingKey(null);
    if (selected.kind === "bound" && moments.results.some((moment) => moment._id === selected.momentId)) {
      setSelected({ kind: "moment", id: selected.momentId });
    } else {
      setSelected(null);
    }
  }, [selected, selectedItem, analysis.result, waitingForCreated, dirty, moments.results]);

  useEffect(() => {
    if (!dirty && !pending) return;
    const preventLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", preventLeaving);
    return () => window.removeEventListener("beforeunload", preventLeaving);
  }, [dirty, pending]);

  const canLeave = useCallback(() =>
    !pending && (!dirty || window.confirm("Discard your unsaved changes?")), [dirty, pending]);

  useEffect(() => {
    if (!complete || groups.status !== "Exhausted") return;
    setGroupFilter((current) => {
      const groupIds = new Set([...current.groupIds].filter((id) => groupAvailability.groupIds.has(id)));
      const unassigned = current.unassigned && groupAvailability.unassigned;
      if (groupIds.size === current.groupIds.size && unassigned === current.unassigned) return current;
      return { groupIds, unassigned };
    });
  }, [complete, groups.status, groupAvailability]);

  useEffect(() => {
    if (!complete || selectedKey === null || selectedItem === undefined || awaitingKey === selectedKey ||
        dirty || pending || filteredProjection.items.some((item) => item.key === selectedKey)) return;
    setEditingKey(null);
    setSelected(null);
  }, [complete, selectedKey, selectedItem, awaitingKey, dirty, pending, filteredProjection.items]);

  const changeGroupFilter = useCallback((next: WorkspaceGroupFilter) => {
    const nextProjection = filterWorkspaceByGroups({ ...groupFilterInput, filter: next });
    const hidesSelection = selectedKey !== null && selectedItem !== undefined &&
      !nextProjection.items.some((item) => item.key === selectedKey);
    if (hidesSelection) {
      if (!canLeave()) return;
      setDirty(false);
      setEditingKey(null);
      setSelected(null);
      setAwaitingCreated(null);
    }
    setGroupFilter(next);
  }, [groupFilterInput, selectedKey, selectedItem, canLeave]);

  const select = useCallback((next: WorkspaceSelection, reveal: boolean) => {
    const hidden = reveal && !filterWorkspaceItems(filteredProjection.items, search, sort)
      .some((item) => item.key === selectionKey(next));
    const groupHidden = reveal && !filteredProjection.items.some((item) => item.key === selectionKey(next));
    if (creation === null && selectedKey === selectionKey(next)) {
      if (hidden) setSearch("");
      if (groupHidden) setGroupFilter({ groupIds: new Set(), unassigned: false });
      return;
    }
    if (!canLeave()) return;
    setDirty(false);
    setCreation(null);
    setAwaitingCreated(null);
    setEditingKey(null);
    setSelected(next);
    if (hidden) setSearch("");
    if (groupHidden) setGroupFilter({ groupIds: new Set(), unassigned: false });
  }, [canLeave, creation, filteredProjection.items, search, selectedKey, sort]);

  function chooseCreation(type: WorkspaceCreateType) {
    if (!canLeave()) return;
    setCreateDialogOpen(false);
    setDirty(false);
    setEditingKey(null);
    setSelected(null);
    setAwaitingCreated(null);
    setCreation(type);
  }

  function cancelCreation() {
    if (!canLeave()) return;
    setDirty(false);
    setCreation(null);
  }

  function created(selection: WorkspaceSelection) {
    setDirty(false);
    setCreation(null);
    setEditingKey(null);
    setSelected(selection);
    setAwaitingCreated(selection);
  }

  function deleted() {
    setDirty(false);
    setEditingKey(null);
    setSelected(null);
    setAwaitingCreated(null);
  }

  function saved() {
    setDirty(false);
    setEditingKey(null);
  }

  function cancelEditing() {
    if (!canLeave()) return;
    setDirty(false);
    setEditingKey(null);
  }

  const createProps = {
    project, timeline, onCreated: created, onDirtyChange: setDirty,
    onPendingChange: setPending, onCancel: cancelCreation,
  };
  let editor;
  if (creation === "moment") {
    editor = <MomentCreateForm {...createProps} />;
  } else if (creation === "duration") {
    editor = <DurationCreateForm {...createProps} />;
  } else if (creation === "relationship") {
    editor = (
      <div className="stack">
        <p>Choose the kind of relationship to create.</p>
        <Button type="button" variant="outline" onClick={() => setCreation("order")}>
          Moment order
        </Button>
        <Button type="button" variant="outline" onClick={() => setCreation("duration-relationship")}>
          Duration relationship
        </Button>
        <Button type="button" variant="outline" onClick={cancelCreation}>Cancel</Button>
        <p className="muted">Moment-reference bounds are created in a Moment&apos;s authored assertion.</p>
      </div>
    );
  } else if (creation === "order") {
    editor = <MomentOrderCreateForm {...createProps} moments={moments.results}
      momentStatus={moments.status} momentResolutions={momentResolutions} />;
  } else if (creation === "duration-relationship") {
    editor = <DurationRelationshipCreateForm {...createProps} moments={moments.results}
      durations={durations.results} momentStatus={moments.status} durationStatus={durations.status}
      momentResolutions={momentResolutions} />;
  } else if (waitingForCreated) {
    editor = <p role="status">Created successfully. Waiting for the item to appear in the workspace...</p>;
  } else if (selected !== null && editingKey !== selectedKey) {
    editor = <WorkspaceItemDetail selection={selected} moments={moments.results}
          model={analysis.result ?? undefined}
          recoveryReferencesAvailable={complete && analysis.error !== null &&
            selected.kind === "duration" && durations.results.some((duration) =>
              duration._id === selected.id && duration.ownerId === project.ownerId &&
              duration.projectId === project._id && duration.timelineId === timeline._id)}
          orders={orders.results} durations={durations.results}
          durationConstraints={durationConstraints.results}
          momentStatus={moments.status} orderStatus={orders.status}
          durationStatus={durations.status} durationConstraintStatus={durationConstraints.status}
          items={projection.items} momentResolutions={momentResolutions}
          onSelect={(next) => select(next, true)}
          onEdit={selectedItem === undefined ? undefined : () => setEditingKey(selectedKey)}
          editDisabled={pending} />;
  } else if (selected?.kind === "moment" || selected?.kind === "order" || selected?.kind === "bound") {
    editor = <MomentWorkspaceEditor project={project} timeline={timeline} selection={selected}
      moments={moments.results} orders={orders.results} momentStatus={moments.status}
      orderStatus={orders.status} momentResolutions={momentResolutions}
      onDeleted={deleted} onDirtyChange={setDirty} onPendingChange={setPending}
      onSaved={saved} onCancel={cancelEditing} />;
  } else if (selected?.kind === "duration" || selected?.kind === "duration-relationship") {
    editor = <DurationWorkspaceEditor project={project} timeline={timeline} selection={selected}
      model={analysis.result ?? undefined}
      moments={moments.results} durations={durations.results} relationships={durationConstraints.results}
      momentStatus={moments.status} durationStatus={durations.status}
      relationshipStatus={durationConstraints.status} momentResolutions={momentResolutions}
      onDeleted={deleted} onDirtyChange={setDirty} onPendingChange={setPending}
      onSaved={saved} onCancel={cancelEditing} />;
  } else {
    editor = <p className="empty-state">Select an item or choose Add item to begin.</p>;
  }

  return (
    <>
      <WorkspaceFrame
        sidebar={<WorkspaceSidebar items={filteredProjection.items} selected={selected}
          search={search} onSearchChange={setSearch} sort={sort} onSortChange={setSort}
          onSelect={(next) => select(next, false)} onAdd={() => setCreateDialogOpen(true)}
          complete={complete} pending={pending} groupFiltered={groupFiltered}
          groupControls={<div className="workspace-group-controls">
            <WorkspaceGroupFilters groups={groups.results} available={groupAvailability}
              selected={groupFilter} onChange={changeGroupFilter} disabled={pending} />
            <Dialog open={groupManagerOpen} onOpenChange={(open) => {
              if (!pending) setGroupManagerOpen(open);
            }}>
              <DialogTrigger asChild>
                <Button type="button" variant="outline" size="sm" disabled={pending}>
                  Manage groups
                </Button>
              </DialogTrigger>
              <DialogContent className="workspace-group-dialog" showCloseButton={!pending}>
                <DialogHeader>
                  <DialogTitle>Manage project groups</DialogTitle>
                  <DialogDescription>Groups are shared across this project&apos;s timelines.</DialogDescription>
                </DialogHeader>
                <GroupManager projectId={project._id} onPendingChange={setPending} />
              </DialogContent>
            </Dialog>
          </div>} />}
        editor={
          <section className="workspace-detail" aria-label="Item detail">
            <header className="workspace-detail-header">
              <div>
                <p className="eyebrow">{project.name} / {timeline.name}</p>
                <h2>{creation ? "New item" : selectedItem?.name ?? "Detail"}</h2>
              </div>
              <Button type="button" variant="outline" disabled={pending} onClick={() => {
                if (canLeave()) onBack();
              }}>
                <ArrowLeftIcon aria-hidden="true" data-icon="inline-start" />
                Back to timelines
              </Button>
            </header>
            <div className="workspace-detail-content">
              {analysis.error !== null ? (
                <p className="error-message" role="alert">
                  Temporal analysis could not be calculated: {analysis.error}
                </p>
              ) : null}
              {analysis.result?.status.consistency === "contradictory" ? (
                <p className="error-message" role="alert">
                  Temporal analysis found a contradiction.
                </p>
              ) : null}
              {analysis.result?.status.completeness === "complete" &&
              analysis.result.status.consistency === "undetermined" ? (
                <p className="error-message" role="alert">
                  Overall temporal consistency could not be determined.
                </p>
              ) : null}
              {selectedKey !== null && selectedItem !== undefined && groupFiltered &&
              !filteredProjection.items.some((item) => item.key === selectedKey) ? (
                <p role="status">This item is hidden by the active group filters.</p>
              ) : null}
              {editor}
              {creation === null && selectedItem !== undefined && editingKey !== selectedKey &&
              (selected?.kind === "moment" || selected?.kind === "duration") ? (
                <GroupAssignment projectId={project._id} selection={selected}
                  currentGroupId={selected.kind === "moment"
                    ? scopedMoments.find((moment) => moment._id === selected.id)?.groupId
                    : scopedDurations.find((duration) => duration._id === selected.id)?.groupId}
                  onPendingChange={setPending} />
              ) : null}
            </div>
          </section>
        }
        graph={
          <section className="workspace-graph-region" aria-labelledby="workspace-graph-heading">
            <header className="workspace-graph-header">
              <h2 className="eyebrow" id="workspace-graph-heading">Dependency graph</h2>
            </header>
            <div className="workspace-graph-body">
              {analysis.result !== null ? (
                <WorkspaceGraph nodes={filteredProjection.nodes} links={filteredProjection.links} selected={selected}
                  onSelect={(next) => select(next, true)} incomplete={false} groupFilterKey={groupFilterKey} />
              ) : analysis.error !== null ? (
                <p role="status">Graph unavailable because temporal analysis failed.</p>
              ) : (
                <p role="status">Loading workspace relationships...</p>
              )}
            </div>
          </section>
        }
      />
      <WorkspaceCreateDialog open={createDialogOpen} onOpenChange={setCreateDialogOpen} onChoose={chooseCreation} />
    </>
  );
}
