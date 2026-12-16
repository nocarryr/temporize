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

export type PortableTimelineV3 = PortableTimelineV2;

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

/** Version 3 counts each Moment specification as a record toward the archive limit. */
export interface PortableProjectV3 {
  readonly format: "temporize-project";
  readonly version: 3;
  readonly name: string;
  readonly timelines: readonly PortableTimelineV3[];
}

export type PortableProjectArchive =
  | PortableProject
  | PortableProjectV2
  | PortableProjectV3;
