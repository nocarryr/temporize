# Temporize

Temporize is a workspace for modeling temporal assertions, relationships, and
their feasible ranges. The project direction and domain goals are documented
in [project-outline.md](./project-outline.md).

## Getting started

Requirements: Node.js 22.12 or newer and pnpm 12.

```sh
pnpm install
pnpm dev
```

The initial workspace contains a React + Vite web app and reserved packages
for portable domain logic, temporal calculations, and serialization. Convex
is the intended backend but is not connected yet; backend setup will begin
after its connection steps are provided.

See [CONTRIBUTING.md](./CONTRIBUTING.md) for tooling decisions and validation
commands.
