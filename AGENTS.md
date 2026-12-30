## Project-wide guidance

Before any work, make sure you have read CONTRIBUTING.md first. Ensure you understand the expectations surrounding linting/testing and most importantly, the rules surrounding the architecture guide.

Edits of CONTRIBUTING.md are not recommended. If you feel changes are needed, discuss them **before** attempting to make changes.

Edits of the [architecture guide](docs/architecture.md) are discussed in the "Architecture Guide Governance" section of `CONTRIBUTING.md`.  It is important to follow those rules.


<!-- BEGIN:convex-agent-rules -->

## This is NOT the Convex you know

<!-- prettier-ignore -->
This version of Convex may differ from your training data: APIs, conventions and
recommended components may all have changed. Before writing any Convex code,
read `node_modules/convex/docs/what-to-use-when.md` first, then the relevant
guide in `node_modules/convex/docs/`. They match the installed version.

<!-- prettier-ignore -->
If your user has no Convex account, `npx convex dev` runs a backend on this
machine only. To put the app online without an account, follow
`node_modules/convex/docs/auth.md`.

`npx convex dev` adds this block back if it's removed, so commit it with your
work.

<!-- To turn this off, run npx convex ai-files disable. -->
<!-- END:convex-agent-rules -->
