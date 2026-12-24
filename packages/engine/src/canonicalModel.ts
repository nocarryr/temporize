import { Temporal } from "@js-temporal/polyfill";
import {
  type BoundEndpoint,
  type CalendarDuration,
  type CalendarDurationConstraint,
  type CalendarDurationExpression,
  type DerivedProvenance,
  type EntityId,
  type EntityKey,
  type EntityReference,
  type MomentConstraint,
  type MomentEntity,
  type TemporalSpecification,
} from "@temporize/core";
import {
  toCalendarDuration,
  toDurationConstraint,
  toMomentConstraint,
  toMomentEntity,
  type AuthoredWorkspaceDocuments,
  type DurationConstraintDocument,
  type DurationDocument,
  type MomentConstraintDocument,
  type MomentDocument,
} from "@temporize/persistence";
import { analyzeCalendarMomentModel } from "./calendarModel.js";
import type {
  CalendarMomentModelAnalysis,
  MomentOffsetResolution,
} from "./calendarModel.js";
import { parseIsoPlainDate } from "./dates.js";
import { checkExactMomentConstraintValues } from "./exactRelations.js";
import type { DerivedMomentReferenceConstraint } from "./relations.js";
import {
  checkMomentConstraints,
  deriveMomentReferenceConstraints,
} from "./relations.js";
import type { LiteralRange } from "./ranges.js";
import { analyzeMomentSpecifications } from "./specifications.js";

export type CanonicalEntityKind =
  | "moment"
  | "duration"
  | "momentConstraint"
  | "durationConstraint";

/**
 * A deeply readonly view of authored input data retained by the canonical model.
 *
 * @remarks
 * Ordinary records and arrays are copied and frozen. Temporal values retain
 * their real objects and methods; they are not promised to be runtime-frozen.
 *
 * @typeParam Value - The source value represented by the snapshot.
 */
export type DeepReadonly<Value> =
  Value extends string | number | boolean | bigint | symbol | null | undefined
    ? Value
    : Value extends Temporal.PlainDate
    ? Value
    : Value extends readonly (infer Item)[]
      ? readonly DeepReadonly<Item>[]
      : Value extends object
        ? { readonly [Key in keyof Value]: DeepReadonly<Value[Key]> }
        : Value;

/**
 * Complete authored documents for one timeline.
 *
 * @remarks
 * Supplying all pages of each array is the caller's completeness
 * responsibility. A full input may be empty; in that case the builder cannot
 * infer or return a workspace scope. Database queries are deliberately absent
 * from this boundary.
 */
export type CanonicalTemporalModelInput = AuthoredWorkspaceDocuments;

/** The common state of an interpreted canonical entity. */
export type TemporalInterpretationStatus =
  | "exact"
  | "bounded"
  | "unresolved"
  | "contradiction";

/**
 * Independent assessments of canonical analysis coverage and outcome.
 *
 * @remarks
 * These dimensions must not be inferred from one another. A partial analysis
 * may nevertheless prove a contradiction, while a complete, contradiction-free
 * analysis may leave temporal values unresolved.
 *
 * `completeness` describes whether all relevant authored information could be
 * evaluated. The builder's four input arrays, together with the
 * reference-bound relationships they author, are the scope of this assessment;
 * completeness of pagination belongs to the caller and cannot be inferred from
 * an array. A missing referenced entity is not synthesized into a canonical
 * entity; it remains an explicitly missing target, and the affected
 * relationship cannot be completely evaluated.
 *
 * `consistency` is `contradictory` when a contradiction is found, `consistent`
 * only when the available complete analysis rules contradictions out, and
 * `undetermined` when that conclusion is not established. A standalone
 * unresolved value does not itself establish inconsistency: an explicitly
 * unresolved Moment is treated like an explicitly unresolved Duration when all
 * supplied facts involving it could still be evaluated without contradiction.
 * Unresolved or partially evaluated relationships can hide contradictions and
 * therefore make consistency undetermined.
 *
 * `resolution` measures temporal results across Moments, Durations, authored
 * Moment and Duration relationships, and reference-bound relationships. Exact
 * values and consistently evaluated relationships count as resolved; bounded
 * values count as partial; unresolved or contradictory results count as
 * unresolved. The whole result is `resolved` only when every applicable item is
 * resolved, `unresolved` when none is resolved, and `partially-resolved`
 * otherwise. An empty input has no applicable items: its dimensions are
 * complete, consistent, and resolved, but it has no inferred workspace scope.
 *
 * Collision ambiguity is treated conservatively. When an existing Engine
 * result cannot be attributed to one authored category, completeness is partial
 * and consistency is not promoted to `consistent`.
 */
export interface AnalysisStatus {
  readonly completeness: "complete" | "partial";
  readonly consistency: "consistent" | "contradictory" | "undetermined";
  readonly resolution: "resolved" | "partially-resolved" | "unresolved";
}

/** A descriptive alias for the canonical model's public analysis status. */
export type CanonicalAnalysisStatus = AnalysisStatus;

/**
 * Existing Engine analysis details exposed without the legacy aggregate status.
 *
 * @remarks
 * The raw Engine contract remains unchanged. This canonical projection omits
 * only `status`, because that single string cannot express the independent
 * completeness, consistency, and resolution semantics of {@link AnalysisStatus}.
 * All other calendar, ordering, propagation, exact-check, and offset details
 * are preserved.
 */
export type CanonicalRawAnalysis = Omit<CalendarMomentModelAnalysis, "status">;

/** Whether a meaningful value is authored directly or calculated from inputs. */
export type TemporalInterpretationOrigin = "specified" | "derived";

/** A diagnostic selected for a particular canonical entity or relationship. */
export interface CanonicalDiagnostic {
  readonly severity: "unresolved" | "contradiction";
  readonly reason: string;
  readonly constraintId?: EntityId;
  readonly message?: string;
}

/**
 * A Moment's interpreted date, independent of its authored specifications.
 *
 * @remarks
 * `origin` and `conditional` are intentionally independent: authored
 * information is specified, calculated information is derived, and a derived
 * result can be conditional when the complete model is not consistent.
 */
