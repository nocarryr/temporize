/// <reference types="vite/client" />
import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, components, internal } from "../_generated/api";
import schema from "../schema";

const modules = import.meta.glob("../!(*.*.*)*.*s");

beforeEach(() => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://test.convex.cloud");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("projects", () => {
  it("requires authentication for project access", async () => {
    const t = createTest();

    await expect(
      t.query(api.projects.list, {
        paginationOpts: { numItems: 10, cursor: null },
      }),
    ).rejects.toThrow("Unauthenticated.");
    await expect(
      t.mutation(api.projects.create, { name: "Private project" }),
    ).rejects.toThrow("Unauthenticated.");
  });

  it("limits project access to its owner and validates project names", async () => {
    const t = createTest();
    const alice = await createAuthenticatedClient(t);
    const bob = await createAuthenticatedClient(t);

    await expect(alice.mutation(api.projects.create, { name: "  " })).rejects
      .toThrow("Project name cannot be empty.");

    const projectId = await alice.mutation(api.projects.create, {
      name: "  Alice's project  ",
    });
    expect(
      (
        await alice.query(api.projects.list, {
          paginationOpts: { numItems: 10, cursor: null },
        })
      ).page,
    ).toMatchObject([{ _id: projectId, name: "Alice's project" }]);
    expect(
      (
        await bob.query(api.projects.list, {
          paginationOpts: { numItems: 10, cursor: null },
        })
      ).page,
    ).toEqual([]);

    await expect(
      bob.mutation(api.projects.rename, { projectId, name: "Stolen" }),
    ).rejects.toThrow("Project not found.");
    await expect(
      bob.mutation(api.projects.remove, { projectId }),
    ).rejects.toThrow("Project not found.");

    await alice.mutation(api.projects.rename, {
      projectId,
      name: "Renamed project",
    });
    expect(
      (
        await alice.query(api.projects.list, {
          paginationOpts: { numItems: 10, cursor: null },
        })
      ).page,
    ).toMatchObject([{ _id: projectId, name: "Renamed project" }]);

    await alice.mutation(api.projects.remove, { projectId });
    expect(
      (
        await alice.query(api.projects.list, {
          paginationOpts: { numItems: 10, cursor: null },
        })
      ).page,
    ).toEqual([]);
  });
});

function createTest() {
  const t = convexTest(schema, modules);
  registerCore(t);
  return t;
}

async function createAuthenticatedClient(t: ReturnType<typeof createTest>) {
  const userId = await t.mutation(internal.users.createUser, {
    method: { name: "usernamePassword", profile: {} },
  });
  // Avoid the Argon2 WASM runtime so these tests focus on project ownership.
  const tokens = await t.mutation(
    components.auth.public._internal_dangerous_signIn,
    {
      claims: { method: "usernamePassword", profile: {} },
      componentPath: "authPassword",
      userId,
      accessTokenTtlSeconds: 60,
      refreshInactivityTimeoutSeconds: 30 * 24 * 60 * 60,
      sessionMaxLifetimeSeconds: 365 * 24 * 60 * 60,
    },
  );
  return t.withIdentity(sessionIdentity(tokens));
}
