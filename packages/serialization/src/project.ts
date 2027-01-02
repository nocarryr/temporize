import {
  type BoundedCalendarDuration,
  type CalendarDuration,
  type CalendarDurationBound,
  type CalendarDurationBounds,
  type CalendarDurationConstraint,
  type CalendarDurationUnit,
  type DefinedCalendarDuration,
  parseEntityId,
  type AuthoredProvenance,
  type BoundEndpoint,
  type EntityId,
  type EntityReference,
  type MomentConstraint,
  type MomentEntity,
  type MomentDuration,
  isValidMomentDurationOffset,
  type MomentRelation,
  type TemporalSpecification,
} from "@temporize/core";
import { parseIsoPlainDate } from "@temporize/engine";
import type {
  PortableCalendarDurationV7,
  PortableGroup,
  PortableProject,
  PortableProjectArchive,
  PortableProjectV7,
  PortableTimeline,
} from "./types.js";

const PROJECT_FORMAT = "temporize-project";
export const PROJECT_ARCHIVE_LIMITS = {
  maxBytes: 500_000,
  maxRecords: 1_000,
} as const;
const MAX_NAME_LENGTH = 100;
const MOMENT_RELATIONS = new Set<MomentRelation>([
  "before",
  "after",
  "at",
  "atOrBefore",
  "atOrAfter",
]);
const CALENDAR_DURATION_UNITS = new Set<CalendarDurationUnit>([
  "years",
  "months",
  "weeks",
  "days",
]);

type JsonObject = Record<string, unknown>;
type ModernVersion = 2 | 3 | 4 | 5 | 6 | 7;
type ArchiveDuration = CalendarDuration & { readonly group?: string };
type DurationParser<T extends ArchiveDuration> = (
  value: unknown,
  path: string,
  domainIds: Set<string>,
  durationIds: Set<string>,
  groupNames?: ReadonlySet<string>,
) => T;
type TimelineWithDurations<T extends ArchiveDuration> =
  PortableTimeline & {
    readonly durations: readonly T[];
    readonly durationConstraints: readonly CalendarDurationConstraint[];
  };

export class ProjectArchiveError extends Error {
  override name = "ProjectArchiveError";
}

export function parseProjectArchive(json: string): PortableProjectArchive {
  if (
    new TextEncoder().encode(json).byteLength >
    PROJECT_ARCHIVE_LIMITS.maxBytes
  ) {
    fail(
      "$",
      `archive exceeds the ${PROJECT_ARCHIVE_LIMITS.maxBytes}-byte limit`,
    );
  }

  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : "invalid JSON";
    throw new ProjectArchiveError(`Malformed project archive JSON: ${detail}`);
  }

  return parseArchive(value);
}

export function stringifyProjectArchive(project: PortableProjectArchive): string {
  const json = JSON.stringify(parseArchive(project), null, 2);
  if (
    new TextEncoder().encode(json).byteLength >
    PROJECT_ARCHIVE_LIMITS.maxBytes
  ) {
    fail(
      "$",
      `archive exceeds the ${PROJECT_ARCHIVE_LIMITS.maxBytes}-byte limit`,
    );
  }
  return json;
}

function parseArchive(value: unknown): PortableProjectArchive {
  const object = expectObject(value, "$");
  if (object.version === 7) {
    expectKeys(object, "$", ["format", "version", "name", "groups", "timelines"]);
  } else {
    expectKeys(object, "$", ["format", "version", "name", "timelines"]);
  }

  if (object.format !== PROJECT_FORMAT) {
    fail(
      "$.format",
      `expected "${PROJECT_FORMAT}", received ${describeValue(object.format)}`,
    );
  }
  if (
    object.version !== 1 &&
    object.version !== 2 &&
    object.version !== 3 &&
    object.version !== 4 &&
    object.version !== 5 &&
    object.version !== 6 &&
    object.version !== 7
  ) {
    fail(
      "$.version",
      `unsupported archive version ${describeValue(object.version)}; expected 1, 2, 3, 4, 5, 6 or 7`,
    );
  }

  if (object.version === 1) return parseArchiveV1(object);
  if (object.version === 4) {
    return parseModernArchive(object, 4, parseDurationV4);
  }
  if (object.version === 5) {
    return parseModernArchive(object, 5, parseDurationV5);
  }
  if (object.version === 6) {
    return parseModernArchive(object, 6, parseDurationV5);
  }
  if (object.version === 7) {
    return parseArchiveV7(object);
  }
  return parseModernArchive(object, object.version, parseDuration);
}

