import type {
  CalendarDurationConstraint,
  CalendarDuration,
  BoundedCalendarDuration,
  DefinedCalendarDuration,
  MomentConstraint,
  MomentEntity,
} from "@temporize/core";

/**
 * An authored archive relationship referencing a separate Duration entity.
 *
 * @remarks
 * Engine-generated inline edges are not part of the archive format.
 */
export type PortableCalendarDurationConstraint = CalendarDurationConstraint & {
  readonly durationSpecification?: never;
};

export interface PortableTimeline {
  readonly name: string;
  readonly moments: readonly MomentEntity<string>[];
  readonly constraints: readonly MomentConstraint[];
}

export interface PortableTimelineV2 extends PortableTimeline {
  readonly durations: readonly DefinedCalendarDuration[];
  readonly durationConstraints: readonly PortableCalendarDurationConstraint[];
}

export type PortableTimelineV3 = PortableTimelineV2;

export interface PortableTimelineV4 extends PortableTimeline {
  readonly durations: readonly (
    | DefinedCalendarDuration
    | BoundedCalendarDuration
  )[];
  readonly durationConstraints: readonly PortableCalendarDurationConstraint[];
}

export interface PortableTimelineV5 extends PortableTimeline {
  readonly durations: readonly CalendarDuration[];
  readonly durationConstraints: readonly PortableCalendarDurationConstraint[];
}

/** Version 6 adds direct Moment duration specifications and relationship offsets. */
export type PortableTimelineV6 = PortableTimelineV5;

export type PortableMomentV7 = MomentEntity<string> & {
  readonly group?: string;
};

export type PortableCalendarDurationV7 = CalendarDuration & {
  readonly group?: string;
};

export interface PortableGroup {
  readonly name: string;
}

export interface PortableTimelineV7 {
  readonly name: string;
  readonly moments: readonly PortableMomentV7[];
  readonly constraints: readonly MomentConstraint[];
  readonly durations: readonly PortableCalendarDurationV7[];
  readonly durationConstraints: readonly PortableCalendarDurationConstraint[];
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

/** Version 3 counts each Moment specification as a record toward the archive limit. */
export interface PortableProjectV3 {
  readonly format: "temporize-project";
  readonly version: 3;
  readonly name: string;
  readonly timelines: readonly PortableTimelineV3[];
}

/** Version 4 adds bounded calendar durations while retaining the v3 archive shape. */
export interface PortableProjectV4 {
  readonly format: "temporize-project";
  readonly version: 4;
  readonly name: string;
  readonly timelines: readonly PortableTimelineV4[];
}

/** Version 5 adds explicitly unresolved calendar durations while retaining the v4 archive shape. */
export interface PortableProjectV5 {
  readonly format: "temporize-project";
  readonly version: 5;
  readonly name: string;
  readonly timelines: readonly PortableTimelineV5[];
}

export interface PortableProjectV6 {
  readonly format: "temporize-project";
  readonly version: 6;
  readonly name: string;
  readonly timelines: readonly PortableTimelineV6[];
}

export interface PortableProjectV7 {
  readonly format: "temporize-project";
  readonly version: 7;
  readonly name: string;
  readonly groups: readonly PortableGroup[];
  readonly timelines: readonly PortableTimelineV7[];
}

export type PortableProjectArchive =
  | PortableProject
  | PortableProjectV2
  | PortableProjectV3
  | PortableProjectV4
  | PortableProjectV5
  | PortableProjectV6
  | PortableProjectV7;
