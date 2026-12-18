# Temporize

Temporize is a workspace for modeling temporal assertions, relationships, and
their feasible ranges. The project direction and domain goals are documented
in [project-outline.md](./project-outline.md).

## Getting started

Requirements: Node.js 22.12 or newer and pnpm 12.

Set `VITE_CONVEX_URL` in the root `.env.local` file to the URL for the linked
Convex development deployment. The app uses Convex Auth with username and
password sign-in.

```sh
pnpm install
pnpm dev
```

The current vertical slice supports account creation and sign-in, plus creating,
renaming, listing, and deleting owner-scoped projects and timelines. Open a
timeline to use the resizable workspace: select Moments, Durations, and
relationships in the unified inventory or graph, and edit them in the detail
panel. The workspace loads timeline data incrementally and marks results
incomplete until all pages are available. Reference bounds sort with their
owning Moment's creation time. The interface follows the system's light or
dark color preference.

The graph is a view of authored relationships, not a separate data store or
a chronological timeline. See the [workspace POC](./docs/initial-ui-poc.md)
for its scope. Portable domain logic, temporal calculations, and serialization
live in the shared packages.

See [CONTRIBUTING.md](./CONTRIBUTING.md) for tooling decisions and validation
commands.
