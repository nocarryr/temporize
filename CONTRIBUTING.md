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

## Local Development

To run the web app locally, you need a running Convex backend.

This can be either a local Convex instance or a deployed one.
You can find information on how to set this up in the [Dev Workflow](https://docs.convex.dev/understanding/workflow)
section of the [Convex Docs](https://docs.convex.dev).

> [!NOTE]
> The backend setup is not required for running tests since they use their own backend instance.
