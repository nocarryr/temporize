import { useCallback, useEffect, useMemo, useState } from "react";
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
import { WorkspaceCreateDialog, type WorkspaceCreateType } from "./WorkspaceCreateDialog";
import { WorkspaceDiagnostics } from "./WorkspaceDiagnostics";
import { WorkspaceFrame } from "./WorkspaceFrame";
import { WorkspaceGraph } from "./WorkspaceGraph";
import { WorkspaceItemDetail } from "./WorkspaceItemDetail";
import { filterWorkspaceItems, WorkspaceSidebar, type WorkspaceSort } from "./WorkspaceSidebar";
import { projectTimeline } from "./timelineProjection";
import { useWorkspaceData } from "./useWorkspaceData";
import { projectWorkspace, selectionKey, type WorkspaceSelection } from "./workspaceModel";

type Creation = WorkspaceCreateType | "order" | "duration-relationship";

export function PrimaryWorkspace({
  project, timeline, onBack,
}: {
  project: Doc<"projects">;
  timeline: Doc<"timelines">;
  onBack: () => void;
}) {
  const { moments, orders, durations, durationConstraints, complete } = useWorkspaceData(project, timeline);
  const [selected, setSelected] = useState<WorkspaceSelection | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [awaitingCreated, setAwaitingCreated] = useState<WorkspaceSelection | null>(null);
  const [creation, setCreation] = useState<Creation | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<WorkspaceSort>("created");

  const projection = useMemo(() => projectWorkspace({
    moments: moments.results,
    orders: orders.results,
    durations: durations.results,
    durationConstraints: durationConstraints.results,
    momentStatus: moments.status,
    orderStatus: orders.status,
    durationStatus: durations.status,
    durationConstraintStatus: durationConstraints.status,
  }), [
    moments.results, moments.status, orders.results, orders.status,
    durations.results, durations.status, durationConstraints.results, durationConstraints.status,
  ]);
  const analysis = useMemo(() => {
    if (!complete) return { result: null, error: null };
    try {
      return {
        result: projectTimeline(moments.results, orders.results, durations.results, durationConstraints.results),
        error: null,
      };
    } catch (cause) {
      return {
        result: null,
        error: cause instanceof Error ? cause.message : String(cause),
      };
    }
  }, [complete, moments.results, orders.results, durations.results, durationConstraints.results]);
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
  }, [awaitingKey, selectedItem]);

  useEffect(() => {
    if (selected === null || selectedItem !== undefined || !complete || waitingForCreated || dirty) return;
    setEditingKey(null);
    if (selected.kind === "bound" && moments.results.some((moment) => moment._id === selected.momentId)) {
      setSelected({ kind: "moment", id: selected.momentId });
    } else {
      setSelected(null);
    }
  }, [selected, selectedItem, complete, waitingForCreated, dirty, moments.results]);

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

  const select = useCallback((next: WorkspaceSelection, reveal: boolean) => {
    const hidden = reveal && !filterWorkspaceItems(projection.items, search, sort)
      .some((item) => item.key === selectionKey(next));
    if (creation === null && selectedKey === selectionKey(next)) {
      if (hidden) setSearch("");
      return;
    }
    if (!canLeave()) return;
    setDirty(false);
    setCreation(null);
    setAwaitingCreated(null);
    setEditingKey(null);
    setSelected(next);
    if (hidden) setSearch("");
  }, [canLeave, creation, projection.items, search, selectedKey, sort]);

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

  const momentResolutions = analysis.result?.moments;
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
    editor = (
      <>
        <WorkspaceItemDetail selection={selected} moments={moments.results}
          orders={orders.results} durations={durations.results}
          durationConstraints={durationConstraints.results}
          momentStatus={moments.status} orderStatus={orders.status}
          durationStatus={durations.status} durationConstraintStatus={durationConstraints.status}
          items={projection.items} momentResolutions={momentResolutions}
          onSelect={(next) => select(next, true)} />
        {selectedItem !== undefined ? (
          <Button type="button" onClick={() => setEditingKey(selectedKey)}>Edit</Button>
        ) : null}
      </>
    );
  } else if (selected?.kind === "moment" || selected?.kind === "order" || selected?.kind === "bound") {
    editor = <><MomentWorkspaceEditor project={project} timeline={timeline} selection={selected}
      moments={moments.results} orders={orders.results} momentStatus={moments.status}
      orderStatus={orders.status} momentResolutions={momentResolutions}
      onDeleted={deleted} onDirtyChange={setDirty} onPendingChange={setPending} onSaved={saved} />
      <Button type="button" variant="outline" disabled={pending} onClick={cancelEditing}>Cancel</Button></>;
  } else if (selected?.kind === "duration" || selected?.kind === "duration-relationship") {
    editor = <><DurationWorkspaceEditor project={project} timeline={timeline} selection={selected}
      moments={moments.results} durations={durations.results} relationships={durationConstraints.results}
      momentStatus={moments.status} durationStatus={durations.status}
      relationshipStatus={durationConstraints.status} momentResolutions={momentResolutions}
      onDeleted={deleted} onDirtyChange={setDirty} onPendingChange={setPending} onSaved={saved} />
      <Button type="button" variant="outline" disabled={pending} onClick={cancelEditing}>Cancel</Button></>;
  } else {
    editor = <p className="empty-state">Select an item or choose Add item to begin.</p>;
  }

  return (
    <>
      <WorkspaceFrame
        sidebar={<WorkspaceSidebar items={projection.items} selected={selected}
          search={search} onSearchChange={setSearch} sort={sort} onSortChange={setSort}
          onSelect={(next) => select(next, false)} onAdd={() => setCreateDialogOpen(true)}
          complete={complete} pending={pending} />}
        editor={
          <section className="workspace-detail" aria-label="Item detail">
            <header className="workspace-detail-header">
              <div>
                <p className="eyebrow">{project.name} / {timeline.name}</p>
                <h2>{creation ? "New item" : selectedItem?.name ?? "Detail"}</h2>
              </div>
              <Button type="button" variant="outline" disabled={pending} onClick={() => {
                if (canLeave()) onBack();
              }}>Back to timelines</Button>
            </header>
            <div className="workspace-detail-content">
              {analysis.error !== null ? (
                <p className="error-message" role="alert">
                  Temporal analysis could not be calculated: {analysis.error}
                </p>
              ) : null}
              {editor}
              <details className="workspace-diagnostics-details">
                <summary>Temporal Diagnostics</summary>
                <WorkspaceDiagnostics moments={moments.results} orders={orders.results}
                  durations={durations.results} durationConstraints={durationConstraints.results} complete={complete} />
              </details>
            </div>
          </section>
        }
        graph={
          <section className="workspace-graph-region" aria-labelledby="workspace-graph-heading">
            <header className="workspace-graph-header">
              <h2 className="eyebrow" id="workspace-graph-heading">Dependency graph</h2>
            </header>
            <div className="workspace-graph-body">
              <WorkspaceGraph nodes={projection.nodes} links={projection.links} selected={selected}
                onSelect={(next) => select(next, true)} incomplete={!complete} />
            </div>
          </section>
        }
      />
      <WorkspaceCreateDialog open={createDialogOpen} onOpenChange={setCreateDialogOpen} onChoose={chooseCreation} />
    </>
  );
}