export type CanonicalMomentInterpretation =
  | {
      readonly status: "exact";
      readonly origin: TemporalInterpretationOrigin;
      readonly conditional: boolean;
      readonly value: Temporal.PlainDate;
      readonly range: LiteralRange<Temporal.PlainDate>;
      readonly provenance: readonly DerivedProvenance[];
      readonly diagnostics: readonly CanonicalDiagnostic[];
    }
  | {
      readonly status: "bounded";
      readonly origin: TemporalInterpretationOrigin;
      readonly conditional: boolean;
      readonly range: LiteralRange<Temporal.PlainDate>;
      readonly provenance: readonly DerivedProvenance[];
      readonly diagnostics: readonly CanonicalDiagnostic[];
    }
  | {
      readonly status: "unresolved" | "contradiction";
      readonly origin: TemporalInterpretationOrigin;
      readonly conditional: boolean;
      readonly provenance: readonly DerivedProvenance[];
      readonly diagnostics: readonly CanonicalDiagnostic[];
    };

/** A reference endpoint with an explicit missing-target state. */
export type CanonicalTarget<Kind extends string, Entity> =
  | {
      readonly status: "resolved";
      readonly key: EntityReference<Kind>;
      /** The same object exposed in the corresponding categorized collection. */
      readonly entity: Entity;
    }
  | {
      readonly status: "missing";
      readonly key: EntityReference<Kind>;
    };

/**
 * A reference-bound consequence of one side of an authored Moment assertion.
 *
 * @remarks
 * It is an operational relationship, not a separately authored constraint and
 * not a calculation dependency. Both sides of a two-sided assertion retain the
 * same assertion ID, distinguished by `source.side`.
 */
export interface CanonicalMomentReferenceRelationship {
  readonly kind: "momentReferenceBound";
  readonly authoredAssertionId: EntityId;
  readonly relationship: MomentConstraint;
  readonly source: DerivedMomentReferenceConstraint["source"];
  readonly subject: CanonicalTarget<"moment", CanonicalMoment>;
  readonly reference: CanonicalTarget<"moment", CanonicalMoment>;
}

/**
 * A canonical Moment retaining its complete source document and authored data.
 *
 * @remarks
 * `authored` uses real `Temporal.PlainDate` values. Modern `specifications`
 * take precedence when legacy `date`/`assertionId` fields are also present;
 * all legacy fields remain available in `source`.
 */
export interface CanonicalMoment {
  readonly id: EntityId;
  readonly kind: "moment";
  readonly source: DeepReadonly<MomentDocument>;
  readonly authored: MomentEntity<Temporal.PlainDate>;
  readonly interpretation: CanonicalMomentInterpretation;
  /** Engine interpretation of an inline span starting at this Moment, if any. */
  readonly span?: CalendarMomentModelAnalysis["calendar"]["moments"][number]["duration"];
  /** Relationships derived from authored reference-bound endpoints. */
  readonly referenceRelationships: readonly CanonicalMomentReferenceRelationship[];
}

/** Interpreted state of an authored Duration entity. */
export type CanonicalDurationInterpretation =
  | {
      readonly status: "exact";
      readonly origin: "specified";
      readonly expression: CalendarDurationExpression;
    }
  | {
      readonly status: "bounded";
      readonly origin: "specified";
      readonly bounds: Extract<
        CalendarDuration,
        { readonly bounds: unknown }
      >["bounds"];
    }
  | {
      readonly status: "unresolved";
      readonly origin: "specified";
    };

/** A canonical authored Duration with its persistence document preserved. */
export interface CanonicalDuration {
  readonly id: EntityId;
  readonly kind: "duration";
  readonly source: DeepReadonly<DurationDocument>;
  readonly authored: CalendarDuration;
  readonly interpretation: CanonicalDurationInterpretation;
}

/** Existing Engine state for an authored Moment relationship offset. */
export interface CanonicalMomentConstraintInterpretation {
  readonly state: "consistent" | "unresolved" | "contradiction";
  readonly offset?: MomentOffsetResolution;
  readonly diagnostics: readonly CanonicalDiagnostic[];
}

/** A canonical authored Moment relationship and its resolved endpoints. */
export interface CanonicalMomentConstraint {
  readonly id: EntityId;
  readonly kind: "momentConstraint";
  readonly source: DeepReadonly<MomentConstraintDocument>;
  readonly authored: MomentConstraint;
  readonly subject: CanonicalTarget<"moment", CanonicalMoment>;
  readonly reference: CanonicalTarget<"moment", CanonicalMoment>;
  readonly interpretation: CanonicalMomentConstraintInterpretation;
}

/** Existing Engine state for an authored Duration relationship. */
export interface CanonicalDurationConstraintInterpretation {
  readonly state: "consistent" | "unresolved" | "contradiction";
  readonly diagnostics: readonly CanonicalDiagnostic[];
}

/** A canonical authored Duration relationship and its resolved endpoints. */
export interface CanonicalDurationConstraint {
  readonly id: EntityId;
  readonly kind: "durationConstraint";
  readonly source: DeepReadonly<DurationConstraintDocument>;
  readonly authored: CalendarDurationConstraint;
  readonly start: CanonicalTarget<"moment", CanonicalMoment>;
  readonly end: CanonicalTarget<"moment", CanonicalMoment>;
  readonly duration: CanonicalTarget<"duration", CanonicalDuration>;
  readonly interpretation: CanonicalDurationConstraintInterpretation;
}

/** The union of authored entities represented by the canonical model. */
export type CanonicalEntity =
  | CanonicalMoment
  | CanonicalDuration
  | CanonicalMomentConstraint
  | CanonicalDurationConstraint;

/** A structurally keyed, accurately optional lookup over canonical entities. */
export interface CanonicalEntityLookup {
  get(key: EntityKey<"moment">): CanonicalMoment | undefined;
  get(key: EntityKey<"duration">): CanonicalDuration | undefined;
  get(
    key: EntityKey<"momentConstraint">,
  ): CanonicalMomentConstraint | undefined;
  get(
    key: EntityKey<"durationConstraint">,
  ): CanonicalDurationConstraint | undefined;
  get(key: EntityKey<CanonicalEntityKind>): CanonicalEntity | undefined;
  has(key: EntityKey<CanonicalEntityKind>): boolean;
}

