# Contributing

## Quick Start

Install dependencies with `pnpm install`, then run the following checks:

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

All of the above checks should pass after installation. The same checks should pass before committing changes.


## TypeScript and Type Safety

- Maintain strict, explicit typing throughout the codebase.
- Avoid `any` and ambiguous or overly broad types.
- Avoid type assertions (`as`) unless absolutely necessary. Prefer proper type definitions, type guards, and `satisfies` where appropriate.
- Avoid non-null assertions (`!`). Handle potentially missing values explicitly.
- Do not sacrifice type safety to work around compiler errors.

## Architecture

Before making any changes to the codebase, read and understand the [Architecture Guide](docs/architecture.md).

### Architecture Guide Governance

`docs/architecture.md` is the authoritative, human-maintained description of the project's intended architecture.

- Do not modify `docs/architecture.md` without explicit approval from a project maintainer.
- This restriction applies to architectural changes, clarifications, reorganizations, and seemingly minor edits. Do not assume that an implementation task implicitly authorizes changes to the guide.
- If implementation work reveals a missing architectural principle, an ambiguity, or an opportunity to improve the guide, document the proposed change separately in the relevant issue or pull request.
- A proposal should include the suggested wording or concept, its rationale, and supporting evidence from the implementation or investigation.
- A maintainer may explicitly approve incorporating a proposal into `docs/architecture.md`. Until then, leave the guide unchanged.

The goal is to preserve the guide as a deliberate architectural authority while still allowing implementation work to surface improvements to it.

## UI Conventions

For UI implementation conventions, see [UI conventions](docs/ui-conventions.md).

## Local Development

To run the web app locally, you need a running Convex backend.

This can be either a local Convex instance or a deployed one.
You can find information on how to set this up in the [Dev Workflow](https://docs.convex.dev/understanding/workflow)
section of the [Convex Docs](https://docs.convex.dev).

> [!NOTE]
> The backend setup is not required for running tests since they use their own backend instance.