function parseArchiveV7(object: JsonObject): PortableProjectV7 {
  const groupNames = new Set<string>();
  const groups = expectArray(object.groups, "$.groups").map((value, index) =>
    parseGroup(value, `$.groups[${index}]`, groupNames),
  );
  const domainIds = new Set<string>();
  const timelines = expectArray(object.timelines, "$.timelines").map(
    (timeline, index) =>
      parseModernTimeline(
        timeline,
        `$.timelines[${index}]`,
        domainIds,
        7,
        parseDurationV7,
        groupNames,
      ),
  );
  const recordCount = groups.length + timelines.reduce(
    (total, timeline) =>
      total +
      1 +
      timeline.moments.length +
      timeline.constraints.length +
      timeline.durations.length +
      timeline.durationConstraints.length +
      timeline.moments.reduce(
        (count, moment) => count + moment.specifications.length,
        0,
      ),
    0,
  );
  if (recordCount > PROJECT_ARCHIVE_LIMITS.maxRecords) {
    fail(
      "$.timelines",
      `archive exceeds the ${PROJECT_ARCHIVE_LIMITS.maxRecords}-record limit`,
    );
  }
  return {
    format: PROJECT_FORMAT,
    version: 7,
    name: expectName(object.name, "$.name"),
    groups,
    timelines,
  };
}

function parseGroup(
  value: unknown,
  path: string,
  groupNames: Set<string>,
): PortableGroup {
  const object = expectObject(value, path);
  expectKeys(object, path, ["name"]);
  const name = expectName(object.name, `${path}.name`);
  if (groupNames.has(name)) {
    fail(`${path}.name`, `duplicate group name "${name}"`);
  }
  groupNames.add(name);
  return { name };
}

function parseArchiveV1(object: JsonObject): PortableProject {
  const domainIds = new Set<string>();
  const timelines = expectArray(object.timelines, "$.timelines").map(
    (timeline, index) =>
      parseTimeline(timeline, `$.timelines[${index}]`, domainIds),
  );
  const recordCount = timelines.reduce(
    (total, timeline) =>
      total + 1 + timeline.moments.length + timeline.constraints.length,
    0,
  );
  if (recordCount > PROJECT_ARCHIVE_LIMITS.maxRecords) {
    fail(
      "$.timelines",
      `archive exceeds the ${PROJECT_ARCHIVE_LIMITS.maxRecords}-record limit`,
    );
  }

  return {
    format: PROJECT_FORMAT,
    version: 1,
    name: expectName(object.name, "$.name"),
    timelines,
  };
}

function parseModernArchive<
  V extends ModernVersion,
  D extends ArchiveDuration,