/** Persistence scope common to all supplied documents. */
export interface CanonicalWorkspaceScope {
  readonly ownerId: MomentDocument["ownerId"];
  readonly projectId: MomentDocument["projectId"];
  readonly timelineId: MomentDocument["timelineId"];
}

/**
 * Engine-owned authoritative interpretation of complete authored workspace data.
 *
 * @remarks
 * All consumer-visible arrays and ordinary objects are TypeScript-readonly and
 * runtime-frozen, and the builder does not retain aliases to supplied input.
 * `lookup` uses private per-kind indexes rather than exposing a mutable `Map`.
 * Categorized entries and lookup results are the same JavaScript objects.
 * Temporal values are retained as actual `Temporal.PlainDate` instances and
 * are not promised to be runtime-frozen.
 *
 * Missing relationship targets remain represented. Derivation is limited to
 * the existing Engine calendar/order analysis; it does not validate or redesign
 * those algorithms. Empty inputs are valid and have no inferred scope.
 */
export interface CanonicalTemporalModel {
  /** Present only when at least one authored document supplied workspace scope. */
  readonly scope?: CanonicalWorkspaceScope;
  /** Independent canonical analysis assessments; never the legacy Engine status. */
  readonly status: AnalysisStatus;
  /** Authored Moments in the supplied order, including unresolved entries. */
  readonly moments: readonly CanonicalMoment[];
  /** Authored Durations in the supplied order, including unresolved entries. */
  readonly durations: readonly CanonicalDuration[];
  /** Authored Moment relationships, including missing endpoint information. */
  readonly momentConstraints: readonly CanonicalMomentConstraint[];
  /** Authored Duration relationships, including missing endpoint information. */
  readonly durationConstraints: readonly CanonicalDurationConstraint[];
  /**
   * Reference-bound relationships, including both sides of an assertion.
   * These consequences participate in analysis resolution independently of
   * the authored Moment and Duration relationship categories.
   */
  readonly referenceRelationships: readonly CanonicalMomentReferenceRelationship[];
  readonly lookup: CanonicalEntityLookup;
  /**
   * Existing Engine analysis details for advanced consumers, excluding only
   * the legacy aggregate `status` and preserved without algorithmic changes.
   */
  readonly analysis: CanonicalRawAnalysis;
}

interface MutableCanonicalMoment {
  readonly id: EntityId;
  readonly kind: "moment";
  readonly source: DeepReadonly<MomentDocument>;
  readonly authored: MomentEntity<Temporal.PlainDate>;
  readonly interpretation: CanonicalMomentInterpretation;
  readonly span?: CalendarMomentModelAnalysis["calendar"]["moments"][number]["duration"];
  referenceRelationships: CanonicalMomentReferenceRelationship[];
}

interface ScopeDocument {
  readonly ownerId: MomentDocument["ownerId"];
  readonly projectId: MomentDocument["projectId"];
  readonly timelineId: MomentDocument["timelineId"];
}

/**
 * Builds the canonical model from already-fetched authored documents.
 *
 * @param input - The four complete, paginated authored collections for one timeline.
 * @returns A deterministic, isolated, runtime-frozen canonical model.
 * @throws `RangeError` for malformed ISO dates.
 * @throws If IDs, workspace scope, or duplicate same-kind identities are
 * malformed, or if the existing Persistence or Engine conversion/analysis
 * rejects the authored data.
 * @remarks
 * Missing referenced entities are valid unresolved information, not failures.
 * The builder performs no database or Presentation work.
 * @see {@link CanonicalTemporalModel}
 */
