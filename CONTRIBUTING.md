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

Run the relevant checks before committing. `pnpm build` builds the web app; `pnpm test` runs the Vitest suite.

## Tooling decisions

- **Workspace:** pnpm workspaces with a shared dependency catalog.
- **Web app:** React and Vite.
- **Language:** TypeScript with strict compiler options shared from the repository root.
- **Linting:** ESLint 9 with type-aware TypeScript rules, plus React, hooks, and accessibility rules. Keep TypeScript on 6.0.x until `typescript-eslint` supports a newer major or minor.
- **Testing:** Vitest.
- **Backend:** Convex is the intended backend, but it is intentionally not configured in this initial scaffold. Add its dependencies and connection settings only after the project owner provides the setup steps.

Keep temporal domain and calculation code independent of Convex. Preserve the project outline as the specification; record decisions that resolve its open questions separately rather than editing the outline.