>(
  object: JsonObject,
  version: V,
  parseArchiveDuration: DurationParser<D>,
): {
  readonly format: typeof PROJECT_FORMAT;
  readonly version: V;
  readonly name: string;
  readonly timelines: readonly TimelineWithDurations<D>[];
} {
  const domainIds = new Set<string>();
  const timelines = expectArray(object.timelines, "$.timelines").map(
    (timeline, index) =>
      parseModernTimeline(
        timeline,
        `$.timelines[${index}]`,
        domainIds,
        version,
        parseArchiveDuration,
      ),
  );
  const recordCount = timelines.reduce(
    (total, timeline) =>
      total +
      1 +
      timeline.moments.length +
      timeline.constraints.length +
      timeline.durations.length +
      timeline.durationConstraints.length +
      (version >= 3
        ? timeline.moments.reduce(
            (count, moment) => count + moment.specifications.length,
            0,
          )
        : 0),
    0,
  );
  if (recordCount > PROJECT_ARCHIVE_LIMITS.maxRecords) {
    fail(
      "$.timelines",
      `archive exceeds the ${PROJECT_ARCHIVE_LIMITS.maxRecords}-record limit`,
    );
  }

  return {
    format: PROJECT_FORMAT,
    version,
    name: expectName(object.name, "$.name"),
    timelines,
  };
}

function parseTimeline(
  value: unknown,
  path: string,
  domainIds: Set<string>,
): PortableTimeline {
  const object = expectObject(value, path);
  expectKeys(object, path, ["name", "moments", "constraints"]);

  const momentIds = new Set<string>();
  const moments = expectArray(object.moments, `${path}.moments`).map(
    (moment, index) =>
      parseMoment(moment, `${path}.moments[${index}]`, domainIds, momentIds),
  );
  const constraints = expectArray(
    object.constraints,
    `${path}.constraints`,
  ).map((constraint, index) =>
    parseConstraint(
      constraint,
      `${path}.constraints[${index}]`,
      domainIds,
      momentIds,
    ),
  );

  return {
    name: expectName(object.name, `${path}.name`),
    moments,
    constraints,
  };
}

function parseModernTimeline<
  D extends ArchiveDuration,
>(
  value: unknown,
  path: string,
  domainIds: Set<string>,
  version: ModernVersion,
  parseArchiveDuration: DurationParser<D>,
  groupNames?: ReadonlySet<string>,
): TimelineWithDurations<D> {
  const object = expectObject(value, path);
  expectKeys(object, path, [
    "name",
    "moments",
    "constraints",
    "durations",
    "durationConstraints",
  ]);

  const momentIds = new Set<string>();
  const durationIds = new Set<string>();
  const momentValues = expectArray(object.moments, `${path}.moments`);
  if (version >= 3) {
    momentValues.forEach((value, index) => {
      const momentPath = `${path}.moments[${index}]`;
      const moment = expectObject(value, momentPath);
      momentIds.add(expectId(moment.id, `${momentPath}.id`));
    });
  }
  const moments = momentValues.map(
    (moment, index) =>
      parseMoment(
        moment,
        `${path}.moments[${index}]`,
        domainIds,
        momentIds,
        version,
        groupNames,
      ),
  );
  const durations = expectArray(object.durations, `${path}.durations`).map(
    (duration, index) =>
      parseArchiveDuration(
        duration,
        `${path}.durations[${index}]`,
        domainIds,
        durationIds,
        groupNames,
      ),
  );
  const constraints = expectArray(
    object.constraints,
    `${path}.constraints`,
  ).map((constraint, index) =>
    parseConstraint(
      constraint,
      `${path}.constraints[${index}]`,
      domainIds,
      momentIds,
      version >= 6,
    ),
  );
  const durationConstraints = expectArray(
    object.durationConstraints,
    `${path}.durationConstraints`,
  ).map((constraint, index) =>
    parseDurationConstraint(
      constraint,
      `${path}.durationConstraints[${index}]`,
      domainIds,
      momentIds,
      durationIds,
    ),
  );

  return {
    name: expectName(object.name, `${path}.name`),
    moments,
    constraints,
    durations,
    durationConstraints,
  };
}