export function buildCanonicalTemporalModel(
  input: CanonicalTemporalModelInput,
): CanonicalTemporalModel {
  const scope = validateScope(input);

  const momentSources = input.moments.map((source) => ({
    source,
    snapshot: snapshot(source),
    authored: convertMoment(toMomentEntity(source)),
  }));
  const durationSources = input.durations.map((source) => ({
    source,
    snapshot: snapshot(source),
    authored: snapshot(toCalendarDuration(source)),
  }));
  const momentConstraintSources = input.momentConstraints.map((source) => ({
    source,
    snapshot: snapshot(source),
    authored: snapshot(toMomentConstraint(source)),
  }));
  const durationConstraintSources = input.durationConstraints.map((source) => ({
    source,
    snapshot: snapshot(source),
    authored: snapshot(toDurationConstraint(source)),
  }));

  ensureUnique(momentSources.map(({ authored }) => authored.id), "Moment");
  ensureUnique(durationSources.map(({ authored }) => authored.id), "Duration");
  ensureUnique(
    momentConstraintSources.map(({ authored }) => authored.id),
    "Moment constraint",
  );
  ensureUnique(
    durationConstraintSources.map(({ authored }) => authored.id),
    "Duration constraint",
  );

  const momentMap = new Map(
    momentSources.map(({ authored }) => [authored.id, authored] as const),
  );
  const durationMap = new Map(
    durationSources.map(({ authored }) => [authored.id, authored] as const),
  );
  const analysis = analyzeCalendarMomentModel(
    momentMap,
    durationMap,
    durationConstraintSources.map(({ authored }) => authored),
    momentConstraintSources.map(({ authored }) => authored),
  );

  const calendarById = new Map(
    analysis.calendar.moments.map((entry) => [entry.moment.id, entry] as const),
  );
  const propagatedById = new Map(
    analysis.orderRangePropagation.momentRanges.map((entry) => [
      entry.moment.id,
      entry,
    ] as const),
  );
  const assertionIds = new Set(
    momentSources.flatMap(({ authored }) =>
      authored.specifications.map((specification) => specification.id),
    ),
  );
  const momentConstraintIds = new Set(
    momentConstraintSources.map(({ authored }) => authored.id),
  );
  const durationConstraintIds = new Set(
    durationConstraintSources.map(({ authored }) => authored.id),
  );
  const ambiguousAnalysisIds = new Set(
    [
      ...assertionIds,
      ...momentConstraintIds,
      ...durationConstraintIds,
    ].filter((id) =>
      Number(momentConstraintIds.has(id)) +
        Number(durationConstraintIds.has(id)) +
        Number(assertionIds.has(id)) > 1,
    ),
  );
  const moments: MutableCanonicalMoment[] = momentSources.map(
    ({ snapshot, authored }) => {
      const calendar = calendarById.get(authored.id);
      const propagated = propagatedById.get(authored.id);
      return {
        id: authored.id,
        kind: "moment",
        source: snapshot,
        authored,
        interpretation: interpretMoment(
          authored,
          calendar,
          propagated,
          analysis,
          ambiguousAnalysisIds,
        ),
        ...(calendar?.duration === undefined ? {} : { span: calendar.duration }),
        referenceRelationships: [],
      };
    },
  );
  const momentEntries = new Map(moments.map((entry) => [entry.id, entry]));

  const referenceRelationships = moments.flatMap((moment) =>
    deriveMomentReferenceConstraints(moment.authored).map((derived) => ({
      kind: "momentReferenceBound" as const,
      authoredAssertionId: derived.source.assertionId,
      relationship: derived.constraint,
      source: derived.source,
      subject: target(momentEntries, derived.constraint.subject),
      reference: target(momentEntries, derived.constraint.reference),
    })),
  );
  for (const relationship of referenceRelationships) {
    momentEntries
      .get(relationship.source.moment.id)!
      .referenceRelationships.push(relationship);
  }

  const durations: CanonicalDuration[] = durationSources.map(
    ({ snapshot, authored }) => ({
      id: authored.id,
      kind: "duration",
      source: snapshot,
      authored,
      interpretation: "unresolved" in authored
        ? { status: "unresolved", origin: "specified" }
        : "bounds" in authored
          ? {
              status: "bounded",
              origin: "specified",
              bounds: authored.bounds,
            }
          : {
              status: "exact",
              origin: "specified",
              expression: authored.expression,
            },
    }),
  );
  const durationEntries = new Map(
    durations.map((entry) => [entry.id, entry] as const),
  );
  const ambiguousConstraintIds = new Set(
    [...momentConstraintIds].filter((id) => durationConstraintIds.has(id)),
  );
  const momentConstraints: CanonicalMomentConstraint[] =
    momentConstraintSources.map(({ snapshot, authored }) => ({
      id: authored.id,
      kind: "momentConstraint",
      source: snapshot,
      authored,
      subject: target(momentEntries, authored.subject),
      reference: target(momentEntries, authored.reference),
      interpretation: interpretMomentConstraint(
        authored,
        analysis,
        momentMap,
        momentConstraintSources.map(({ authored: entry }) => entry),
        assertionIds.has(authored.id),
        ambiguousConstraintIds.has(authored.id),
      ),
    }));
  const durationConstraints: CanonicalDurationConstraint[] =
    durationConstraintSources.map(({ snapshot, authored }) => {
      const diagnostics = [
        ...durationConstraintDiagnostics(
          authored,
          analysis,
          assertionIds.has(authored.id),
          ambiguousConstraintIds.has(authored.id),
        ),
      ];
      const missing =
        !momentEntries.has(authored.start.id) ||
        !momentEntries.has(authored.end.id) ||
        !durationEntries.has(authored.duration.id);
      return {
        id: authored.id,
        kind: "durationConstraint",
        source: snapshot,
        authored,
        start: target(momentEntries, authored.start),
        end: target(momentEntries, authored.end),
        duration: target(durationEntries, authored.duration),
        interpretation: {
          state: diagnostics.some(
            (diagnostic) => diagnostic.severity === "contradiction",
          )
            ? "contradiction"
            : missing || diagnostics.length > 0
              ? "unresolved"
              : "consistent",
          diagnostics,
        },
      };
    });

  const lookup = createLookup(
    moments,
    durations,
    momentConstraints,
    durationConstraints,
  );
  const { status: legacyStatus, ...publicAnalysis } = analysis;
  const model: CanonicalTemporalModel = {
    ...(scope === undefined ? {} : { scope }),
    status: canonicalAnalysisStatus(
      analysis,
      legacyStatus,
      moments,
      durations,
      momentConstraints,
      durationConstraints,
      referenceRelationships,
      ambiguousAnalysisIds,
    ),
    moments,
    durations,
    momentConstraints,
    durationConstraints,
    referenceRelationships,
    lookup,
    analysis: publicAnalysis,
  };
  freezeGraph(model);
  return model;
}

type ResolutionContribution = "resolved" | "partial" | "unresolved";

