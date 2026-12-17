import { useAuthActions } from "@convex-dev/auth/react";
import {
  useSignInWithUsernamePassword,
  useSignUpWithUsernamePassword,
} from "@convex-dev/auth/methods/username-password/react";
import { DEFAULT_MIN_PASSWORD_LENGTH } from "@convex-dev/auth/methods/username-password";
import type {
  SignInWithUsernamePasswordResult,
  SignUpWithUsernamePasswordResult,
} from "@convex-dev/auth/methods/username-password/react";
import {
  Authenticated,
  AuthLoading,
  Unauthenticated,
  useConvex,
  useMutation,
  usePaginatedQuery,
} from "convex/react";
import { useMemo, useState, type FormEvent } from "react";
import {
  parseEntityId,
  type EntityId,
  type MomentConstraint,
  type MomentEntity,
  type MomentRelation,
} from "@temporize/core";
import { analyzeMomentModel } from "@temporize/engine";
import { api } from "../../../convex/_generated/api";
import type { Doc } from "../../../convex/_generated/dataModel";
import { authoredMomentSpecifications } from "../../../convex/momentSpecifications";
import { BoundEditor } from "./BoundEditor";
import { ConstraintMap, referenceBounds, type RelationshipSelection } from "./ConstraintMap";
import { DurationManager } from "./DurationManager";
import {
  authoredExactDate,
  entityDisplayName,
  momentDateLabel,
  momentResolutionLabel,
  momentResolutionStatusLabel,
} from "./momentDisplay";
import { projectTimeline } from "./timelineProjection";
import { EditRelationshipLink, relationshipTarget } from "./relationshipNavigation";
import "./App.css";

const momentRelations: readonly MomentRelation[] = [
  "before",
  "after",
  "at",
  "atOrBefore",
  "atOrAfter",
];

const momentRelationLabels: Record<MomentRelation, string> = {
  before: "is before",
  after: "is after",
  at: "is at",
  atOrBefore: "is at or before",
  atOrAfter: "is at or after",
};

type UsernamePasswordError =
  | Extract<SignInWithUsernamePasswordResult, { status: "error" }>["userError"]
  | Extract<SignUpWithUsernamePasswordResult, { status: "error" }>["userError"];

export default function App() {
  return (
    <>
      <AuthLoading>
        <main className="page-shell">
          <p className="loading-message">Connecting to Temporize...</p>
        </main>
      </AuthLoading>
      <Unauthenticated>
        <AuthPanel />
      </Unauthenticated>
      <Authenticated>
        <ProjectDashboard />
      </Authenticated>
    </>
  );
}

function AuthPanel() {
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const signUp = useSignUpWithUsernamePassword(api.auth);
  const signIn = useSignInWithUsernamePassword(api.auth);
  const pending = mode === "signUp" ? signUp.pending : signIn.pending;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const result =
      mode === "signUp"
        ? await signUp.signUp({ username, password })
        : await signIn.signIn({ username, password });
    if (result.status === "error") {
      setError(authErrorMessage(result.userError));
    }
  }

  return (
    <main className="page-shell">
      <header className="brand">
        <p className="eyebrow">A workspace for temporal reasoning</p>
        <h1>Temporize</h1>
      </header>
      <section className="panel auth-panel" aria-labelledby="auth-heading">
        <div className="mode-switch" aria-label="Account options" role="group">
          <button
            type="button"
            className={mode === "signIn" ? "mode-button active" : "mode-button"}
            aria-pressed={mode === "signIn"}
            onClick={() => {
              setMode("signIn");
              setError(null);
            }}
          >
            Sign in
          </button>
          <button
            type="button"
            className={mode === "signUp" ? "mode-button active" : "mode-button"}
            aria-pressed={mode === "signUp"}
            onClick={() => {
              setMode("signUp");
              setError(null);
            }}
          >
            Create account
          </button>
        </div>
        <h2 id="auth-heading">
          {mode === "signUp" ? "Create your account" : "Welcome back"}
        </h2>
        <p className="muted">
          {mode === "signUp"
            ? "Choose a username and password to start a workspace."
            : "Sign in to continue to your projects."}
        </p>
        <form
          className="stack"
          onSubmit={(event) => {
            void handleSubmit(event);
          }}
        >
          <label className="field">
            <span>Username</span>
            <input
              name="username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              required
              disabled={pending}
            />
          </label>
          <label className="field">
            <span>Password</span>
            <input
              name="password"
              type="password"
              autoComplete={mode === "signUp" ? "new-password" : "current-password"}
              minLength={mode === "signUp" ? DEFAULT_MIN_PASSWORD_LENGTH : undefined}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              disabled={pending}
            />
          </label>
          {error ? (
            <p className="error-message" role="alert">
              {error}
            </p>
          ) : null}
          <button className="primary-button" type="submit" disabled={pending}>
            {pending
              ? "Please wait..."
              : mode === "signUp"
                ? "Create account"
                : "Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
}

function ProjectDashboard() {
  const { signOut } = useAuthActions();
  const [newProjectName, setNewProjectName] = useState("");
  const [projectNames, setProjectNames] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [openProject, setOpenProject] = useState<Doc<"projects"> | null>(null);
  const { results, status, loadMore } = usePaginatedQuery(
    api.projects.list,
    {},
    { initialNumItems: 25 },
  );
  const createProject = useMutation(api.projects.create);
  const importProject = useMutation(api.projects.importArchive);
  const renameProject = useMutation(api.projects.rename);
  const removeProject = useMutation(api.projects.remove);

  async function runAction(action: () => Promise<unknown>, onSuccess?: () => void) {
    setError(null);
    setPending(true);
    try {
      await action();
      onSuccess?.();
    } catch (cause) {
      console.error("Project request failed:", cause);
      setError(
        cause instanceof Error
          ? cause.message
          : "We couldn't complete the request. Please try again.",
      );
    } finally {
      setPending(false);
    }
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runAction(
      () => createProject({ name: newProjectName }),
      () => setNewProjectName(""),
    );
  }

  return (
    <main className="page-shell">
      <header className="workspace-header">
        <div>
          <p className="eyebrow">A workspace for temporal reasoning</p>
          <h1>Temporize</h1>
        </div>
        <button
          className="secondary-button"
          type="button"
          disabled={pending}
          onClick={() => {
            void runAction(() => signOut());
          }}
        >
          Sign out
        </button>
      </header>
      {openProject ? (
        <TimelineManager
          project={openProject}
          onBack={() => setOpenProject(null)}
        />
      ) : (
      <section className="panel workspace-panel" aria-labelledby="projects-heading">
        <div className="section-heading">
          <div>
            <h2 id="projects-heading">Your projects</h2>
            <p className="muted">
              Each project is a separate space for timelines and temporal
              relationships.
            </p>
          </div>
        </div>
        <form
          className="create-project"
          onSubmit={(event) => {
            void handleCreate(event);
          }}
        >
          <label className="visually-hidden" htmlFor="new-project-name">
            Project name
          </label>
          <input
            id="new-project-name"
            name="projectName"
            type="text"
            value={newProjectName}
            onChange={(event) => setNewProjectName(event.target.value)}
            placeholder="Name a new project"
            maxLength={100}
            required
            disabled={pending}
          />
          <button className="primary-button" type="submit" disabled={pending}>
            Create project
          </button>
        </form>
        <label className="field archive-import-field">
          <span>Import project JSON</span>
          <input
            type="file"
            accept=".json,application/json"
            disabled={pending}
            onChange={(event) => {
              const input = event.currentTarget;
              const file = input.files?.[0];
              input.value = "";
              if (file === undefined) {
                return;
              }
              void runAction(async () => {
                await importProject({ json: await file.text() });
              });
            }}
          />
        </label>
        {error ? (
          <p className="error-message" role="alert">
            {error}
          </p>
        ) : null}
        <ul className="project-list" aria-live="polite">
          {status === "LoadingFirstPage" ? (
            <li className="empty-state">Loading projects...</li>
          ) : results.length === 0 ? (
            <li className="empty-state">No projects yet. Create one to begin.</li>
          ) : (
            results.map((project) => {
              const projectName = projectNames[project._id] ?? project.name;
              const inputId = `project-name-${project._id}`;
              return (
                <li className="project-item" key={project._id}>
                  <form
                    className="project-row"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void runAction(
                        () =>
                          renameProject({
                            projectId: project._id,
                            name: projectName,
                          }),
                        () => {
                          setProjectNames((current) => {
                            const next = { ...current };
                            delete next[project._id];
                            return next;
                          });
                        },
                      );
                    }}
                  >
                    <label className="visually-hidden" htmlFor={inputId}>
                      Rename {project.name}
                    </label>
                    <input
                      id={inputId}
                      name="projectName"
                      type="text"
                      value={projectName}
                      onChange={(event) => {
                        setProjectNames((current) => ({
                          ...current,
                          [project._id]: event.target.value,
                        }));
                      }}
                      maxLength={100}
                      required
                      disabled={pending}
                    />
                    <button
                      className="secondary-button"
                      type="submit"
                      disabled={pending}
                    >
                      Rename
                    </button>
                    <button
                      className="secondary-button"
                      type="button"
                      aria-label={`Open ${project.name}`}
                      disabled={pending}
                      onClick={() => setOpenProject(project)}
                    >
                      Open
                    </button>
                    <button
                      className="danger-button"
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        void runAction(() =>
                          removeProject({ projectId: project._id }),
                        );
                      }}
                    >
                      Delete
                    </button>
                  </form>
                </li>
              );
            })
          )}
        </ul>
        {status === "CanLoadMore" || status === "LoadingMore" ? (
          <button
            className="secondary-button load-more"
            type="button"
            disabled={status === "LoadingMore"}
            onClick={() => loadMore(25)}
          >
            {status === "LoadingMore" ? "Loading..." : "Load more"}
          </button>
        ) : null}
      </section>
      )}
    </main>
  );
}