function parseMoment(
  value: unknown,
  path: string,
  domainIds: Set<string>,
  momentIds: Set<string>,
  version: 1 | ModernVersion = 1,
  groupNames?: ReadonlySet<string>,
): MomentEntity<string> & { readonly group?: string } {
  const object = expectObject(value, path);
  expectKeys(
    object,
    path,
    ["id", "kind", "name", "specifications"],
    [
      ...(version >= 6 ? ["duration"] : []),
      ...(version >= 7 ? ["group"] : []),
    ],
  );

  if (object.kind !== "moment") {
    fail(`${path}.kind`, 'expected "moment"');
  }

  const id = expectUniqueId(object.id, `${path}.id`, domainIds);
  momentIds.add(id);

  const specifications = expectArray(
    object.specifications,
    `${path}.specifications`,
  );
  if (version < 3 && specifications.length !== 1) {
    fail(`${path}.specifications`, "must contain exactly one exact date");
  }

  return {
    id,
    kind: "moment",
    name: expectName(object.name, `${path}.name`),
    specifications: specifications.map((specification, index) =>
      version >= 3
        ? parseSpecificationV3(
            specification,
            `${path}.specifications[${index}]`,
            domainIds,
            momentIds,
            version >= 6,
          )
        : parseExactSpecification(
            specification,
            `${path}.specifications[${index}]`,
            domainIds,
          ),
    ),
    ...(version >= 6 && object.duration !== undefined
      ? { duration: parseMomentDuration(object.duration, `${path}.duration`) }
      : {}),
    ...(version >= 7 && object.group !== undefined
      ? { group: parseGroupReference(object.group, `${path}.group`, groupNames) }
      : {}),
  };
}

function parseMomentDuration(value: unknown, path: string): MomentDuration {
  const object = expectObject(value, path);
  if (object.kind === "unresolved") {
    expectKeys(object, path, ["kind", "provenance"]);
    return { kind: "unresolved", provenance: parseProvenance(object.provenance, `${path}.provenance`) };
  }
  if (object.kind === "exact") {
    expectKeys(object, path, ["kind", "expression", "provenance"]);
    return {
      kind: "exact",
      expression: parseDurationExpression(object.expression, `${path}.expression`),
      provenance: parseProvenance(object.provenance, `${path}.provenance`),
    };
  }
  if (object.kind === "bounded") {
    expectKeys(object, path, ["kind", "bounds", "provenance"]);
    const boundsObject = expectObject(object.bounds, `${path}.bounds`);
    expectKeys(boundsObject, `${path}.bounds`, [], ["minimum", "maximum"]);
    const minimum = Object.hasOwn(boundsObject, "minimum")
      ? parseDurationBound(boundsObject.minimum, `${path}.bounds.minimum`)
      : undefined;
    const maximum = Object.hasOwn(boundsObject, "maximum")
      ? parseDurationBound(boundsObject.maximum, `${path}.bounds.maximum`)
      : undefined;
    if (minimum === undefined && maximum === undefined) fail(`${path}.bounds`, "must contain at least one bound");
    return {
      kind: "bounded",
      bounds: minimum === undefined ? { maximum: maximum! } : { minimum, ...(maximum === undefined ? {} : { maximum }) },
      provenance: parseProvenance(object.provenance, `${path}.provenance`),
    };
  }
  fail(`${path}.kind`, 'expected "exact", "bounded", or "unresolved"');
}

function parseMomentOffset(value: unknown, path: string): MomentDuration {
  const offset = parseMomentDuration(value, path);
  if (!isValidMomentDurationOffset(offset)) {
    fail(path, "offset components must be non-negative safe integers and non-empty");
  }
  return offset;
}

function parseExactSpecification(
  value: unknown,
  path: string,
  domainIds: Set<string>,
): TemporalSpecification<string, "moment"> {
  const object = expectObject(value, path);
  expectKeys(object, path, ["kind", "id", "value", "provenance"]);

  if (object.kind !== "exact") {
    fail(`${path}.kind`, 'expected "exact" for a date-only archive');
  }
  const date = parseDate(object.value, `${path}.value`);

  return {
    kind: "exact",
    id: expectUniqueId(object.id, `${path}.id`, domainIds),
    value: date,
    provenance: parseProvenance(object.provenance, `${path}.provenance`),
  };
}