function canonicalAnalysisStatus(
  analysis: CanonicalRawAnalysis,
  legacyStatus: CalendarMomentModelAnalysis["status"],
  moments: readonly CanonicalMoment[],
  durations: readonly CanonicalDuration[],
  momentConstraints: readonly CanonicalMomentConstraint[],
  durationConstraints: readonly CanonicalDurationConstraint[],
  referenceRelationships: readonly CanonicalMomentReferenceRelationship[],
  ambiguousAnalysisIds: ReadonlySet<EntityId>,
): AnalysisStatus {
  const contributions: ResolutionContribution[] = [
    ...moments.map(momentResolution),
    ...durations.map((duration): ResolutionContribution => {
      if (duration.interpretation.status === "exact") return "resolved";
      return duration.interpretation.status === "bounded"
        ? "partial"
        : "unresolved";
    }),
    ...moments.flatMap((moment): ResolutionContribution[] => {
      if (moment.span === undefined) return [];
      if (moment.span.kind === "exact") return ["resolved"];
      return moment.span.kind === "bounded" ? ["partial"] : ["unresolved"];
    }),
    ...momentConstraints.map(
      (constraint): ResolutionContribution =>
        constraint.interpretation.state === "consistent"
          ? "resolved"
          : "unresolved",
    ),
    ...durationConstraints.map(
      (constraint): ResolutionContribution =>
        constraint.interpretation.state === "consistent"
          ? "resolved"
          : "unresolved",
    ),
    ...referenceRelationships.map(
      (relationship): ResolutionContribution =>
        referenceRelationshipResolution(
          relationship,
          analysis,
          ambiguousAnalysisIds,
        ),
    ),
  ];
  const incomplete =
    momentConstraints.some(hasMissingTarget) ||
    durationConstraints.some(hasMissingTarget) ||
    referenceRelationships.some(
      (relationship) =>
        relationship.subject.status === "missing" ||
        relationship.reference.status === "missing",
    ) ||
    moments.some(
      (moment) =>
        hasIncompleteDiagnostic(moment.interpretation.diagnostics) ||
        moment.span?.kind === "unresolved" &&
          moment.span.reason === "unsupported-evaluation",
    ) ||
    momentConstraints.some((constraint) =>
      hasIncompleteDiagnostic(constraint.interpretation.diagnostics),
    ) ||
    durationConstraints.some((constraint) =>
      hasIncompleteDiagnostic(constraint.interpretation.diagnostics),
    );
  const canonicalContradiction =
    momentConstraints.some(
      (constraint) => constraint.interpretation.state === "contradiction",
    ) ||
    durationConstraints.some(
      (constraint) => constraint.interpretation.state === "contradiction",
    ) ||
    moments.some(
      (moment) =>
        moment.span?.kind === "contradiction" ||
        momentHasAuthoredContradiction(moment) ||
        (moment.interpretation.status === "contradiction" &&
          moment.interpretation.diagnostics.some(
            (diagnostic) => diagnostic.severity === "contradiction",
          )),
    ) ||
    referenceRelationships.some((relationship) =>
      referenceRelationshipContradiction(
        relationship,
        analysis,
        ambiguousAnalysisIds,
      ),
    );
  const contradictory =
    canonicalContradiction ||
    !incomplete && legacyStatus === "contradiction";
  const consistencyUndetermined =
    incomplete ||
    moments.some((moment) => moment.span?.kind === "unresolved") ||
    momentConstraints.some(
      (constraint) => constraint.interpretation.state === "unresolved",
    ) ||
    durationConstraints.some(
      (constraint) => constraint.interpretation.state === "unresolved",
    ) ||
    referenceRelationships.some(
      (relationship) =>
        referenceRelationshipResolution(
          relationship,
          analysis,
          ambiguousAnalysisIds,
        ) === "unresolved",
    );
  const resolvedCount = contributions.filter(
    (contribution) => contribution === "resolved",
  ).length;
  return {
    completeness: incomplete ? "partial" : "complete",
    consistency: contradictory
      ? "contradictory"
      : consistencyUndetermined
        ? "undetermined"
        : "consistent",
    resolution:
      contributions.length === 0 || resolvedCount === contributions.length
        ? "resolved"
        : resolvedCount > 0 ||
            contributions.some((contribution) => contribution === "partial")
          ? "partially-resolved"
          : "unresolved",
  };
}

function hasIncompleteDiagnostic(
  diagnostics: readonly CanonicalDiagnostic[],
): boolean {
  return diagnostics.some(
    (diagnostic) =>
      diagnostic.reason === "ambiguous-analysis-identity" ||
      diagnostic.reason === "unsupported-evaluation",
  );
}

function hasMissingTarget(
  constraint:
    | CanonicalMomentConstraint
    | CanonicalDurationConstraint,
): boolean {
  return constraint.kind === "momentConstraint"
    ? constraint.subject.status === "missing" ||
        constraint.reference.status === "missing"
    : constraint.start.status === "missing" ||
        constraint.end.status === "missing" ||
        constraint.duration.status === "missing";
}

function momentResolution(moment: CanonicalMoment): ResolutionContribution {
  if (moment.interpretation.status === "exact") return "resolved";
  if (moment.interpretation.status === "bounded") return "partial";
  if (moment.interpretation.status === "unresolved") return "unresolved";

  const authored = analyzeMomentSpecifications(
    moment.authored.specifications,
    (left, right) => Temporal.PlainDate.compare(left, right),
  );
  if (authored.kind === "contradiction") return "unresolved";
  const range =
    authored.kind === "feasible" ? authored.range : authored.knownRange;
  if (range === undefined) return "unresolved";
  return singleDate(range) === undefined ? "partial" : "resolved";
}

function momentHasAuthoredContradiction(moment: CanonicalMoment): boolean {
  return analyzeMomentSpecifications(
    moment.authored.specifications,
    (left, right) => Temporal.PlainDate.compare(left, right),
  ).kind === "contradiction";
}

function referenceRelationshipResolution(
  relationship: CanonicalMomentReferenceRelationship,
  analysis: CanonicalRawAnalysis,
  ambiguousAnalysisIds: ReadonlySet<EntityId>,
): ResolutionContribution {
  if (
    relationship.subject.status === "missing" ||
    relationship.reference.status === "missing"
  ) {
    return "unresolved";
  }
  if (
    referenceRelationshipContradiction(
      relationship,
      analysis,
      ambiguousAnalysisIds,
    )
  ) {
    return "unresolved";
  }
  if (
    relationship.subject.entity.interpretation.diagnostics.some(
      (diagnostic) =>
        diagnostic.constraintId === relationship.authoredAssertionId,
    ) ||
    relationship.reference.entity.interpretation.diagnostics.some(
      (diagnostic) =>
        diagnostic.constraintId === relationship.authoredAssertionId,
    )
  ) {
    return "unresolved";
  }
  const states = [
    momentResolution(relationship.subject.entity),
    momentResolution(relationship.reference.entity),
  ];
  if (states.every((state) => state === "resolved")) {
    return "resolved";
  }
  if (states.some((state) => state !== "unresolved")) {
    return "partial";
  }
  return "unresolved";
}

