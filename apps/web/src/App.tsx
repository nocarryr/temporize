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
  useMutation,
  usePaginatedQuery,
} from "convex/react";
import { useState, type FormEvent } from "react";
import { api } from "../../../convex/_generated/api";
import type { Doc } from "../../../convex/_generated/dataModel";
import "./App.css";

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
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const { results, status, loadMore } = usePaginatedQuery(
    api.moments.list,
    { projectId: project._id, timelineId: timeline._id },
    { initialNumItems: 25 },
  );
  const createMoment = useMutation(api.moments.create);
  const updateMoment = useMutation(api.moments.update);
  const removeMoment = useMutation(api.moments.remove);
  const orderedMoments = [...results].sort((left, right) =>
    left.date < right.date ? -1 : left.date > right.date ? 1 : 0,
  );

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
          Add exact date-only moments. Dates use the ISO YYYY-MM-DD format.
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
                date: newMomentDate,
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
          <span>Exact date</span>
          <input
            name="momentDate"
            type="date"
            value={newMomentDate}
            onChange={(event) => setNewMomentDate(event.target.value)}
            required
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
      <ol className="project-list moment-list" aria-live="polite">
        {status === "LoadingFirstPage" ? (
          <li className="empty-state">Loading moments...</li>
        ) : orderedMoments.length === 0 ? (
          <li className="empty-state">No moments yet. Add the first date.</li>
        ) : (
          orderedMoments.map((moment) => {
            const momentName = momentNames[moment._id] ?? moment.name;
            const momentDate = momentDates[moment._id] ?? moment.date;
            const nameId = `moment-name-${moment._id}`;
            const dateId = `moment-date-${moment._id}`;
            return (
              <li className="project-item" key={moment._id}>
                <form
                  className="moment-row"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void runAction(
                      () =>
                        updateMoment({
                          projectId: project._id,
                          timelineId: timeline._id,
                          momentId: moment._id,
                          name: momentName,
                          date: momentDate,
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
                    <span className="moment-label">{moment.name}</span>
                    <time dateTime={moment.date}>{moment.date}</time>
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
                    required
                    disabled={pending}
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
          {status === "LoadingMore" ? "Loading..." : "Load more"}
        </button>
      ) : null}
    </div>
  );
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