function parseDate(value: unknown, path: string): string {
  const date = expectString(value, path);
  try {
    if (parseIsoPlainDate(date).toString() !== date) {
      fail(path, "must be a canonical date in YYYY-MM-DD format");
    }
  } catch (cause) {
    if (cause instanceof ProjectArchiveError) {
      throw cause;
    }
    fail(path, `invalid canonical date: ${date}`);
  }
  return date;
}

function parseSpecificationV3(
  value: unknown,
  path: string,
  domainIds: Set<string>,
  momentIds: ReadonlySet<string>,
  allowBoundOffsets = false,
): TemporalSpecification<string, "moment"> {
  const object = expectObject(value, path);
  if (object.kind === "exact") {
    return parseExactSpecification(value, path, domainIds);
  }
  if (object.kind === "unresolved") {
    expectKeys(object, path, ["kind", "id", "provenance"]);
    return {
      kind: "unresolved",
      id: expectUniqueId(object.id, `${path}.id`, domainIds),
      provenance: parseProvenance(object.provenance, `${path}.provenance`),
    };
  }
  if (object.kind === "bounded") {
    expectKeys(object, path, ["kind", "id", "range", "provenance"]);
    const id = expectUniqueId(object.id, `${path}.id`, domainIds);
    const rangePath = `${path}.range`;
    const range = expectObject(object.range, rangePath);
    expectKeys(range, rangePath, [], ["minimum", "maximum"]);
    const minimum = Object.hasOwn(range, "minimum")
      ? parseBound(range.minimum, `${rangePath}.minimum`, momentIds, allowBoundOffsets)
      : undefined;
    const maximum = Object.hasOwn(range, "maximum")
      ? parseBound(range.maximum, `${rangePath}.maximum`, momentIds, allowBoundOffsets)
      : undefined;
    if (minimum === undefined && maximum === undefined) {
      fail(rangePath, "must contain at least one bound");
    }
    return {
      kind: "bounded",
      id,
      range: minimum === undefined
        ? { maximum: maximum! }
        : maximum === undefined
          ? { minimum }
          : { minimum, maximum },
      provenance: parseProvenance(object.provenance, `${path}.provenance`),
    };
  }
  fail(`${path}.kind`, 'expected "exact", "unresolved", or "bounded"');
}

function parseBound(
  value: unknown,
  path: string,
  momentIds: ReadonlySet<string>,
  allowOffset: boolean,
): BoundEndpoint<string, "moment"> {
  const object = expectObject(value, path);
  if (object.kind === "value") {
    expectKeys(object, path, ["kind", "value", "inclusive"]);
    return {
      kind: "value",
      value: parseDate(object.value, `${path}.value`),
      inclusive: expectBoolean(object.inclusive, `${path}.inclusive`),
    };
  }
  if (object.kind === "reference") {
    expectKeys(object, path, ["kind", "reference", "inclusive"], allowOffset ? ["offset"] : []);
    return {
      kind: "reference",
      reference: parseReference(object.reference, `${path}.reference`, momentIds),
      inclusive: expectBoolean(object.inclusive, `${path}.inclusive`),
      ...(allowOffset && object.offset !== undefined
        ? { offset: parseMomentOffset(object.offset, `${path}.offset`) }
        : {}),
    };
  }
  fail(`${path}.kind`, 'expected "value" or "reference"');
}