function referenceRelationshipContradiction(
  relationship: CanonicalMomentReferenceRelationship,
  analysis: CanonicalRawAnalysis,
  ambiguousAnalysisIds: ReadonlySet<EntityId>,
): boolean {
  if (ambiguousAnalysisIds.has(relationship.authoredAssertionId)) return false;
  const id = relationship.authoredAssertionId;
  return (
    (analysis.exactOrderChecks.kind === "contradiction" &&
      analysis.exactOrderChecks.conflicts.some(
        (conflict) =>
          conflict.constraintId === id &&
          conflict.subject.id === relationship.relationship.subject.id &&
          conflict.reference.id === relationship.relationship.reference.id &&
          conflict.relation === relationship.relationship.relation,
      )) ||
    (analysis.orderRangePropagation.kind === "contradiction" &&
      analysis.orderRangePropagation.conflicts.some(
        (conflict) =>
          conflict.constraintIds.includes(id) &&
          conflict.moment.id === relationship.relationship.subject.id,
      ))
  );
}

function convertMoment(
  authored: MomentEntity<string>,
): MomentEntity<Temporal.PlainDate> {
  const specifications = authored.specifications.map(
    (specification): TemporalSpecification<Temporal.PlainDate, "moment"> => {
      if (specification.kind === "exact") {
        return {
          ...specification,
          value: parseIsoPlainDate(specification.value),
          provenance: snapshot(specification.provenance),
        };
      }
      if (specification.kind === "unresolved") {
        return {
          ...specification,
          provenance: snapshot(specification.provenance),
        };
      }
      const convert = (
        endpoint: BoundEndpoint<string, "moment">,
      ): BoundEndpoint<Temporal.PlainDate, "moment"> =>
        endpoint.kind === "reference"
          ? {
              ...endpoint,
              reference: snapshot(endpoint.reference),
              ...(endpoint.offset === undefined
                ? {}
                : { offset: snapshot(endpoint.offset) }),
            }
          : {
              ...endpoint,
              value: parseIsoPlainDate(endpoint.value),
            };
      const minimum = specification.range.minimum;
      const maximum = specification.range.maximum;
      if (minimum === undefined && maximum === undefined) {
        throw new Error("Bounded Moment specification has no endpoints.");
      }
      return {
        ...specification,
        provenance: snapshot(specification.provenance),
        range: minimum === undefined
          ? { maximum: convert(maximum!) }
          : {
              minimum: convert(minimum),
              ...(maximum === undefined ? {} : { maximum: convert(maximum) }),
            },
      };
    },
  );
  return {
    id: authored.id,
    kind: "moment",
    name: authored.name,
    specifications,
    ...(authored.duration === undefined
      ? {}
      : { duration: snapshot(authored.duration) }),
  };
}

function interpretMoment(
  moment: MomentEntity<Temporal.PlainDate>,
  calendar: CalendarMomentModelAnalysis["calendar"]["moments"][number] | undefined,
  propagated:
    | CalendarMomentModelAnalysis["orderRangePropagation"]["momentRanges"][number]
    | undefined,
  model: CalendarMomentModelAnalysis,
  ambiguousAnalysisIds: ReadonlySet<EntityId>,
): CanonicalMomentInterpretation {
  const authored = analyzeMomentSpecifications(
    moment.specifications,
    (left, right) => Temporal.PlainDate.compare(left, right),
  );
  const diagnostics = momentDiagnostics(
    moment.id,
    model,
    ambiguousAnalysisIds,
  );
  const authoredContradiction = authored.kind === "contradiction";
  const propagatedContradiction =
    propagated?.kind === "contradiction" &&
    !propagated.assertionIds.some((id) => ambiguousAnalysisIds.has(id)) &&
    !propagated.constraintIds.some((id) => ambiguousAnalysisIds.has(id));
  const calendarContradiction = diagnostics.some(
    (diagnostic) => diagnostic.severity === "contradiction",
  );
  if (authoredContradiction || propagatedContradiction || calendarContradiction) {
    return {
      status: "contradiction",
      origin:
        propagatedContradiction || (calendarContradiction && !authoredContradiction)
          ? "derived"
          : "specified",
      conditional: false,
      provenance: derivedProvenance(calendar, propagated),
      diagnostics,
    };
  }

  if (calendar?.derived !== undefined) {
    return {
      status: "exact",
      origin: "derived",
      conditional: model.status !== "consistent",
      value: calendar.derived.value,
      range: singletonRange(calendar.derived.value),
      provenance: calendar.derived.provenance,
      diagnostics,
    };
  }
  const derivedRange = calendar?.bounded?.range ??
    (propagated?.kind === "feasible" &&
    (propagated.constraintIds.length > 0 ||
      (propagated.derivedFrom?.length ?? 0) > 0)
      ? propagated.range
      : undefined);
  if (derivedRange !== undefined) {
    const exact = singleDate(derivedRange);
    const provenance = calendar?.bounded?.provenance ??
      derivedProvenance(calendar, propagated);
    return exact === undefined
      ? {
          status: "bounded",
          origin: "derived",
          conditional: model.status !== "consistent",
          range: derivedRange,
          provenance,
          diagnostics,
        }
      : {
          status: "exact",
          origin: "derived",
          conditional: model.status !== "consistent",
          value: exact,
          range: derivedRange,
          provenance,
          diagnostics,
        };
  }

  const authoredRange = authored.kind === "feasible"
    ? authored.range
    : authored.kind === "unresolved"
      ? authored.knownRange
      : undefined;
  if (authoredRange === undefined) {
    return {
      status: "unresolved",
      origin: "specified",
      conditional: false,
      provenance: [],
      diagnostics,
    };
  }
  const exact = singleDate(authoredRange);
  return exact === undefined
    ? {
        status: "bounded",
        origin: "specified",
        conditional: false,
        range: authoredRange,
        provenance: [],
        diagnostics,
      }
    : {
        status: "exact",
        origin: "specified",
        conditional: false,
        value: exact,
        range: authoredRange,
        provenance: [],
        diagnostics,
      };
}