export function TimelineManager({
  project,
  onBack,
}: {
  project: Doc<"projects">;
  onBack: () => void;
}) {
  const convex = useConvex();
  const [newTimelineName, setNewTimelineName] = useState("");
  const [timelineNames, setTimelineNames] = useState<Record<string, string>>({});
  const [openTimeline, setOpenTimeline] = useState<Doc<"timelines"> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const { results, status, loadMore } = usePaginatedQuery(
    api.timelines.list,
    { projectId: project._id },
    { initialNumItems: 25 },
  );
  const createTimeline = useMutation(api.timelines.create);
  const renameTimeline = useMutation(api.timelines.rename);
  const removeTimeline = useMutation(api.timelines.remove);

  async function runAction(action: () => Promise<unknown>, onSuccess?: () => void) {
    setError(null);
    setPending(true);
    try {
      await action();
      onSuccess?.();
    } catch (cause) {
      console.error("Timeline request failed:", cause);
      setError(
        cause instanceof Error
          ? cause.message
          : "We couldn't complete the request. Please try again.",
      );
    } finally {
      setPending(false);
    }
  }

  if (openTimeline) {
    return (
      <section
        className="panel workspace-panel"
        aria-labelledby="timelines-heading"
      >
        <MomentManager
          project={project}
          timeline={openTimeline}
          onBack={() => setOpenTimeline(null)}
        />
      </section>
    );
  }

  return (
    <section className="panel workspace-panel" aria-labelledby="timelines-heading">
      <div className="section-heading timeline-heading">
        <div>
          <button
            className="secondary-button back-button"
            type="button"
            disabled={pending}
            onClick={onBack}
          >
            Back to projects
          </button>
          <h2 id="timelines-heading">{project.name}</h2>
          <p className="muted">Manage the timelines in this project.</p>
          <button
            className="secondary-button"
            type="button"
            disabled={pending}
            onClick={() => {
              void runAction(async () => {
                const json = await convex.query(
                  api.projects.exportArchive,
                  { projectId: project._id },
                );
                downloadProjectArchive(project.name, json);
              });
            }}
          >
            Export project JSON
          </button>
        </div>
      </div>
      <form
        className="create-project"
        onSubmit={(event) => {
          event.preventDefault();
          void runAction(
            () =>
              createTimeline({
                projectId: project._id,
                name: newTimelineName,
              }),
            () => setNewTimelineName(""),
          );
        }}
      >
        <label className="visually-hidden" htmlFor="new-timeline-name">
          Timeline name
        </label>
        <input
          id="new-timeline-name"
          name="timelineName"
          type="text"
          value={newTimelineName}
          onChange={(event) => setNewTimelineName(event.target.value)}
          placeholder="Name a new timeline"
          maxLength={100}
          required
          disabled={pending}
        />
        <button className="primary-button" type="submit" disabled={pending}>
          Create timeline
        </button>
      </form>
      {error ? (
        <p className="error-message" role="alert">
          {error}
        </p>
      ) : null}
      <ul className="project-list" aria-live="polite">
        {status === "LoadingFirstPage" ? (
          <li className="empty-state">Loading timelines...</li>
        ) : results.length === 0 ? (
          <li className="empty-state">No timelines yet. Create one to begin.</li>
        ) : (
          results.map((timeline) => {
            const timelineName = timelineNames[timeline._id] ?? timeline.name;
            const inputId = `timeline-name-${timeline._id}`;
            return (
              <li className="project-item" key={timeline._id}>
                <form
                  className="project-row timeline-row"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void runAction(
                      () =>
                        renameTimeline({
                          timelineId: timeline._id,
                          name: timelineName,
                        }),
                      () => {
                        setTimelineNames((current) => {
                          const next = { ...current };
                          delete next[timeline._id];
                          return next;
                        });
                      },
                    );
                  }}
                >
                  <label className="visually-hidden" htmlFor={inputId}>
                    Rename {timeline.name}
                  </label>
                  <input
                    id={inputId}
                    name="timelineName"
                    type="text"
                    value={timelineName}
                    onChange={(event) => {
                      setTimelineNames((current) => ({
                        ...current,
                        [timeline._id]: event.target.value,
                      }));
                    }}
                    maxLength={100}
                    required
                    disabled={pending}
                  />
                  <button
                    className="secondary-button"
                    type="submit"
                    aria-label={`Rename ${timeline.name}`}
                    disabled={pending}
                  >
                    Rename
                  </button>
                  <button
                    className="secondary-button"
                    type="button"
                    aria-label={`Open ${timeline.name}`}
                    disabled={pending}
                    onClick={() => setOpenTimeline(timeline)}
                  >
                    Open
                  </button>
                  <button
                    className="danger-button"
                    type="button"
                    aria-label={`Delete ${timeline.name}`}
                    disabled={pending}
                    onClick={() => {
                      void runAction(() =>
                        removeTimeline({ timelineId: timeline._id }),
                      );
                    }}
                  >
                    Delete
                  </button>
                </form>
              </li>
            );
          })
        )}
      </ul>
      {status === "CanLoadMore" || status === "LoadingMore" ? (
        <button
          className="secondary-button load-more"
          type="button"
          disabled={status === "LoadingMore"}
          onClick={() => loadMore(25)}
        >
          {status === "LoadingMore" ? "Loading..." : "Load more"}
        </button>
      ) : null}
    </section>
  );
}