function parseConstraint(
  value: unknown,
  path: string,
  domainIds: Set<string>,
  momentIds: ReadonlySet<string>,
  allowOffset = false,
): MomentConstraint {
  const object = expectObject(value, path);
  expectKeys(object, path, [
    "id",
    "subject",
    "relation",
    "reference",
    "provenance",
  ], allowOffset ? ["offset"] : []);

  if (
    typeof object.relation !== "string" ||
    !MOMENT_RELATIONS.has(object.relation as MomentRelation)
  ) {
    fail(`${path}.relation`, "must be a supported Moment relation");
  }
  if (object.offset !== undefined && object.relation !== "before" && object.relation !== "after") {
    fail(`${path}.offset`, "requires a before or after relationship");
  }

  const subject = parseReference(
    object.subject,
    `${path}.subject`,
    momentIds,
  );
  const reference = parseReference(
    object.reference,
    `${path}.reference`,
    momentIds,
  );

  return {
    id: expectUniqueId(object.id, `${path}.id`, domainIds),
    subject,
    relation: object.relation as MomentRelation,
    reference,
    ...(allowOffset && object.offset !== undefined
      ? { offset: parseMomentOffset(object.offset, `${path}.offset`) }
      : {}),
    provenance: parseProvenance(object.provenance, `${path}.provenance`),
  };
}

function parseDuration(
  value: unknown,
  path: string,
  domainIds: Set<string>,
  durationIds: Set<string>,
): DefinedCalendarDuration {
  const object = expectObject(value, path);
  expectKeys(object, path, ["id", "kind", "name", "expression", "provenance"]);

  if (object.kind !== "duration") {
    fail(`${path}.kind`, 'expected "duration"');
  }
  const id = expectUniqueId(object.id, `${path}.id`, domainIds);
  durationIds.add(id);

  return {
    id,
    kind: "duration",
    name: expectName(object.name, `${path}.name`),
    expression: parseDurationExpression(
      object.expression,
      `${path}.expression`,
    ),
    provenance: parseProvenance(object.provenance, `${path}.provenance`),
  };
}

function parseDurationV4(
  value: unknown,
  path: string,
  domainIds: Set<string>,
  durationIds: Set<string>,
): DefinedCalendarDuration | BoundedCalendarDuration {
  const object = expectObject(value, path);
  if (object.kind !== "duration") {
    fail(`${path}.kind`, 'expected "duration"');
  }
  const hasExpression = Object.hasOwn(object, "expression");
  const hasBounds = Object.hasOwn(object, "bounds");
  if (hasExpression === hasBounds) {
    fail(path, "must contain exactly one of expression or bounds");
  }
  expectKeys(
    object,
    path,
    ["id", "kind", "name", hasExpression ? "expression" : "bounds", "provenance"],
  );
  const id = expectUniqueId(object.id, `${path}.id`, domainIds);
  durationIds.add(id);
  const name = expectName(object.name, `${path}.name`);
  const provenance = parseProvenance(object.provenance, `${path}.provenance`);

  if (hasExpression) {
    return {
      id,
      kind: "duration",
      name,
      expression: parseDurationExpression(
        object.expression,
        `${path}.expression`,
      ),
      provenance,
    };
  }

  const boundsPath = `${path}.bounds`;
  const bounds = expectObject(object.bounds, boundsPath);
  expectKeys(bounds, boundsPath, [], ["minimum", "maximum"]);
  const minimum = Object.hasOwn(bounds, "minimum")
    ? parseDurationBound(bounds.minimum, `${boundsPath}.minimum`)
    : undefined;
  const maximum = Object.hasOwn(bounds, "maximum")
    ? parseDurationBound(bounds.maximum, `${boundsPath}.maximum`)
    : undefined;
  if (minimum === undefined && maximum === undefined) {
    fail(boundsPath, "must contain at least one bound");
  }

  const parsedBounds: CalendarDurationBounds =
    minimum === undefined
      ? { maximum: maximum! }
      : maximum === undefined
        ? { minimum }
        : { minimum, maximum };
  return {
    id,
    kind: "duration",
    name,
    bounds: parsedBounds,
    provenance,
  };
}

