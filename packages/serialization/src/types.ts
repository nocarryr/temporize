import type { MomentConstraint, MomentEntity } from "@temporize/core";

export interface PortableTimeline {
  readonly name: string;
  readonly moments: readonly MomentEntity<string>[];
  readonly constraints: readonly MomentConstraint[];
}

export interface PortableProject {
  readonly format: "temporize-project";
  readonly version: 1;
  readonly name: string;
  readonly timelines: readonly PortableTimeline[];
}
