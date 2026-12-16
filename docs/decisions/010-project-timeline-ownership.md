# Decision 010: Project-owned timelines

## Status

Accepted for the initial project/timeline vertical slice.

## Decisions

- Each timeline belongs to exactly one project and carries the same owner as its parent project.
- Timeline queries and mutations verify both project ownership and timeline ownership before returning or changing data.
- Deleting a project deletes its child timelines; timeline records are stored separately and queried by project.

## Consequences

Projects remain the authorization and portability boundary. Future project-owned records must be considered when project deletion and export behavior are extended.