function parseDurationV5(
  value: unknown,
  path: string,
  domainIds: Set<string>,
  durationIds: Set<string>,
): ArchiveDuration {
  const object = expectObject(value, path);
  if (object.kind !== "duration") {
    fail(`${path}.kind`, 'expected "duration"');
  }
  if (Object.hasOwn(object, "unresolved")) {
    expectKeys(object, path, [
      "id",
      "kind",
      "name",
      "unresolved",
      "provenance",
    ]);
    if (object.unresolved !== true) {
      fail(`${path}.unresolved`, "must be true");
    }
    const id = expectUniqueId(object.id, `${path}.id`, domainIds);
    durationIds.add(id);
    return {
      id,
      kind: "duration",
      name: expectName(object.name, `${path}.name`),
      unresolved: true,
      provenance: parseProvenance(object.provenance, `${path}.provenance`),
    };
  }
  return parseDurationV4(value, path, domainIds, durationIds);
}

function parseDurationV7(
  value: unknown,
  path: string,
  domainIds: Set<string>,
  durationIds: Set<string>,
  groupNames?: ReadonlySet<string>,
): PortableCalendarDurationV7 {
  const object = expectObject(value, path);
  const hasGroup = Object.hasOwn(object, "group");
  const durationObject = { ...object };
  delete durationObject.group;
  const duration = parseDurationV5(
    durationObject,
    path,
    domainIds,
    durationIds,
  );
  return hasGroup
    ? {
        ...duration,
        group: parseGroupReference(object.group, `${path}.group`, groupNames),
      }
    : duration;
}

function parseGroupReference(
  value: unknown,
  path: string,
  groupNames: ReadonlySet<string> | undefined,
): string {
  const name = expectName(value, path);
  if (groupNames === undefined || !groupNames.has(name)) {
    fail(path, `does not reference a group defined in this project`);
  }
  return name;
}

function parseDurationBound(
  value: unknown,
  path: string,
): CalendarDurationBound {
  const object = expectObject(value, path);
  expectKeys(object, path, ["expression", "inclusive"]);
  return {
    expression: parseDurationExpression(
      object.expression,
      `${path}.expression`,
    ),
    inclusive: expectBoolean(object.inclusive, `${path}.inclusive`),
  };
}

function parseDurationExpression(
  value: unknown,
  path: string,
): DefinedCalendarDuration["expression"] {
  const object = expectObject(value, path);
  expectKeys(object, path, ["components"]);
  const components = expectArray(object.components, `${path}.components`);
  if (components.length === 0) {
    fail(`${path}.components`, "must contain at least one component");
  }

  return {
    components: components.map((component, index) => {
      const componentPath = `${path}.components[${index}]`;
      const componentObject = expectObject(component, componentPath);
      expectKeys(componentObject, componentPath, ["unit", "value"]);
      if (
        typeof componentObject.unit !== "string" ||
        !CALENDAR_DURATION_UNITS.has(componentObject.unit as CalendarDurationUnit)
      ) {
        fail(`${componentPath}.unit`, "must be a supported calendar unit");
      }
      if (
        typeof componentObject.value !== "number" ||
        !Number.isSafeInteger(componentObject.value)
      ) {
        fail(`${componentPath}.value`, "must be a finite safe integer");
      }
      return {
        unit: componentObject.unit as CalendarDurationUnit,
        value: componentObject.value,
      };
    }),
  };
}

function parseDurationConstraint(
  value: unknown,
  path: string,
  domainIds: Set<string>,
  momentIds: ReadonlySet<string>,
  durationIds: ReadonlySet<string>,
): CalendarDurationConstraint {
  const object = expectObject(value, path);
  expectKeys(object, path, [
    "id",
    "start",
    "end",
    "duration",
    "provenance",
  ]);

  return {
    id: expectUniqueId(object.id, `${path}.id`, domainIds),
    start: parseReference(object.start, `${path}.start`, momentIds),
    end: parseReference(object.end, `${path}.end`, momentIds),
    duration: parseReference(
      object.duration,
      `${path}.duration`,
      durationIds,
      "duration",
    ),
    provenance: parseProvenance(object.provenance, `${path}.provenance`),
  };
}

