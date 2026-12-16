import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import App from "./App";

vi.mock("@convex-dev/auth/react", () => ({
  useAuthActions: () => ({ signOut: vi.fn() }),
}));

vi.mock("@convex-dev/auth/methods/username-password/react", () => ({
  useSignInWithUsernamePassword: () => ({
    pending: false,
    signIn: vi.fn(),
  }),
  useSignUpWithUsernamePassword: () => ({
    pending: false,
    signUp: vi.fn(),
  }),
}));

vi.mock("convex/react", () => ({
  Authenticated: ({ children }: { children: ReactNode }) => children,
  AuthLoading: () => null,
  Unauthenticated: () => null,
  useMutation: () => vi.fn(),
  usePaginatedQuery: () => ({
    results: [],
    status: "Exhausted",
    loadMore: vi.fn(),
  }),
}));

describe("App", () => {
  it("renders the signed-in project workspace", () => {
    const markup = renderToStaticMarkup(<App />);

    expect(markup).toContain("<h1>Temporize</h1>");
    expect(markup).toContain("Your projects");
    expect(markup).toContain("No projects yet");
  });
});
