import type {
  CalendarDurationConstraint,
  DefinedCalendarDuration,
  MomentConstraint,
  MomentEntity,
} from "@temporize/core";

export interface PortableTimeline {
  readonly name: string;
  readonly moments: readonly MomentEntity<string>[];
  readonly constraints: readonly MomentConstraint[];
}

export interface PortableTimelineV2 extends PortableTimeline {
  readonly durations: readonly DefinedCalendarDuration[];
  readonly durationConstraints: readonly CalendarDurationConstraint[];
}

export interface PortableProject {
  readonly format: "temporize-project";
  readonly version: 1;
  readonly name: string;
  readonly timelines: readonly PortableTimeline[];
}

export interface PortableProjectV2 {
  readonly format: "temporize-project";
  readonly version: 2;
  readonly name: string;
  readonly timelines: readonly PortableTimelineV2[];
}

export type PortableProjectArchive = PortableProject | PortableProjectV2;