function momentDiagnostics(
  id: EntityId,
  analysis: CalendarMomentModelAnalysis,
  ambiguousAnalysisIds: ReadonlySet<EntityId>,
): CanonicalDiagnostic[] {
  const diagnostics = [
    ...analysis.calendar.contradictions
      .filter(
        (issue) =>
          issue.momentId === id &&
          !isSpanDiagnostic(issue.reason, issue.constraintId, issue.message),
      )
      .map((issue) => ({
        severity: issue.constraintId !== undefined &&
          ambiguousAnalysisIds.has(issue.constraintId)
          ? "unresolved" as const
          : "contradiction" as const,
        reason: issue.constraintId !== undefined &&
          ambiguousAnalysisIds.has(issue.constraintId)
          ? "ambiguous-analysis-identity"
          : issue.reason,
        ...(issue.constraintId === undefined
          ? {}
          : { constraintId: issue.constraintId }),
        ...(issue.message === undefined ? {} : { message: issue.message }),
      })),
    ...analysis.calendar.unresolved
      .filter(
        (issue) =>
          issue.momentId === id &&
          !isSpanDiagnostic(issue.reason, issue.constraintId, issue.message),
      )
      .map((issue) => ({
        severity: "unresolved" as const,
        reason: issue.constraintId !== undefined &&
          ambiguousAnalysisIds.has(issue.constraintId)
          ? "ambiguous-analysis-identity"
          : issue.reason,
        ...(issue.constraintId === undefined
          ? {}
          : { constraintId: issue.constraintId }),
        ...(issue.message === undefined ? {} : { message: issue.message }),
      })),
  ];
  const unique = new Map<string, CanonicalDiagnostic>();
  for (const diagnostic of diagnostics) {
    unique.set(
      [
        diagnostic.severity,
        diagnostic.reason,
        diagnostic.constraintId ?? "",
        diagnostic.message ?? "",
      ].join("\u0000"),
      diagnostic,
    );
  }
  return [...unique.values()];
}

function isSpanDiagnostic(
  reason: string,
  constraintId: EntityId | undefined,
  message: string | undefined,
): boolean {
  if (constraintId !== undefined) return false;
  return reason === "unresolved-moment-duration" ||
    (reason === "unsupported-evaluation" && message === undefined) ||
    (reason === "incompatible-specifications" &&
      message === "Moment duration produces an empty end range.");
}

function derivedProvenance(
  calendar: CalendarMomentModelAnalysis["calendar"]["moments"][number] | undefined,
  propagated:
    | CalendarMomentModelAnalysis["orderRangePropagation"]["momentRanges"][number]
    | undefined,
): readonly DerivedProvenance[] {
  if (calendar?.derived !== undefined) return calendar.derived.provenance;
  if (calendar?.bounded !== undefined) return calendar.bounded.provenance;
  if (propagated === undefined) return [];
  const inputs: EntityReference[] = [
    ...propagated.assertionIds.map((id) => ({ kind: "assertion", id })),
    ...propagated.constraintIds.map((id) => ({ kind: "constraint", id })),
    ...(propagated.derivedFrom ?? []),
  ];
  return [{
    kind: "derived",
    inputs,
    method: "moment-range-propagation",
  }];
}

function interpretMomentConstraint(
  constraint: MomentConstraint,
  analysis: CalendarMomentModelAnalysis,
  moments: ReadonlyMap<EntityId, MomentEntity<Temporal.PlainDate>>,
  authoredConstraints: readonly MomentConstraint[],
  assertionIdCollision: boolean,
  constraintIdCollision: boolean,
): CanonicalMomentConstraintInterpretation {
  const offset = analysis.offsets.find(
    (item) => item.constraintId === constraint.id,
  );
  const orderContradiction =
    analysis.orderConsistency.kind === "contradiction" &&
    analysis.orderConsistency.conflicts.some((conflict) =>
      conflict.constraintIds.includes(constraint.id));
  const exactContradiction =
    analysis.exactOrderChecks.kind === "contradiction" &&
    analysis.exactOrderChecks.conflicts.some(
      (conflict) => conflict.constraintId === constraint.id,
    );
  const rangeContradiction =
    analysis.orderRangePropagation.kind === "contradiction" &&
    analysis.orderRangePropagation.conflicts.some((conflict) =>
      conflict.constraintIds.includes(constraint.id));
  const exactUnresolved =
    analysis.exactOrderChecks.kind !== "consistent" &&
    analysis.exactOrderChecks.unresolvedConstraintIds.includes(constraint.id);
  if (assertionIdCollision || constraintIdCollision) {
    const directExact = checkExactMomentConstraintValues(
      moments,
      [constraint],
      (left, right) => Temporal.PlainDate.compare(left, right),
    );
    const directOrder = checkMomentConstraints(authoredConstraints);
    const contradiction = directExact.kind === "contradiction" ||
      (directOrder.kind === "contradiction" &&
        directOrder.conflicts.some((conflict) =>
          conflict.constraintIds.includes(constraint.id)));
    const offsetUncertain = constraint.offset !== undefined &&
      offset?.state !== "consistent";
    if (
      !contradiction &&
      directExact.kind === "consistent" &&
      !offsetUncertain &&
      constraint.offset === undefined
    ) {
      return {
        state: "consistent",
        diagnostics: [],
      };
    }
    return {
      state: contradiction ? "contradiction" : "unresolved",
      diagnostics: contradiction
        ? [{
            severity: "contradiction",
            reason: directExact.kind === "contradiction"
              ? "exact-values-violate-relation"
              : "strict-order-cycle",
            constraintId: constraint.id,
          }]
        : [{
            severity: "unresolved",
            reason: "ambiguous-analysis-identity",
            constraintId: constraint.id,
            message:
              "A matching assertion or other constraint ID makes the existing ID-only Engine analysis non-attributable to this relationship.",
          }],
    };
  }
  const diagnostics = [
    ...(orderContradiction
      ? [{ severity: "contradiction" as const, reason: "strict-order-cycle", constraintId: constraint.id }]
      : []),
    ...(exactContradiction
      ? [{ severity: "contradiction" as const, reason: "exact-values-violate-relation", constraintId: constraint.id }]
      : []),
    ...(rangeContradiction
      ? [{ severity: "contradiction" as const, reason: "empty-propagated-range", constraintId: constraint.id }]
      : []),
    ...(exactUnresolved
      ? [{ severity: "unresolved" as const, reason: "unresolved-endpoint-value", constraintId: constraint.id }]
      : []),
  ];
  return {
    state:
      orderContradiction || exactContradiction || rangeContradiction
        ? "contradiction"
        : offset?.state === "contradiction"
          ? "contradiction"
          : offset?.state === "unresolved" || exactUnresolved
            ? "unresolved"
            : "consistent",
    ...(offset === undefined ? {} : { offset }),
    diagnostics,
  };
}

