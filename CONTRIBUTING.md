# Contributing

## Requirements

- Node.js 22.12 or newer
- pnpm 12

Use the pnpm version declared in the root `package.json`. Install dependencies from the repository root:

```sh
pnpm install
```

## Local development

```sh
pnpm dev
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Run the relevant checks before committing. `pnpm build` builds the web app;
`pnpm test` runs the Vitest suite, and `pnpm typecheck` includes the Convex
configuration. GitHub Actions runs these checks with a frozen lockfile.
Turborepo caches successful checks and web build outputs locally in `.turbo/`.
The first run executes normally; subsequent runs reuse results when their
inputs are unchanged. Run `pnpm exec turbo run <task> --force` to bypass the
cache. No remote cache is configured.

## Tooling decisions

- **Workspace:** pnpm workspaces with a shared dependency catalog.
- **Task orchestration:** Turborepo caches local checks and web build output.
  Root environment files, Convex files, shared configuration, and Vite
  environment variables are included in cache invalidation.
- **Web app:** React and Vite.
- **Language:** TypeScript with strict compiler options shared from the repository root.
- **Convex TypeScript:** `convex/tsconfig.json` extends the shared settings and
  follows the installed Convex CLI's runtime target and libraries. Check it
  with `pnpm exec tsc --noEmit -p convex/tsconfig.json`.
- **Linting:** ESLint 9 with type-aware TypeScript rules, plus React, hooks, and accessibility rules. Keep TypeScript on 6.0.x until `typescript-eslint` supports a newer major or minor.
- **Testing:** Vitest with `convex-test` for backend functions. Convex tests use the `edge-runtime` environment and register Convex Auth components explicitly.
- **Backend:** Convex owns persisted state and enforces authentication and project ownership in its functions. The current authentication method is Convex Auth username/password; the web app reads the linked development deployment URL from root `.env.local`.

Keep temporal domain and calculation code independent of Convex. Preserve the
project outline as the specification; record decisions that resolve its open
questions separately rather than editing the outline. Portable domain types
and calculations live in [`packages/core`](./packages/core/) and
[`packages/engine`](./packages/engine/), while versioned JSON archive validation
and serialization live in [`packages/serialization`](./packages/serialization/).
Resolved choices are recorded in [`docs/decisions/`](./docs/decisions/).
The current phase boundaries and future handoff are in
[`docs/initial-implementation-plan.md`](./docs/initial-implementation-plan.md).