export function MomentManager({
  project,
  timeline,
  onBack,
}: {
  project: Doc<"projects">;
  timeline: Doc<"timelines">;
  onBack: () => void;
}) {
  const [newMomentName, setNewMomentName] = useState("");
  const [newMomentDate, setNewMomentDate] = useState("");
  const [momentNames, setMomentNames] = useState<Record<string, string>>({});
  const [momentDates, setMomentDates] = useState<Record<string, string>>({});
  const [selectedEntityId, setSelectedEntityId] = useState("");
  const [selectedRelationship, setSelectedRelationship] = useState<RelationshipSelection | null>(null);
  const [subjectEntityId, setSubjectEntityId] = useState("");
  const [referenceEntityId, setReferenceEntityId] = useState("");
  const [relation, setRelation] = useState<MomentRelation>("before");
  const [constraintRelations, setConstraintRelations] = useState<
    Record<string, MomentRelation>
  >({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const { results, status, loadMore } = usePaginatedQuery(
    api.moments.list,
    { projectId: project._id, timelineId: timeline._id },
    { initialNumItems: 25 },
  );
  const {
    results: constraintResults,
    status: constraintStatus,
    loadMore: loadMoreConstraints,
  } = usePaginatedQuery(
    api.momentConstraints.list,
    { projectId: project._id, timelineId: timeline._id },
    { initialNumItems: 25 },
  );
  const {
    results: durations,
    status: durationStatus,
    loadMore: loadMoreDurations,
  } = usePaginatedQuery(
    api.durations.list,
    { projectId: project._id, timelineId: timeline._id },
    { initialNumItems: 25 },
  );
  const {
    results: durationConstraints,
    status: durationConstraintStatus,
    loadMore: loadMoreDurationConstraints,
  } = usePaginatedQuery(
    api.durations.listConstraints,
    { projectId: project._id, timelineId: timeline._id },
    { initialNumItems: 25 },
  );
  const createMoment = useMutation(api.moments.create);
  const updateMoment = useMutation(api.moments.update);
  const renameMoment = useMutation(api.moments.rename);
  const removeMoment = useMutation(api.moments.remove);
  const createConstraint = useMutation(api.momentConstraints.create);
  const updateConstraint = useMutation(api.momentConstraints.update);
  const removeConstraint = useMutation(api.momentConstraints.remove);
  const orderedMoments = useMemo(
    () =>
      [...results].sort((left, right) => {
        const leftDate = authoredExactDate(left);
        const rightDate = authoredExactDate(right);
        return leftDate === undefined ? (rightDate === undefined ? 0 : 1)
          : rightDate === undefined ? -1 : compareIsoDates(leftDate, rightDate);
      }),
    [results],
  );
  const orderedConstraints = useMemo(
    () => [...constraintResults],
    [constraintResults],
  );
  const momentByEntityId = useMemo(
    () => new Map(orderedMoments.map((moment) => [moment.entityId, moment])),
    [orderedMoments],
  );
  const activeEntityId = momentByEntityId.has(selectedEntityId)
    ? selectedEntityId
    : (orderedMoments[0]?.entityId ?? "");
  const activeMoment = momentByEntityId.get(activeEntityId);
  const selectedOrder = selectedRelationship?.kind === "order"
    ? orderedConstraints.find((order) => order._id === selectedRelationship.id) : undefined;
  const selectedDuration = selectedRelationship?.kind === "duration"
    ? durationConstraints.find((edge) => edge._id === selectedRelationship.id) : undefined;
  const bounds = referenceBounds(orderedMoments);
  const selectedBound = selectedRelationship?.kind === "bound"
    ? bounds.find(({ moment, specification, side }) =>
      moment._id === selectedRelationship.momentId &&
      specification.id === selectedRelationship.assertionId && side === selectedRelationship.side)
    : undefined;
  const relationshipEndpoints = selectedOrder
    ? [{ id: selectedOrder.subjectEntityId, role: "Subject" },
      { id: selectedOrder.referenceEntityId, role: "Reference" }]
    : selectedDuration
      ? [{ id: selectedDuration.startEntityId, role: "Start" },
        { id: selectedDuration.endEntityId, role: "End" }]
      : selectedBound
        ? [{ id: selectedBound.moment.entityId, role: "Bound owner" },
          { id: selectedBound.endpoint.reference.id, role: "Referenced Moment" }]
        : [];
  const relationshipKey = (selection: RelationshipSelection) =>
    JSON.stringify(selection.kind === "bound"
      ? [selection.kind, selection.momentId, selection.assertionId, selection.side]
      : [selection.kind, selection.id]);
  const endpointLabel = (id: string) => {
    const moment = momentByEntityId.get(id);
    return moment ? entityDisplayName(moment, orderedMoments)
      : `Moment ${status === "Exhausted" ? "missing" : "not loaded (or missing)"} (${id})`;
  };
  const durationByEntityId = new Map(durations.map((duration) => [duration.entityId, duration]));
  const relationshipOptions: { selection: RelationshipSelection; label: string }[] = [
    ...orderedConstraints.map((order) => ({
      selection: { kind: "order" as const, id: order._id },
      label: `Order: ${endpointLabel(order.subjectEntityId)} ${momentRelationLabels[order.relation]} ${endpointLabel(order.referenceEntityId)}`,
    })),
    ...durationConstraints.map((edge) => {
      const duration = durationByEntityId.get(edge.durationEntityId);
      return {
        selection: { kind: "duration" as const, id: edge._id },
        label: `Duration: ${endpointLabel(edge.startEntityId)} → ${endpointLabel(edge.endEntityId)} (${
          duration ? entityDisplayName(duration, durations)
            : `Duration ${durationStatus === "Exhausted" ? "missing" : "not loaded (or missing)"} (${edge.durationEntityId})`
        })`,
      };
    }),
    ...bounds.map(({ moment, specification, side, endpoint }) => ({
      selection: { kind: "bound" as const, momentId: moment._id, assertionId: specification.id, side },
      label: `${side === "minimum" ? "Minimum" : "Maximum"} bound: ${endpointLabel(moment.entityId)} ${
        side === "minimum" ? (endpoint.inclusive ? "is on or after" : "is after")
          : (endpoint.inclusive ? "is on or before" : "is before")
      } ${endpointLabel(endpoint.reference.id)}`,
    })),
  ];
  const labelCounts = new Map<string, number>();
  const selectableRelationships = relationshipOptions.map((option) => {
    const count = (labelCounts.get(option.label) ?? 0) + 1;
    labelCounts.set(option.label, count);
    return { ...option, label: count === 1 ? option.label : `${option.label} (${count})` };
  });
  const selectedRelationshipKey = selectedRelationship === null ? "" : relationshipKey(selectedRelationship);
  const selectedRelationshipIsLoaded = selectableRelationships.some(({ selection }) =>
    relationshipKey(selection) === selectedRelationshipKey);
  const selectedSubjectEntityId = momentByEntityId.has(subjectEntityId)
    ? subjectEntityId
    : activeEntityId;
  const selectedReferenceEntityId = momentByEntityId.has(referenceEntityId)
    ? referenceEntityId
    : (orderedMoments[1]?.entityId ??
      orderedMoments[0]?.entityId ??
      "");
  const modelIsComplete =
    status === "Exhausted" && constraintStatus === "Exhausted";
  const projection = useMemo(() => {
    if (!modelIsComplete || durationStatus !== "Exhausted" ||
      durationConstraintStatus !== "Exhausted") return null;
    return projectTimeline(orderedMoments, orderedConstraints, durations, durationConstraints);
  }, [modelIsComplete, durationStatus, durationConstraintStatus, orderedMoments,
    orderedConstraints, durations, durationConstraints]);
  const modelAnalysis = useMemo(() => {
    if (!modelIsComplete) {
      return null;
    }
    return analyzeMomentModel(
      new Map<EntityId, MomentEntity<string>>(
        orderedMoments.map((moment) => {
          const id = parseEntityId(moment.entityId);
          const entity: MomentEntity<string> = {
            id,
            kind: "moment",
            name: moment.name,
            specifications: authoredMomentSpecifications(moment),
          };
          return [id, entity] as const;
        }),
      ),
      orderedConstraints.map(
        (constraint): MomentConstraint => ({
          id: parseEntityId(constraint.constraintId),
          subject: {
            id: parseEntityId(constraint.subjectEntityId),
            kind: "moment",
          },
          relation: constraint.relation,
          reference: {
            id: parseEntityId(constraint.referenceEntityId),
            kind: "moment",
          },
          provenance: constraint.provenance,
        }),
      ),
      compareIsoDates,
    );
  }, [modelIsComplete, orderedConstraints, orderedMoments]);

  async function runAction(action: () => Promise<unknown>, onSuccess?: () => void) {
    setError(null);
    setPending(true);
    try {
      await action();
      onSuccess?.();
    } catch (cause) {
      console.error("Moment request failed:", cause);
      setError(
        cause instanceof Error
          ? cause.message
          : "We couldn't complete the request. Please try again.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <div className="section-heading timeline-heading">
        <button
          className="secondary-button back-button"
          type="button"
          disabled={pending}
          onClick={onBack}
        >
          Back to timelines
        </button>
        <p className="eyebrow">{project.name}</p>
        <h2 id="timelines-heading">{timeline.name}</h2>
        <p className="muted">
          Add date-only Moments, or leave the date blank when it is unresolved.
        </p>
      </div>
      <form
        className="create-moment"
        onSubmit={(event) => {
          event.preventDefault();
          void runAction(
            () =>
              createMoment({
                projectId: project._id,
                timelineId: timeline._id,
                name: newMomentName,
                ...(newMomentDate === "" ? {} : { date: newMomentDate }),
              }),
            () => {
              setNewMomentName("");
              setNewMomentDate("");
            },
          );
        }}
      >
        <label className="field">
          <span>Moment label</span>
          <input
            name="momentName"
            type="text"
            value={newMomentName}
            onChange={(event) => setNewMomentName(event.target.value)}
            placeholder="Name a moment"
            maxLength={100}
            required
            disabled={pending}
          />
        </label>
        <label className="field">
          <span>Exact date (optional)</span>
          <input
            name="momentDate"
            type="date"
            value={newMomentDate}
            onChange={(event) => setNewMomentDate(event.target.value)}
            disabled={pending}
          />
        </label>
        <button className="primary-button" type="submit" disabled={pending}>
          Create moment
        </button>
      </form>
      {error ? (
        <p className="error-message" role="alert">
          {error}
        </p>
      ) : null}
      <section
        className="timeline-visualization"
        aria-labelledby="visual-timeline-heading"
      >
        <div className="section-heading">
          <h3 id="visual-timeline-heading">Timeline</h3>
          <p className="muted">
            Authored exact dates are ordered first; other Moments follow.
            Spacing is for readability, not elapsed-time scale.
          </p>
          <p className="muted" role="status">
            {projection === null
              ? "Calculated timeline unavailable until all Moment, relationship, Duration, and Duration relationship pages are loaded."
              : projection.status === "consistent"
                ? "Calculated timeline uses all loaded assertions."
                : projection.status === "unresolved"
                  ? "Analysis is unresolved; calculated results are conditional."
                  : "Analysis is contradictory; calculated results are conditional."}
          </p>
          {activeMoment === undefined ? null : (
            <p>Selected Moment: {activeMoment.name}
              <EditRelationshipLink target={relationshipTarget("moment", activeMoment._id)}
                label={`Edit selected Moment ${activeMoment.name}`} />
            </p>
          )}
          <label className="field">
            <span>Timeline relationship</span>
            <select value={selectedRelationshipKey}
              onChange={(event) => {
                if (event.target.value === "") {
                  setSelectedRelationship(null);
                  return;
                }
                const selected = selectableRelationships.find(({ selection }) =>
                  relationshipKey(selection) === event.target.value);
                if (selected === undefined) throw new Error("Selected relationship is not loaded.");
                setSelectedRelationship(selected.selection);
              }}>
              <option value="">No relationship selected</option>
              {selectedRelationship !== null && !selectedRelationshipIsLoaded ? (
                <option value={selectedRelationshipKey}>Selected relationship unavailable</option>
              ) : null}
              {selectableRelationships.map(({ selection, label }) => (
                <option key={relationshipKey(selection)} value={relationshipKey(selection)}>{label}</option>
              ))}
            </select>
          </label>
          {status !== "Exhausted" || constraintStatus !== "Exhausted" || durationConstraintStatus !== "Exhausted" ? (
            <p className="muted">Only loaded relationships are available to select.</p>
          ) : null}
          {selectedRelationship ? (
            <div role="status" className="relationship-selection-summary">
              {selectedBound && selectedRelationship.kind === "bound" ? (
                <>
                  <p>Selected {selectedRelationship.side} bound.</p>
                  <p>{relationshipEndpoints.map(({ id, role }) => `${role}: ${endpointLabel(id)}`).join("; ")}.</p>
                </>
              ) : selectedOrder || selectedDuration ? (
                <>
                  <p>Selected {selectedOrder ? "Moment" : "Duration"} relationship.</p>
                  <p>{relationshipEndpoints.map(({ id, role }) => `${role}: ${endpointLabel(id)}`).join("; ")}.</p>
                </>
              ) : selectedRelationship.kind === "bound" ? (
                <p>Selected {selectedRelationship.side} bound (Moment record {selectedRelationship.momentId},
                  {" "}assertion {selectedRelationship.assertionId}) is{" "}
                  {orderedMoments.some((moment) => moment._id === selectedRelationship.momentId)
                    ? "missing or no longer a Moment-reference bound"
                    : status === "Exhausted" ? "missing" : "not loaded (or missing)"}.
                  {" "}No endpoints are highlighted.</p>
              ) : (
                <p>Selected {selectedRelationship.kind === "order" ? "Moment" : "Duration"} relationship
                  {" "}(record {selectedRelationship.id}) is{" "}
                  {(selectedRelationship.kind === "order" ? constraintStatus : durationConstraintStatus) === "Exhausted"
                    ? "missing" : "not loaded (or missing)"}. No endpoints are highlighted.</p>
              )}
            </div>
          ) : null}
          {durationStatus === "CanLoadMore" || durationStatus === "LoadingMore" ? (
            <button type="button" className="secondary-button"
              disabled={durationStatus === "LoadingMore"}
              onClick={() => loadMoreDurations(25)}>
              {durationStatus === "LoadingMore" ? "Loading Durations..." : "Load more Durations for timeline"}
            </button>
          ) : null}
          {durationConstraintStatus === "CanLoadMore" || durationConstraintStatus === "LoadingMore" ? (
            <button type="button" className="secondary-button"
              disabled={durationConstraintStatus === "LoadingMore"}
              onClick={() => loadMoreDurationConstraints(25)}>
              {durationConstraintStatus === "LoadingMore"
                ? "Loading Duration relationships..." : "Load more Duration relationships for timeline"}
            </button>
          ) : null}
        </div>
        {orderedMoments.length === 0 && status !== "Exhausted" ? (
          <p className="empty-state">Loading timeline moments...</p>
        ) : orderedMoments.length === 0 ? (
          <p className="empty-state">Add Moments to see the timeline.</p>
        ) : (
          <ol
            className="timeline-rail"
            aria-label="Moments ordered by authored date"
          >
            {orderedMoments.map((moment) => {
              const date = authoredExactDate(moment);
              const resolution = projection?.moments.get(moment.entityId);
              const resolvedDate = resolution?.date ?? date;
              const statusLabel = momentResolutionStatusLabel(resolution) ??
                (date === undefined ? undefined : "Specified");
              const roles = relationshipEndpoints.filter(({ id }) => id === moment.entityId)
                .map(({ role }) => role);
              const descriptions = [
                ...(projection?.labels.has(moment.entityId) ? [`projection-${moment._id}`] : []),
                ...(roles.length ? [`relationship-endpoint-${moment._id}`] : []),
              ];
              return (
              <li key={moment.entityId}>
                <button
                  className={`timeline-marker${roles.length ? " timeline-marker-related" : ""}`}
                  type="button"
                  aria-label={`Select ${moment.name}, ${momentResolutionLabel(moment, resolution)}`}
                  aria-describedby={descriptions.length ? descriptions.join(" ") : undefined}
                  aria-pressed={moment.entityId === activeEntityId}
                  onClick={() => setSelectedEntityId(moment.entityId)}
                >
                  {statusLabel === undefined
                    ? <span>{momentDateLabel(moment)}</span>
                    : <span>{statusLabel}</span>}
                  {resolvedDate === undefined
                    ? null
                    : <time dateTime={resolvedDate}>{resolvedDate}</time>}
                  <span>{moment.name}</span>
                  {roles.length ? (
                    <span id={`relationship-endpoint-${moment._id}`} className="relationship-endpoint-label">
                      Selected relationship: {roles.join(" and ")} endpoint
                    </span>
                  ) : null}
                  {projection?.labels.has(moment.entityId) ? (
                    <span id={`projection-${moment._id}`}>
                      {projection.labels.get(moment.entityId)}
                    </span>
                  ) : null}
                </button>
              </li>
              );
            })}
          </ol>
        )}
      </section>
      <ConstraintMap
        moments={orderedMoments}
        orders={orderedConstraints}
        durations={durations}
        durationConstraints={durationConstraints}
        momentStatus={status}
        orderStatus={constraintStatus}
        durationStatus={durationStatus}
        durationConstraintStatus={durationConstraintStatus}
        selectedEntityId={activeEntityId}
        onSelectMoment={setSelectedEntityId}
        selectedRelationship={selectedRelationship}
        onSelectRelationship={setSelectedRelationship}
      />
      <details className="workspace-group">
      <summary><h3>Moments ({orderedMoments.length}{status === "Exhausted" ? "" : " loaded"})</h3></summary>
      <ol className="project-list moment-list" aria-live="polite">
        {status === "LoadingFirstPage" && orderedMoments.length === 0 ? (
          <li className="empty-state">Loading moments...</li>
        ) : orderedMoments.length === 0 ? (
          <li className="empty-state">No moments yet. Add the first date.</li>
        ) : (
          orderedMoments.map((moment) => {
            const momentName = momentNames[moment._id] ?? moment.name;
            const authoredDate = authoredExactDate(moment);
            const resolution = projection?.moments.get(moment.entityId);
            const resolvedDate = resolution?.date ?? authoredDate;
            const statusLabel = momentResolutionStatusLabel(resolution) ??
              (authoredDate === undefined ? undefined : "Specified");
            const momentDate = momentDates[moment._id] ?? authoredDate ?? "";
            const complex = moment.specifications !== undefined &&
              (moment.specifications.length !== 1 || moment.specifications[0]?.kind === "bounded");
            const specifications = moment.specifications ??
              (moment.assertionId !== undefined && moment.date !== undefined
                ? [{
                  kind: "exact" as const,
                  id: moment.assertionId,
                  value: moment.date,
                  provenance: {
                    kind: "authored" as const,
                    ...(moment.provenanceSource === undefined ? {} : { source: moment.provenanceSource }),
                  },
                }]
                : []);
            const nameId = `moment-name-${moment._id}`;
            const dateId = `moment-date-${moment._id}`;
            return (
              <li
                className={`project-item ${
                  moment.entityId === activeEntityId ? "moment-item-selected" : ""
                }`}
                key={moment._id}
              >
                <form
                  className="moment-row"
                  id={relationshipTarget("moment", moment._id)}
                  tabIndex={-1}
                  aria-label={`Edit Moment ${moment.name}`}
                  onSubmit={(event) => {
                    event.preventDefault();
                    void runAction(
                      () => complex
                        ? renameMoment({
                          projectId: project._id,
                          timelineId: timeline._id,
                          momentId: moment._id,
                          name: momentName,
                        })
                        : updateMoment({
                          projectId: project._id,
                          timelineId: timeline._id,
                          momentId: moment._id,
                          name: momentName,
                          ...(momentDate === "" ? {} : { date: momentDate }),
                        }),
                      () => {
                        setMomentNames((current) => {
                          const next = { ...current };
                          delete next[moment._id];
                          return next;
                        });
                        setMomentDates((current) => {
                          const next = { ...current };
                          delete next[moment._id];
                          return next;
                        });
                      },
                    );
                  }}
                >
                  <div className="moment-summary">
                    <button
                      className="entity-select moment-label"
                      type="button"
                      aria-pressed={moment.entityId === activeEntityId}
                      onClick={() => setSelectedEntityId(moment.entityId)}
                    >
                      {moment.name}
                    </button>
                    {statusLabel === undefined
                      ? <span>{momentDateLabel(moment)}</span>
                      : <span>{statusLabel}</span>}
                    {resolvedDate === undefined
                      ? null
                      : <time dateTime={resolvedDate}>{resolvedDate}</time>}
                    {projection?.labels.has(moment.entityId) ? (
                      <span>{projection.labels.get(moment.entityId)}</span>
                    ) : null}
                  </div>
                  <label className="visually-hidden" htmlFor={nameId}>
                    Edit label for {moment.name}
                  </label>
                  <input
                    id={nameId}
                    name="momentName"
                    type="text"
                    value={momentName}
                    onChange={(event) =>
                      setMomentNames((current) => ({
                        ...current,
                        [moment._id]: event.target.value,
                      }))
                    }
                    maxLength={100}
                    required
                    disabled={pending}
                  />
                  <label className="visually-hidden" htmlFor={dateId}>
                    Edit exact date for {moment.name}
                  </label>
                  <input
                    id={dateId}
                    name="momentDate"
                    type="date"
                    value={momentDate}
                    onChange={(event) =>
                      setMomentDates((current) => ({
                        ...current,
                        [moment._id]: event.target.value,
                      }))
                    }
                    disabled={pending || complex}
                  />
                  <button
                    className="secondary-button"
                    type="submit"
                    aria-label={`Update ${moment.name}`}
                    disabled={pending}
                  >
                    Update
                  </button>
                  <button
                    className="danger-button"
                    type="button"
                    aria-label={`Delete ${moment.name}`}
                    disabled={pending}
                    onClick={() => {
                      void runAction(() =>
                        removeMoment({
                          projectId: project._id,
                          timelineId: timeline._id,
                          momentId: moment._id,
                        }),
                      );
                    }}
                  >
                    Delete
                  </button>
                </form>
                {specifications.length > 0 ? (
                  <ul aria-label={`Assertions for ${moment.name}`}>
                    {specifications.map((specification, index) => (
                      <BoundEditor key={specification.id} project={project} timeline={timeline}
                        moment={moment} specification={specification} index={index}
                        moments={orderedMoments} momentStatus={status}
                        momentResolutions={projection?.moments}
                        pending={pending} setPending={setPending} />
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })
        )}
      </ol>
      {status === "CanLoadMore" || status === "LoadingMore" ? (
        <button
          className="secondary-button load-more"
          type="button"
          disabled={status === "LoadingMore"}
          onClick={() => loadMore(25)}
        >
          {status === "LoadingMore" ? "Loading..." : "Load more moments"}
        </button>
      ) : null}
      </details>
      <section
        className="relationship-panel"
        aria-labelledby="relationships-heading"
      >
        <details className="workspace-group">
        <summary><h3 id="relationships-heading">Moment relationships ({orderedConstraints.length}{constraintStatus === "Exhausted" ? "" : " loaded"})</h3></summary>
        <div className="section-heading">
          <p className="muted">
            State how two Moments compare in this timeline. These relationships
            express order only, not elapsed time.
          </p>
        </div>
        {orderedMoments.length === 0 ? (
          <p className="empty-state">
            Create a Moment before adding a relationship.
          </p>
        ) : (
          <form
            className="create-constraint"
            onSubmit={(event) => {
              event.preventDefault();
              void runAction(() =>
                createConstraint({
                  projectId: project._id,
                  timelineId: timeline._id,
                  subjectEntityId: selectedSubjectEntityId,
                  relation,
                  referenceEntityId: selectedReferenceEntityId,
                }),
              );
            }}
          >
            <label className="field">
              <span>Subject Moment</span>
              <select
                value={selectedSubjectEntityId}
                onChange={(event) => {
                  setSubjectEntityId(event.target.value);
                  setSelectedEntityId(event.target.value);
                }}
                required
                disabled={pending}
              >
                {orderedMoments.map((moment) => (
                  <option key={moment.entityId} value={moment.entityId}>
                    {moment.name} ({momentResolutionLabel(moment, projection?.moments.get(moment.entityId))})
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Relationship</span>
              <select
                value={relation}
                onChange={(event) => {
                  const selected = momentRelations.find(
                    (value) => value === event.target.value,
                  );
                  if (selected !== undefined) {
                    setRelation(selected);
                  }
                }}
                disabled={pending}
              >
                {momentRelations.map((value) => (
                  <option key={value} value={value}>
                    {momentRelationLabels[value]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Reference Moment</span>
              <select
                value={selectedReferenceEntityId}
                onChange={(event) => {
                  setReferenceEntityId(event.target.value);
                  setSelectedEntityId(event.target.value);
                }}
                required
                disabled={pending}
              >
                {orderedMoments.map((moment) => (
                  <option key={moment.entityId} value={moment.entityId}>
                    {moment.name} ({momentResolutionLabel(moment, projection?.moments.get(moment.entityId))})
                  </option>
                ))}
              </select>
            </label>
            <button className="primary-button" type="submit" disabled={pending}>
              Add relationship
            </button>
          </form>
        )}
        {constraintStatus === "LoadingFirstPage" && orderedConstraints.length === 0 ? (
          <p className="empty-state">Loading relationships...</p>
        ) : orderedConstraints.length === 0 ? (
          <p className="empty-state">No relationships yet.</p>
        ) : (
          <ul className="project-list constraint-list" aria-live="polite">
            {orderedConstraints.map((constraint) => {
              const subject = momentByEntityId.get(constraint.subjectEntityId);
              const reference = momentByEntityId.get(
                constraint.referenceEntityId,
              );
              const unloadedLabel =
                status === "Exhausted" ? "Missing Moment" : "Moment not loaded";
              const subjectName = subject?.name ?? unloadedLabel;
              const referenceName = reference?.name ?? unloadedLabel;
              const constraintRelation =
                constraintRelations[constraint.constraintId] ??
                constraint.relation;
              const relationId = `constraint-relation-${constraint.constraintId}`;
              return (
                <li
                  className={`project-item ${
                    constraint.subjectEntityId === activeEntityId ||
                    constraint.referenceEntityId === activeEntityId
                      ? "constraint-item-selected"
                      : ""
                  }`}
                  key={constraint.constraintId}
                >
                  <form
                    className="constraint-row"
                    id={relationshipTarget("order", constraint._id)}
                    tabIndex={-1}
                    aria-label={`Edit Moment relationship ${constraint.constraintId}`}
                    onSubmit={(event) => {
                      event.preventDefault();
                      void runAction(
                        () =>
                          updateConstraint({
                            projectId: project._id,
                            timelineId: timeline._id,
                            constraintId: constraint.constraintId,
                            subjectEntityId: constraint.subjectEntityId,
                            relation: constraintRelation,
                            referenceEntityId: constraint.referenceEntityId,
                          }),
                        () => {
                          setConstraintRelations((current) => {
                            const next = { ...current };
                            delete next[constraint.constraintId];
                            return next;
                          });
                        },
                      );
                    }}
                  >
                    <p className="constraint-summary">
                      <button
                        className="entity-select"
                        type="button"
                        aria-pressed={
                          constraint.subjectEntityId === activeEntityId
                        }
                        onClick={() =>
                          setSelectedEntityId(constraint.subjectEntityId)
                        }
                      >
                        {subjectName}
                      </button>{" "}
                      {momentRelationLabels[constraintRelation]}{" "}
                      <button
                        className="entity-select"
                        type="button"
                        aria-pressed={
                          constraint.referenceEntityId === activeEntityId
                        }
                        onClick={() =>
                          setSelectedEntityId(constraint.referenceEntityId)
                        }
                      >
                        {referenceName}
                      </button>
                    </p>
                    <label
                      className="visually-hidden"
                      htmlFor={relationId}
                    >
                      Edit relationship between {subjectName} and{" "}
                      {referenceName}
                    </label>
                    <select
                      id={relationId}
                      value={constraintRelation}
                      onChange={(event) => {
                        const selected = momentRelations.find(
                          (value) => value === event.target.value,
                        );
                        if (selected !== undefined) {
                          setConstraintRelations((current) => ({
                            ...current,
                            [constraint.constraintId]: selected,
                          }));
                        }
                      }}
                      disabled={pending}
                    >
                      {momentRelations.map((value) => (
                        <option key={value} value={value}>
                          {momentRelationLabels[value]}
                        </option>
                      ))}
                    </select>
                    <button
                      className="secondary-button"
                      type="submit"
                      aria-label={`Update relationship between ${subjectName} and ${referenceName}`}
                      disabled={pending}
                    >
                      Update
                    </button>
                    <button
                      className="danger-button"
                      type="button"
                      aria-label={`Delete relationship between ${subjectName} and ${referenceName}`}
                      disabled={pending}
                      onClick={() => {
                        void runAction(() =>
                          removeConstraint({
                            projectId: project._id,
                            timelineId: timeline._id,
                            constraintId: constraint.constraintId,
                          }),
                        );
                      }}
                    >
                      Delete
                    </button>
                  </form>
                </li>
              );
            })}
          </ul>
        )}
        {constraintStatus === "CanLoadMore" ||
        constraintStatus === "LoadingMore" ? (
          <button
            className="secondary-button load-more"
            type="button"
            disabled={constraintStatus === "LoadingMore"}
            onClick={() => loadMoreConstraints(25)}
          >
            {constraintStatus === "LoadingMore"
              ? "Loading..."
              : "Load more relationships"}
          </button>
        ) : null}
        </details>
      </section>
      <DurationManager
        project={project}
        timeline={timeline}
        moments={orderedMoments}
        momentResolutions={projection?.moments}
        momentStatus={status}
        durationPage={{ results: durations, status: durationStatus, loadMore: loadMoreDurations }}
        constraintPage={{ results: durationConstraints, status: durationConstraintStatus, loadMore: loadMoreDurationConstraints }}
      />
      <section className="analysis-panel" aria-labelledby="analysis-heading">
        <h3 id="analysis-heading">Order-only constraint analysis</h3>
        {modelAnalysis === null ? (
          <p className="muted" role="status">
            Load all moments and order-only relationships to calculate
            order-only diagnostics.
          </p>
        ) : (
          <>
            <p className={`analysis-status analysis-${modelAnalysis.status}`} role="status">
              {modelAnalysis.status === "consistent"
                ? "All order-only relationships are consistent with the exact dates."
                : modelAnalysis.status === "unresolved"
                  ? "Some order-only relationships or references remain unresolved."
                  : "The order-only temporal assertions are contradictory."}
            </p>
            <ul className="analysis-details">
              {modelAnalysis.relationConsistency.kind === "contradiction"
                ? modelAnalysis.relationConsistency.conflicts.map(
                    (conflict, index) => (
                      <li key={`cycle-${String(index)}`}>
                        Strict ordering cycle:{" "}
                        {conflict.moments
                          .map(
                            (moment) =>
                              momentByEntityId.get(moment.id)?.name ??
                              "Missing Moment",
                          )
                          .join(" -> ")}
                      </li>
                    ),
                  )
                : null}
              {modelAnalysis.exactRelationAnalysis.kind === "contradiction"
                ? modelAnalysis.exactRelationAnalysis.conflicts.map(
                    (conflict) => (
                      <li key={conflict.constraintId}>
                        {momentByEntityId.get(conflict.subject.id)?.name ??
                          "Missing Moment"}{" "}
                        {momentRelationLabels[conflict.relation]}{" "}
                        {momentByEntityId.get(conflict.reference.id)?.name ??
                          "Missing Moment"}{" "}
                        ({conflict.subjectValue} vs. {conflict.referenceValue})
                      </li>
                    ),
                  )
                : null}
              {modelAnalysis.rangePropagation.kind === "contradiction"
                ? modelAnalysis.rangePropagation.conflicts.map((conflict) => (
                    <li key={conflict.moment.id}>
                      No feasible date range remains for{" "}
                      {momentByEntityId.get(conflict.moment.id)?.name ??
                        "Missing Moment"}.
                    </li>
                  ))
                : null}
              {modelAnalysis.missingReferences.map((reference) => (
                <li key={reference.id}>
                  Missing Moment reference: {reference.id}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

function compareIsoDates(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function downloadProjectArchive(projectName: string, json: string): void {
  const safeName =
    projectName
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "project";
  const url = URL.createObjectURL(
    new Blob([json], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `${safeName}.temporize.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function authErrorMessage(userError: UsernamePasswordError) {
  switch (userError.error) {
    case "USERNAME_TAKEN":
      return "That username is already taken.";
    case "USERNAME_TOO_SHORT":
      return `Username must be at least ${userError.minimumLength} characters.`;
    case "USERNAME_TOO_LONG":
      return `Username must be at most ${userError.maximumLength} characters.`;
    case "USERNAME_HAS_SURROUNDING_WHITESPACE":
      return "Username cannot start or end with whitespace.";
    case "USERNAME_HAS_INVALID_CHARACTERS":
      return "Username contains characters that are not allowed.";
    case "PASSWORD_TOO_SHORT":
      return `Password must be at least ${userError.minimumLength} characters.`;
    case "PASSWORD_TOO_LONG":
      return `Password must be at most ${userError.maximumLength} characters.`;
    case "PASSWORD_HAS_SURROUNDING_WHITESPACE":
      return "Password cannot start or end with whitespace.";
    case "PASSWORD_TOO_COMMON":
      return "Choose a less common password.";
    case "USER_NOT_FOUND":
      return "No account exists with that username.";
    case "INVALID_CREDENTIALS":
      return "Incorrect username or password.";
    case "RATE_LIMITED":
      return `Too many attempts. Try again in ${Math.ceil(userError.retryAfterMs / 1000)} seconds.`;
    case "OTHER_ERROR":
      console.error("Authentication failed:", userError.cause);
      return "Something went wrong. Please try again.";
    default:
      userError satisfies never;
      return "Something went wrong. Please try again.";
  }
}
