import {
  parseEntityId,
  type AuthoredProvenance,
  type EntityId,
  type EntityReference,
  type MomentConstraint,
  type MomentEntity,
  type MomentRelation,
  type TemporalSpecification,
} from "@temporize/core";
import { parseIsoPlainDate } from "@temporize/engine";
import type { PortableProject, PortableTimeline } from "./types.js";

const PROJECT_FORMAT = "temporize-project";
const PROJECT_VERSION = 1;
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

type JsonObject = Record<string, unknown>;

export class ProjectArchiveError extends Error {
  override name = "ProjectArchiveError";
}

export function parseProjectArchive(json: string): PortableProject {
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

export function stringifyProjectArchive(project: PortableProject): string {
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

function parseArchive(value: unknown): PortableProject {
  const object = expectObject(value, "$");
  expectKeys(object, "$", ["format", "version", "name", "timelines"]);

  if (object.format !== PROJECT_FORMAT) {
    fail(
      "$.format",
      `expected "${PROJECT_FORMAT}", received ${describeValue(object.format)}`,
    );
  }
  if (object.version !== PROJECT_VERSION) {
    fail(
      "$.version",
      `unsupported archive version ${describeValue(object.version)}; expected ${PROJECT_VERSION}`,
    );
  }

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
    version: PROJECT_VERSION,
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

function parseMoment(
  value: unknown,
  path: string,
  domainIds: Set<string>,
  momentIds: Set<string>,
): MomentEntity<string> {
  const object = expectObject(value, path);
  expectKeys(object, path, ["id", "kind", "name", "specifications"]);

  if (object.kind !== "moment") {
    fail(`${path}.kind`, 'expected "moment"');
  }

  const id = expectUniqueId(object.id, `${path}.id`, domainIds);
  momentIds.add(id);

  const specifications = expectArray(
    object.specifications,
    `${path}.specifications`,
  );
  if (specifications.length !== 1) {
    fail(`${path}.specifications`, "must contain exactly one exact date");
  }

  return {
    id,
    kind: "moment",
    name: expectName(object.name, `${path}.name`),
    specifications: specifications.map((specification, index) =>
      parseExactSpecification(
        specification,
        `${path}.specifications[${index}]`,
        domainIds,
      ),
    ),
  };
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
  const date = expectString(object.value, `${path}.value`);
  try {
    if (parseIsoPlainDate(date).toString() !== date) {
      fail(
        `${path}.value`,
        "must be a canonical date in YYYY-MM-DD format",
      );
    }
  } catch (cause) {
    if (cause instanceof ProjectArchiveError) {
      throw cause;
    }
    fail(`${path}.value`, `invalid canonical date: ${date}`);
  }

  return {
    kind: "exact",
    id: expectUniqueId(object.id, `${path}.id`, domainIds),
    value: date,
    provenance: parseProvenance(object.provenance, `${path}.provenance`),
  };
}

function parseConstraint(
  value: unknown,
  path: string,
  domainIds: Set<string>,
  momentIds: ReadonlySet<string>,
): MomentConstraint {
  const object = expectObject(value, path);
  expectKeys(object, path, [
    "id",
    "subject",
    "relation",
    "reference",
    "provenance",
  ]);

  if (
    typeof object.relation !== "string" ||
    !MOMENT_RELATIONS.has(object.relation as MomentRelation)
  ) {
    fail(`${path}.relation`, "must be a supported Moment relation");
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
    provenance: parseProvenance(object.provenance, `${path}.provenance`),
  };
}

function parseReference(
  value: unknown,
  path: string,
  momentIds: ReadonlySet<string>,
): EntityReference<"moment"> {
  const object = expectObject(value, path);
  expectKeys(object, path, ["id", "kind"]);
  if (object.kind !== "moment") {
    fail(`${path}.kind`, 'expected "moment"');
  }
  const id = expectId(object.id, `${path}.id`);
  if (!momentIds.has(id)) {
    fail(`${path}.id`, `does not reference a Moment in the same timeline`);
  }
  return { id, kind: "moment" };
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

function fail(path: string, message: string): never {
  throw new ProjectArchiveError(`${path}: ${message}`);
}

function describeValue(value: unknown): string {
  const encoded = JSON.stringify(value);
  return encoded === undefined ? String(value) : encoded;
}
