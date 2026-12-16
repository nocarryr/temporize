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
renaming, listing, and deleting owner-scoped projects. The workspace also
contains reserved packages for portable domain logic, temporal calculations,
and serialization.

See [CONTRIBUTING.md](./CONTRIBUTING.md) for tooling decisions and validation
commands.
