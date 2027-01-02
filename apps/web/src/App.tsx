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
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  DownloadIcon,
  FolderPlusIcon,
  ListPlusIcon,
  LogInIcon,
  LogOutIcon,
  PencilIcon,
  Trash2Icon,
  UserPlusIcon,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { api } from "../../../convex/_generated/api";
import type { Doc } from "../../../convex/_generated/dataModel";
import { Button } from "./components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./components/ui/collapsible";
import { Field, FieldGroup, FieldLabel } from "./components/ui/field";
import { Input } from "./components/ui/input";
import { GroupManager } from "./GroupManager";
import { PrimaryWorkspace } from "./PrimaryWorkspace";
import { WorkspaceBoundary } from "./WorkspaceBoundary";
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

export function AuthPanel() {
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
          <Button
            type="button"
            variant={mode === "signIn" ? "default" : "ghost"}
            aria-pressed={mode === "signIn"}
            onClick={() => {
              setMode("signIn");
              setError(null);
            }}
          >
            <LogInIcon data-icon="inline-start" />
            Sign in
          </Button>
          <Button
            type="button"
            variant={mode === "signUp" ? "default" : "ghost"}
            aria-pressed={mode === "signUp"}
            onClick={() => {
              setMode("signUp");
              setError(null);
            }}
          >
            <UserPlusIcon data-icon="inline-start" />
            Create account
          </Button>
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
          className="auth-form"
          onSubmit={(event) => {
            void handleSubmit(event);
          }}
        >
          <FieldGroup>
            <Field data-disabled={pending}>
              <FieldLabel htmlFor="username">Username</FieldLabel>
              <Input
                id="username"
                name="username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                required
                disabled={pending}
              />
            </Field>
            <Field data-disabled={pending}>
              <FieldLabel htmlFor="password">Password</FieldLabel>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete={
                  mode === "signUp" ? "new-password" : "current-password"
                }
                minLength={
                  mode === "signUp" ? DEFAULT_MIN_PASSWORD_LENGTH : undefined
                }
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                disabled={pending}
              />
            </Field>
          </FieldGroup>
          {error ? (
            <p className="error-message" role="alert">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={pending}>
            {mode === "signUp" ? (
              <UserPlusIcon data-icon="inline-start" />
            ) : (
              <LogInIcon data-icon="inline-start" />
            )}
            {pending
              ? "Please wait..."
              : mode === "signUp"
                ? "Create account"
                : "Sign in"}
          </Button>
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
        <Button
          variant="outline"
          type="button"
          disabled={pending}
          onClick={() => {
            void runAction(() => signOut());
          }}
        >
          <LogOutIcon data-icon="inline-start" />
          Sign out
        </Button>
      </header>
      {openProject ? (
        <TimelineManager
          project={openProject}
          onBack={() => setOpenProject(null)}
        />
      ) : (
        <section
          className="panel workspace-panel"
          aria-labelledby="projects-heading"
        >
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
            onSubmit={(event) => {
              void handleCreate(event);
            }}
          >
            <FieldGroup className="create-project">
              <Field data-disabled={pending}>
                <FieldLabel
                  className="visually-hidden"
                  htmlFor="new-project-name"
                >
                  Project name
                </FieldLabel>
                <Input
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
              </Field>
              <Button type="submit" disabled={pending}>
                <FolderPlusIcon data-icon="inline-start" />
                Create project
              </Button>
            </FieldGroup>
          </form>
          <Field className="archive-import-field" data-disabled={pending}>
            <FieldLabel htmlFor="project-archive">
              Import project JSON
            </FieldLabel>
            <Input
              id="project-archive"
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
          </Field>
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
                    <FieldGroup className="project-row">
                      <Field data-disabled={pending}>
                        <FieldLabel className="visually-hidden" htmlFor={inputId}>
                          Rename {project.name}
                        </FieldLabel>
                        <Input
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
                      </Field>
                      <Button
                        variant="outline"
                        type="submit"
                        aria-label={`Rename ${project.name}`}
                        disabled={pending}
                      >
                        <PencilIcon data-icon="inline-start" />
                        Rename
                      </Button>
                      <Button
                        variant="outline"
                        type="button"
                        aria-label={`Open ${project.name}`}
                        disabled={pending}
                        onClick={() => setOpenProject(project)}
                      >
                        <ArrowRightIcon data-icon="inline-start" />
                        Open
                      </Button>
                      <Button
                        variant="destructive"
                        type="button"
                        aria-label={`Delete ${project.name}`}
                        disabled={pending}
                        onClick={() => {
                          void runAction(() =>
                            removeProject({ projectId: project._id }),
                          );
                        }}
                      >
                        <Trash2Icon data-icon="inline-start" />
                        Delete
                      </Button>
                    </FieldGroup>
                  </form>
                </li>
              );
            })
          )}
          </ul>
          {status === "CanLoadMore" || status === "LoadingMore" ? (
            <Button
              className="load-more"
              variant="outline"
              type="button"
              disabled={status === "LoadingMore"}
              onClick={() => loadMore(25)}
            >
              <ListPlusIcon data-icon="inline-start" />
              {status === "LoadingMore" ? "Loading..." : "Load more"}
            </Button>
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
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [groupPending, setGroupPending] = useState(false);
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
      <WorkspaceBoundary key={openTimeline._id}>
        <PrimaryWorkspace
          project={project}
          timeline={openTimeline}
          onBack={() => setOpenTimeline(null)}
        />
      </WorkspaceBoundary>
    );
  }

  return (
    <section className="panel workspace-panel" aria-labelledby="timelines-heading">
      <div className="section-heading timeline-heading">
        <div>
          <Button
            className="back-button"
            variant="outline"
            type="button"
            disabled={pending}
            onClick={onBack}
          >
            <ArrowLeftIcon data-icon="inline-start" />
            Back to projects
          </Button>
          <h2 id="timelines-heading">{project.name}</h2>
          <p className="muted">Manage the timelines in this project.</p>
          <Button
            variant="outline"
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
            <DownloadIcon data-icon="inline-start" />
            Export project JSON
          </Button>
        </div>
      </div>
      <form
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
        <FieldGroup className="create-project">
          <Field data-disabled={pending}>
            <FieldLabel
              className="visually-hidden"
              htmlFor="new-timeline-name"
            >
              Timeline name
            </FieldLabel>
            <Input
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
          </Field>
          <Button type="submit" disabled={pending}>
            <ListPlusIcon data-icon="inline-start" />
            Create timeline
          </Button>
        </FieldGroup>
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
                  <FieldGroup className="project-row timeline-row">
                    <Field data-disabled={pending}>
                      <FieldLabel
                        className="visually-hidden"
                        htmlFor={inputId}
                      >
                        Rename {timeline.name}
                      </FieldLabel>
                      <Input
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
                    </Field>
                    <Button
                      variant="outline"
                      type="submit"
                      aria-label={`Rename ${timeline.name}`}
                      disabled={pending}
                    >
                      <PencilIcon data-icon="inline-start" />
                      Rename
                    </Button>
                    <Button
                      variant="outline"
                      type="button"
                      aria-label={`Open ${timeline.name}`}
                      disabled={pending}
                      onClick={() => setOpenTimeline(timeline)}
                    >
                      <ArrowRightIcon data-icon="inline-start" />
                      Open
                    </Button>
                    <Button
                      variant="destructive"
                      type="button"
                      aria-label={`Delete ${timeline.name}`}
                      disabled={pending}
                      onClick={() => {
                        void runAction(() =>
                          removeTimeline({ timelineId: timeline._id }),
                        );
                      }}
                    >
                      <Trash2Icon data-icon="inline-start" />
                      Delete
                    </Button>
                  </FieldGroup>
                </form>
              </li>
            );
          })
        )}
      </ul>
      {status === "CanLoadMore" || status === "LoadingMore" ? (
        <Button
          className="load-more"
          variant="outline"
          type="button"
          disabled={status === "LoadingMore"}
          onClick={() => loadMore(25)}
        >
          <ListPlusIcon data-icon="inline-start" />
          {status === "LoadingMore" ? "Loading..." : "Load more"}
        </Button>
      ) : null}
      <Collapsible open={groupsOpen} onOpenChange={setGroupsOpen} className="project-groups">
        <CollapsibleTrigger asChild>
          <Button type="button" variant="outline" disabled={groupPending}>
            {groupsOpen
              ? <ChevronUpIcon data-icon="inline-start" aria-hidden="true" />
              : <ChevronDownIcon data-icon="inline-start" aria-hidden="true" />}
            Project groups
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent forceMount hidden={!groupsOpen}>
          <GroupManager projectId={project._id} headingVisuallyHidden onPendingChange={setGroupPending} />
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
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