function durationConstraintDiagnostics(
  constraint: CalendarDurationConstraint,
  analysis: CalendarMomentModelAnalysis,
  assertionIdCollision: boolean,
  constraintIdCollision: boolean,
): CanonicalDiagnostic[] {
  if (assertionIdCollision || constraintIdCollision) {
    const matching = [
      ...analysis.calendar.contradictions,
      ...analysis.calendar.unresolved,
    ].filter((issue) =>
      issue.constraintId === constraint.id &&
      (issue.momentId === undefined ||
        issue.momentId === constraint.start.id ||
        issue.momentId === constraint.end.id),
    );
    if (matching.length > 0) {
      return [{
        severity: "unresolved",
        reason: "ambiguous-analysis-identity",
        constraintId: constraint.id,
        message:
          "A matching assertion or other constraint ID makes the existing ID-only Engine diagnostics non-attributable to this relationship.",
      }];
    }
    return [];
  }
  return [
    ...analysis.calendar.contradictions
      .filter((issue) => issue.constraintId === constraint.id)
      .map((issue) => ({
        severity: "contradiction" as const,
        reason: issue.reason,
        constraintId: constraint.id,
        ...(issue.message === undefined ? {} : { message: issue.message }),
      })),
    ...analysis.calendar.unresolved
      .filter((issue) => issue.constraintId === constraint.id)
      .map((issue) => ({
        severity: "unresolved" as const,
        reason: issue.reason,
        constraintId: constraint.id,
        ...(issue.message === undefined ? {} : { message: issue.message }),
      })),
  ];
}

function target<Kind extends string, Entity extends EntityKey<Kind>>(
  entries: ReadonlyMap<EntityId, Entity>,
  key: EntityReference<Kind>,
): CanonicalTarget<Kind, Entity> {
  const entity = entries.get(key.id);
  return entity === undefined
    ? { status: "missing", key }
    : { status: "resolved", key, entity };
}

function createLookup(
  moments: readonly CanonicalMoment[],
  durations: readonly CanonicalDuration[],
  momentConstraints: readonly CanonicalMomentConstraint[],
  durationConstraints: readonly CanonicalDurationConstraint[],
): CanonicalEntityLookup {
  const momentMap = new Map(moments.map((entry) => [entry.id, entry] as const));
  const durationMap = new Map(
    durations.map((entry) => [entry.id, entry] as const),
  );
  const momentConstraintMap = new Map(
    momentConstraints.map((entry) => [entry.id, entry] as const),
  );
  const durationConstraintMap = new Map(
    durationConstraints.map((entry) => [entry.id, entry] as const),
  );
  const maps = {
    moment: momentMap,
    duration: durationMap,
    momentConstraint: momentConstraintMap,
    durationConstraint: durationConstraintMap,
  };
  const get = (key: EntityKey<CanonicalEntityKind>): CanonicalEntity | undefined =>
    maps[key.kind].get(key.id);
  return Object.freeze({
    get,
    has: (key: EntityKey<CanonicalEntityKind>) => get(key) !== undefined,
  }) as CanonicalEntityLookup;
}

function validateScope(
  input: CanonicalTemporalModelInput,
): CanonicalWorkspaceScope | undefined {
  const documents: readonly ScopeDocument[] = [
    ...input.moments,
    ...input.durations,
    ...input.momentConstraints,
    ...input.durationConstraints,
  ];
  const first = documents[0];
  if (first === undefined) return undefined;
  if (
    documents.some(
      (document) =>
        document.ownerId !== first.ownerId ||
        document.projectId !== first.projectId ||
        document.timelineId !== first.timelineId,
    )
  ) {
    throw new Error(
      "Canonical model input must contain documents from one owner, project, and timeline.",
    );
  }
  return snapshot({
    ownerId: first.ownerId,
    projectId: first.projectId,
    timelineId: first.timelineId,
  });
}

function ensureUnique(ids: readonly EntityId[], category: string): void {
  const seen = new Set<EntityId>();
  for (const id of ids) {
    if (seen.has(id)) {
      throw new Error(`Duplicate ${category} ID ${id}.`);
    }
    seen.add(id);
  }
}

function singletonRange(
  value: Temporal.PlainDate,
): LiteralRange<Temporal.PlainDate> {
  return {
    lower: { value, inclusive: true },
    upper: { value, inclusive: true },
  };
}

function singleDate(
  range: LiteralRange<Temporal.PlainDate>,
): Temporal.PlainDate | undefined {
  return range.lower?.inclusive === true &&
    range.upper?.inclusive === true &&
    range.lower.value.equals(range.upper.value)
    ? range.lower.value
    : undefined;
}

function snapshot<Value>(value: Value): DeepReadonly<Value> {
  return freezeGraph(copyValue(value));
}

function copyValue<Value>(value: Value): DeepReadonly<Value> {
  if (value === null || typeof value !== "object") {
    return value as DeepReadonly<Value>;
  }
  if (value instanceof Temporal.PlainDate) {
    return value as DeepReadonly<Value>;
  }
  if (Array.isArray(value)) {
    const clone: unknown[] = [];
    for (const item of value as readonly unknown[]) clone.push(copyValue(item));
    return clone as DeepReadonly<Value>;
  }
  const clone: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    clone[key] = copyValue(item);
  }
  return clone as DeepReadonly<Value>;
}

function freezeGraph<Value>(value: Value): Value {
  const visited = new Set<object>();
  const freeze = (current: unknown): void => {
    if (
      current === null ||
      (typeof current !== "object" && typeof current !== "function") ||
      current instanceof Temporal.PlainDate ||
      visited.has(current)
    ) {
      return;
    }
    visited.add(current);
    if (typeof current === "object") {
      const record = current as Record<string, unknown>;
      for (const nested of Object.values(record)) freeze(nested);
    }
    Object.freeze(current);
  };
  freeze(value);
  return value;
}