function parseReference(
  value: unknown,
  path: string,
  entityIds: ReadonlySet<string>,
): EntityReference<"moment">;
function parseReference(
  value: unknown,
  path: string,
  entityIds: ReadonlySet<string>,
  kind: "duration",
): EntityReference<"duration">;
function parseReference(
  value: unknown,
  path: string,
  entityIds: ReadonlySet<string>,
  kind: "moment" | "duration" = "moment",
): EntityReference<"moment"> | EntityReference<"duration"> {
  const object = expectObject(value, path);
  expectKeys(object, path, ["id", "kind"]);
  if (object.kind !== kind) {
    fail(`${path}.kind`, `expected "${kind}"`);
  }
  const id = expectId(object.id, `${path}.id`);
  if (!entityIds.has(id)) {
    fail(
      `${path}.id`,
      `does not reference a ${kind === "moment" ? "Moment" : "Duration"} in the same timeline`,
    );
  }
  return { id, kind };
}

function parseProvenance(
  value: unknown,
  path: string,
): AuthoredProvenance {
  const object = expectObject(value, path);
  expectKeys(object, path, ["kind"], ["source"]);
  if (object.kind !== "authored") {
    fail(`${path}.kind`, 'expected "authored"');
  }

  if (!Object.hasOwn(object, "source")) {
    return { kind: "authored" };
  }
  return {
    kind: "authored",
    source: expectString(object.source, `${path}.source`),
  };
}

function expectKeys(
  object: JsonObject,
  path: string,
  required: readonly string[],
  optional: readonly string[] = [],
): void {
  const missing = required.filter((key) => !Object.hasOwn(object, key));
  if (missing.length > 0) {
    fail(path, `missing required field${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}`);
  }
  const allowed = new Set([...required, ...optional]);
  const unknown = Object.keys(object).filter((key) => !allowed.has(key));
  if (unknown.length > 0) {
    fail(path, `contains unsupported field${unknown.length === 1 ? "" : "s"}: ${unknown.join(", ")}`);
  }
}

function expectUniqueId(
  value: unknown,
  path: string,
  domainIds: Set<string>,
): EntityId {
  const id = expectId(value, path);
  if (domainIds.has(id)) {
    fail(path, `duplicate domain ID "${id}"`);
  }
  domainIds.add(id);
  return id;
}

function expectId(value: unknown, path: string): EntityId {
  const stringValue = expectString(value, path);
  try {
    return parseEntityId(stringValue);
  } catch {
    fail(path, "must be a non-empty entity ID");
  }
}

function expectName(value: unknown, path: string): string {
  const name = expectString(value, path);
  if (name.trim().length === 0) {
    fail(path, "must be a non-empty name");
  }
  if (name !== name.trim()) {
    fail(path, "must not have surrounding whitespace");
  }
  if (name.length > MAX_NAME_LENGTH) {
    fail(path, `must be at most ${MAX_NAME_LENGTH} characters`);
  }
  return name;
}

function expectObject(value: unknown, path: string): JsonObject {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(path, "must be an object");
  }
  return value as JsonObject;
}

function expectArray(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) {
    fail(path, "must be an array");
  }
  return value;
}

function expectString(value: unknown, path: string): string {
  if (typeof value !== "string") {
    fail(path, "must be a string");
  }
  return value;
}

function expectBoolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") {
    fail(path, "must be a boolean");
  }
  return value;
}

function fail(path: string, message: string): never {
  throw new ProjectArchiveError(`${path}: ${message}`);
}

function describeValue(value: unknown): string {
  const encoded = JSON.stringify(value);
  return encoded === undefined ? String(value) : encoded;
}
