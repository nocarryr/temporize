// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName } from "convex/server";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Doc, Id } from "../../../convex/_generated/dataModel";
import App, { AuthPanel, TimelineManager } from "./App";

const queryState = vi.hoisted(() => ({
  results: [] as Array<Record<string, unknown>>,
  status: "Exhausted",
}));

const authState = vi.hoisted(() => ({ pending: false }));
const mutations = vi.hoisted(() => ({} as Record<string, ReturnType<typeof vi.fn>>));

vi.mock("@convex-dev/auth/react", () => ({
  useAuthActions: () => ({ signOut: vi.fn() }),
}));

vi.mock("@convex-dev/auth/methods/username-password/react", () => ({
  useSignInWithUsernamePassword: () => ({
    pending: authState.pending,
    signIn: vi.fn(),
  }),
  useSignUpWithUsernamePassword: () => ({
    pending: authState.pending,
    signUp: vi.fn(),
  }),
}));

vi.mock("convex/react", () => ({
  Authenticated: ({ children }: { children: ReactNode }) => children,
  AuthLoading: () => null,
  Unauthenticated: () => null,
  useConvex: () => ({ query: vi.fn() }),
  useMutation: (reference: Parameters<typeof getFunctionName>[0]) =>
    mutations[getFunctionName(reference)] ?? vi.fn(),
  usePaginatedQuery: () => ({
    results: queryState.results,
    status: queryState.status,
    loadMore: vi.fn(),
  }),
}));

afterEach(cleanup);

describe("App", () => {
  beforeEach(() => {
    queryState.results = [];
    queryState.status = "Exhausted";
    authState.pending = false;
    for (const key of Object.keys(mutations)) delete mutations[key];
  });

  it("renders authentication controls with shared primitives and pending labels", () => {
    authState.pending = true;

    const markup = renderToStaticMarkup(<AuthPanel />);

    expect(markup).toContain('data-slot="field-group"');
    expect(markup).toContain('data-slot="input"');
    expect(markup).toContain('data-slot="button"');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain("Please wait...");
  });

  it("keeps the active authentication mode visually and accessibly distinct", () => {
    render(<AuthPanel />);
    const options = within(screen.getByRole("group", { name: "Account options" }));
    const signIn = options.getByRole("button", { name: "Sign in" });
    const signUp = options.getByRole("button", { name: "Create account" });

    expect(signIn.getAttribute("data-variant")).toBe("default");
    fireEvent.click(signUp);
    expect(signUp.getAttribute("aria-pressed")).toBe("true");
    expect(signUp.getAttribute("data-variant")).toBe("default");
    expect(signIn.getAttribute("aria-pressed")).toBe("false");
    expect(signIn.getAttribute("data-variant")).toBe("ghost");
    expect(screen.getByRole("heading", { name: "Create your account" })).toBeTruthy();
  });

  it("renders the signed-in project workspace", () => {
    queryState.results = [
      {
        _id: "project-1",
        _creationTime: 1,
        ownerId: "user-1",
        name: "A project",
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const markup = renderToStaticMarkup(<App />);

    expect(markup).toContain("<h1>Temporize</h1>");
    expect(markup).toContain("Your projects");
    expect(markup).toContain('aria-label="Open A project"');
    expect(markup).toContain('aria-label="Rename A project"');
    expect(markup).toContain('aria-label="Delete A project"');
    expect(markup).toContain('data-slot="button"');
    expect(markup).toContain('data-slot="input"');
    expect(markup).toContain("Import project JSON");
  });

  it("renders accessible timeline management controls", () => {
    queryState.results = [
      {
        _id: "timeline-1",
        _creationTime: 2,
        ownerId: "user-1",
        projectId: "project-1",
        name: "Main timeline",
        createdAt: 2,
        updatedAt: 2,
      },
    ];
    const project: Doc<"projects"> = {
      _id: "project-1" as Id<"projects">,
      _creationTime: 1,
      ownerId: "user-1" as Id<"users">,
      name: "A project",
      createdAt: 1,
      updatedAt: 1,
    };

    const markup = renderToStaticMarkup(
      <TimelineManager project={project} onBack={vi.fn()} />,
    );

    expect(markup).toContain("Back to projects");
    expect(markup).toContain("Export project JSON");
    expect(markup).toContain("Create timeline");
    expect(markup).toContain("Timeline name");
    expect(markup).toContain("Rename Main timeline");
    expect(markup).toContain('aria-label="Rename Main timeline"');
    expect(markup).toContain('aria-label="Open Main timeline"');
    expect(markup).toContain('aria-label="Delete Main timeline"');
    expect(markup).toContain("Delete");
    expect(markup).toContain("Project groups");
    expect(markup).toContain("Create group");
  });

  it("collapses project groups by default and preserves drafts when toggled", async () => {
    const user = userEvent.setup();
    const project: Doc<"projects"> = {
      _id: "project-1" as Id<"projects">,
      _creationTime: 1,
      ownerId: "user-1" as Id<"users">,
      name: "A project",
      createdAt: 1,
      updatedAt: 1,
    };
    render(<TimelineManager project={project} onBack={vi.fn()} />);
    const trigger = screen.getByRole("button", { name: "Project groups" });

    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("textbox", { name: "Group name" })).toBeNull();
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    await user.type(screen.getByRole("textbox", { name: "Group name" }), "Draft group");
    await user.click(trigger);
    expect(screen.queryByRole("textbox", { name: "Group name" })).toBeNull();
    await user.click(trigger);
    expect(screen.getByRole("textbox", { name: "Group name" })).toHaveProperty("value", "Draft group");
  });

  it("prevents collapsing project groups while a request is pending", async () => {
    let finish: () => void = () => { throw new Error("Missing resolver"); };
    mutations["groups:create"] = vi.fn().mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    const project: Doc<"projects"> = {
      _id: "project-1" as Id<"projects">,
      _creationTime: 1,
      ownerId: "user-1" as Id<"users">,
      name: "A project",
      createdAt: 1,
      updatedAt: 1,
    };
    render(<TimelineManager project={project} onBack={vi.fn()} />);
    const trigger = screen.getByRole("button", { name: "Project groups" });
    fireEvent.click(trigger);
    fireEvent.change(screen.getByRole("textbox", { name: "Group name" }), { target: { value: "Draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Create group" }));

    expect(trigger).toHaveProperty("disabled", true);
    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    await act(async () => { finish(); await Promise.resolve(); });
    await waitFor(() => expect(trigger).toHaveProperty("disabled", false));
  });
});
