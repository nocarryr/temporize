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
import { singleDateInRange } from "./calendarResolution.js";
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
 * evaluated. Unevaluable relationships or spans, missing targets, unsupported
 * evaluation, and ambiguous attribution make coverage partial. Standalone
 * authored unresolved values can be fully examined without being resolved.
 * The four input arrays and their reference-bound relationships define this
 * assessment's scope; pagination completeness belongs to the caller.
 *
 * `consistency` is `contradictory` when the Engine proves unsatisfiability,
 * `consistent` when it establishes satisfiability, and `undetermined` when
 * neither conclusion is established. It is independent of completeness:
 * unrelated incomplete analysis does not erase an established conclusion,
 * but incomplete evaluation is not itself evidence of satisfiability.
 * A standalone unresolved value does not itself establish inconsistency: an
 * explicitly unresolved Moment is treated like an explicitly unresolved
 * Duration when all supplied facts involving it could still be evaluated
 * without contradiction.
 * Unevaluated relationships can hide contradictions and therefore make
 * consistency undetermined. A bounded relationship is evaluable without
 * requiring its endpoints to have exact dates.
 * The analysis is conservative when a bounded Duration is shared or when
 * correlated bounds and spans lack a common date witness. An exact checked
 * relationship can establish otherwise anchor-dependent Duration bounds.
 *
 * `resolution` measures temporal results across Moments, Durations, authored
 * Moment and Duration relationships, and reference-bound relationships. Exact
 * values and bounded ranges, consistent authored relationships, and evaluated
 * reference bounds count as resolved; unresolved or contradictory results
 * count as unresolved.
 * The whole result is `resolved`
 * only when every applicable item is resolved, `unresolved` when none is
 * resolved, and `partially-resolved` otherwise. An empty input has
 * no applicable items: its dimensions are complete, consistent, and resolved,
 * but it has no inferred workspace scope.
 *
 * Collision ambiguity is treated conservatively. When an existing Engine
 * result cannot be attributed to one authored category, completeness is partial
 * and consistency is not promoted to `consistent`.
 */
export interface AnalysisStatus {
  /** Coverage of relevant supplied authored information, not input pagination. */
  readonly completeness: "complete" | "partial";
  /** Whether contradiction was established, excluded, or cannot be assessed. */
  readonly consistency: "consistent" | "contradictory" | "undetermined";
  /** Overall degree of resolution across entities, spans, and relationships. */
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
 * `origin` distinguishes authored from derived information. Range precision
 * describes attainability, not resolution or model satisfiability. Moment
 * ranges currently have unknown attainability: the range is an envelope, and
 * no claim is made that its dates occur in solutions of the complete model.
 */
export type CanonicalMomentInterpretation =
  | {
      readonly status: "exact";
      readonly origin: TemporalInterpretationOrigin;
      /** @deprecated Use `origin`; this flag does not describe dependency or certainty. */
      readonly conditional: boolean;
      readonly precision: TemporalRangePrecision;
      readonly value: Temporal.PlainDate;
      readonly range: LiteralRange<Temporal.PlainDate>;
      readonly provenance: readonly DerivedProvenance[];
      readonly diagnostics: readonly CanonicalDiagnostic[];
    }
  | {
      readonly status: "bounded";
      readonly origin: TemporalInterpretationOrigin;
      /** @deprecated Use `origin`; this flag does not describe dependency or certainty. */
      readonly conditional: boolean;
      readonly precision: TemporalRangePrecision;
      readonly range: LiteralRange<Temporal.PlainDate>;
      readonly provenance: readonly DerivedProvenance[];
      readonly diagnostics: readonly CanonicalDiagnostic[];
    }
  | {
      readonly status: "unresolved" | "contradiction";
      readonly origin: TemporalInterpretationOrigin;
      /** @deprecated Use `origin`; this flag does not describe dependency or certainty. */
      readonly conditional: boolean;
      readonly provenance: readonly DerivedProvenance[];
      readonly diagnostics: readonly CanonicalDiagnostic[];
    };

/**
 * Attainability within the documented scope of the calculation. `exact` means
 * the range includes exactly the attainable dates; `known-inexact` establishes
 * a gap; `unknown` is a sound envelope without either guarantee.
 */
export type TemporalRangePrecision = "exact" | "known-inexact" | "unknown";

/**
 * A reference endpoint with an explicit missing-target state.
 *
 * A `resolved` target exists in the input; its temporal interpretation may
 * still be unresolved or contradictory.
 *
 * @typeParam Kind - The referenced entity category.
 * @typeParam Entity - The corresponding canonical entity type.
 */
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
  /**
   * `resolved` and `bounded` mean the relationship was evaluated using exact
   * or bounded endpoint information, respectively. `unresolved` includes
   * missing endpoints, offsets that cannot be evaluated or attributed to one
   * bound, and ambiguous Engine diagnostics; `contradiction` identifies an
   * attributable conflict. Offset bounds require attributable Engine
   * evaluation evidence; otherwise they remain unresolved.
   * A bounded state reflects the existing range analysis, not a guarantee
   * that every combination of endpoint dates satisfies the relationship.
   */
  readonly interpretation: {
    readonly state: "resolved" | "bounded" | "unresolved" | "contradiction";
  };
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

/**
 * Evaluation of an authored Moment relationship and any offset.
 * Independently authored bounds can establish an order without exact dates;
 * an unevaluated offset remains unresolved.
 */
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

/**
 * Evaluation of an authored Duration relationship. A relationship blocked by
 * a calculation cycle is unresolved unless its authored endpoints were checked
 * independently.
 */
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

/**
 * A structurally keyed lookup over authored canonical entities.
 *
 * A key is matched by kind and ID; `get` returns `undefined` when absent.
 * Returned entities are identical to the entries in categorized collections.
 */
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
 * those algorithms. Diagnostic IDs are not universally category-qualified, so
 * some collisions remain ambiguous, including in raw analysis and provenance.
 * Derived elapsed Durations are not added as authored entities; consumers may
 * use the Engine's separate duration derivation operations when appropriate.
 * Empty inputs are valid and have no inferred scope.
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
  const duplicateAssertionIds = new Set<EntityId>();
  const seenAssertionIds = new Set<EntityId>();
  for (const { authored } of momentSources) {
    for (const specification of authored.specifications) {
      if (seenAssertionIds.has(specification.id)) {
        duplicateAssertionIds.add(specification.id);
      }
      seenAssertionIds.add(specification.id);
    }
  }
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
      duplicateAssertionIds.has(id) ||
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

  const referenceBounds = moments.flatMap((moment) =>
    deriveMomentReferenceConstraints(moment.authored),
  );
  const referenceBoundCounts = new Map<EntityId, number>();
  for (const bound of referenceBounds) {
    referenceBoundCounts.set(
      bound.source.assertionId,
      (referenceBoundCounts.get(bound.source.assertionId) ?? 0) + 1,
    );
  }
  const referenceRelationships = referenceBounds.map((derived) => {
    const relationship = {
      kind: "momentReferenceBound" as const,
      authoredAssertionId: derived.source.assertionId,
      relationship: derived.constraint,
      source: derived.source,
      subject: target(momentEntries, derived.constraint.subject),
      reference: target(momentEntries, derived.constraint.reference),
    };
    return {
      ...relationship,
      interpretation: {
        state: interpretReferenceRelationship(
          relationship,
          analysis,
          ambiguousAnalysisIds,
          referenceBoundCounts.get(derived.source.assertionId) === 1,
        ),
      },
    };
  });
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
      if (
        !missing &&
        calendarRelationshipBlocked(analysis, authored.start.id, authored.end.id)
      ) {
        diagnostics.push({
          severity: "unresolved",
          reason: "blocked-dependency",
          constraintId: authored.id,
        });
      }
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
    ...moments.map((moment): ResolutionContribution =>
      moment.interpretation.status === "exact" ||
      moment.interpretation.status === "bounded"
        ? "resolved"
        : "unresolved",
    ),
    ...durations.map((duration): ResolutionContribution => {
      return duration.interpretation.status === "exact" ||
        duration.interpretation.status === "bounded"
        ? "resolved"
        : "unresolved";
    }),
    ...moments.flatMap((moment): ResolutionContribution[] => {
      if (moment.span === undefined) return [];
      return moment.span.kind === "exact" || moment.span.kind === "bounded"
        ? ["resolved"]
        : ["unresolved"];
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
        relationship.interpretation.state === "bounded" ||
        relationship.interpretation.state === "resolved"
            ? "resolved"
            : "unresolved",
    ),
  ];
  const incomplete =
    momentConstraints.some(hasMissingTarget) ||
    durationConstraints.some(hasMissingTarget) ||
    momentConstraints.some((item) => item.interpretation.state === "unresolved") ||
    durationConstraints.some((item) => item.interpretation.state === "unresolved") ||
    referenceRelationships.some(
      (relationship) =>
        relationship.subject.status === "missing" ||
        relationship.reference.status === "missing" ||
        relationship.interpretation.state === "unresolved",
    ) ||
    moments.some(
      (moment) =>
        hasIncompleteDiagnostic(moment.interpretation.diagnostics) ||
        moment.span?.kind === "unresolved",
    ) ||
    momentConstraints.some((constraint) =>
      hasIncompleteDiagnostic(constraint.interpretation.diagnostics),
    ) ||
    durationConstraints.some((constraint) =>
      hasIncompleteDiagnostic(constraint.interpretation.diagnostics),
    );
  const durationBoundStates = durations.map(durationBoundSatisfiability);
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
    referenceRelationships.some(
      (relationship) => relationship.interpretation.state === "contradiction",
    ) ||
    (analysis.orderConsistency.kind === "contradiction" &&
      analysis.orderConsistency.conflicts.some(
        (conflict) =>
          conflict.constraintIds.every((id) => !ambiguousAnalysisIds.has(id)),
      )) ||
    (analysis.orderRangePropagation.kind === "contradiction" &&
      analysis.orderRangePropagation.conflicts.some(
        (conflict) =>
          conflict.constraintIds.every((id) => !ambiguousAnalysisIds.has(id)) &&
          conflict.assertionIds.every((id) => !ambiguousAnalysisIds.has(id)),
      )) ||
    durationBoundStates.some((state) => state === "contradictory") ||
    (analysis.exactOrderChecks.kind === "contradiction" &&
      analysis.exactOrderChecks.conflicts.some(
        (conflict) => !ambiguousAnalysisIds.has(conflict.constraintId),
      ));
  const contradictory =
    canonicalContradiction ||
    !incomplete && legacyStatus === "contradiction";
  const consistent =
    !contradictory &&
    modelSatisfiabilityEstablished(
      analysis,
      moments,
      durations,
      durationBoundStates,
      momentConstraints,
      durationConstraints,
      referenceRelationships,
    );
  const resolvedCount = contributions.filter(
    (contribution) => contribution === "resolved",
  ).length;
  return {
    completeness: incomplete ? "partial" : "complete",
    consistency: contradictory
      ? "contradictory"
      : consistent
        ? "consistent"
        : "undetermined",
    resolution:
      contributions.length === 0 || resolvedCount === contributions.length
        ? "resolved"
        : resolvedCount > 0
          ? "partially-resolved"
          : "unresolved",
  };
}

function modelSatisfiabilityEstablished(
  analysis: CanonicalRawAnalysis,
  moments: readonly CanonicalMoment[],
  durations: readonly CanonicalDuration[],
  durationBoundStates: readonly ReturnType<typeof durationBoundSatisfiability>[],
  momentConstraints: readonly CanonicalMomentConstraint[],
  durationConstraints: readonly CanonicalDurationConstraint[],
  referenceRelationships: readonly CanonicalMomentReferenceRelationship[],
): boolean {
  const referencedMoments = new Set<EntityId>([
    ...momentConstraints.flatMap((constraint) => [
      constraint.subject.key.id,
      constraint.reference.key.id,
    ]),
    ...durationConstraints.flatMap((constraint) => [
      constraint.start.key.id,
      constraint.end.key.id,
    ]),
    ...referenceRelationships.flatMap((relationship) => [
      relationship.subject.key.id,
      relationship.reference.key.id,
    ]),
  ]);
  if (
    momentConstraints.some(
      (constraint) =>
        hasMissingTarget(constraint) ||
        constraint.interpretation.state !== "consistent",
    ) ||
    durationConstraints.some(
      (constraint) =>
        hasMissingTarget(constraint) ||
        constraint.interpretation.state !== "consistent",
    ) ||
    referenceRelationships.some(
      (relationship) =>
        relationship.subject.status === "missing" ||
        relationship.reference.status === "missing" ||
        relationship.interpretation.state === "unresolved" ||
        relationship.interpretation.state === "contradiction",
    )
  ) {
    return false;
  }

  if (
    moments.some((moment) =>
      hasIncompleteDiagnostic(moment.interpretation.diagnostics)) ||
    momentConstraints.some((constraint) =>
      hasIncompleteDiagnostic(constraint.interpretation.diagnostics)) ||
    durationConstraints.some((constraint) =>
      hasIncompleteDiagnostic(constraint.interpretation.diagnostics)) ||
    analysis.calendar.unresolved.some(
      (issue) => issue.reason === "unsupported-evaluation",
    ) ||
    durationConstraints.some((constraint) =>
      constraint.duration.status === "resolved" &&
      constraint.duration.entity.interpretation.status === "unresolved") ||
    moments.some((moment) =>
      moment.span?.kind === "unresolved" &&
      !(!referencedMoments.has(moment.id) &&
        floatingSpanSatisfiabilityEstablished(moment)),
    )
  ) {
    return false;
  }

  const hasExactWitness = createMomentWitnessChecker(analysis);
  const durationUses = new Map<EntityId, CanonicalDurationConstraint[]>();
  for (const constraint of durationConstraints) {
    const uses = durationUses.get(constraint.duration.key.id) ?? [];
    uses.push(constraint);
    durationUses.set(constraint.duration.key.id, uses);
  }
  for (const [index, duration] of durations.entries()) {
    const uses = durationUses.get(duration.id) ?? [];
    if (duration.interpretation.status === "bounded" && uses.length > 1) {
      return false;
    }
    if (durationBoundStates[index] === "undetermined") {
      const constraint = uses[0];
      if (
        uses.length !== 1 ||
        constraint === undefined ||
        constraint.interpretation.state !== "consistent" ||
        constraint.start.status !== "resolved" ||
        constraint.end.status !== "resolved" ||
        !hasExactWitness(constraint.start.entity) ||
        !hasExactWitness(constraint.end.entity)
      ) {
        return false;
      }
    }
  }

  const hasConcreteRelationshipWitness =
    momentConstraints.every((constraint) =>
      constraint.subject.status === "resolved" &&
      constraint.reference.status === "resolved" &&
      hasExactWitness(constraint.subject.entity) &&
      hasExactWitness(constraint.reference.entity),
    ) &&
    durationConstraints.every((constraint) =>
      constraint.start.status === "resolved" &&
      constraint.end.status === "resolved" &&
      hasExactWitness(constraint.start.entity) &&
      hasExactWitness(constraint.end.entity),
    ) &&
    referenceRelationships.every((relationship) =>
      relationship.subject.status === "resolved" &&
      relationship.reference.status === "resolved" &&
      hasExactWitness(relationship.subject.entity) &&
      hasExactWitness(relationship.reference.entity),
    );
  if (hasConcreteRelationshipWitness) {
    return true;
  }

  if (moments.some((moment) =>
    moment.span !== undefined &&
    referencedMoments.has(moment.id) &&
    !hasExactWitness(moment),
  )) {
    return false;
  }

  if (
    momentConstraints.length === 0 &&
    durationConstraints.length === 0 &&
    referenceRelationships.length === 1
  ) {
    const [relationship] = referenceRelationships;
    if (
      relationship !== undefined &&
      relationship.interpretation.state === "bounded" &&
      relationship.subject.status === "resolved" &&
      relationship.reference.status === "resolved" &&
      hasExactWitness(relationship.reference.entity)
    ) {
      const subject = relationship.subject.entity;
      if (analysis.calendar.moments.some((entry) =>
        entry.moment.id === subject.id &&
        entry.bounded !== undefined &&
        (entry.bounded.range.lower !== undefined ||
          entry.bounded.range.upper !== undefined),
      )) {
        return true;
      }
    }
  }

  if (durationConstraints.length === 0) {
    const hasOffset =
      momentConstraints.some((constraint) => constraint.authored.offset !== undefined) ||
      referenceRelationships.some(
        (relationship) => relationship.source.endpoint.offset !== undefined,
      );
    const uncheckedStrictReference = referenceRelationships.some((relationship) =>
      (relationship.relationship.relation === "before" ||
        relationship.relationship.relation === "after") &&
      (relationship.subject.status !== "resolved" ||
        relationship.reference.status !== "resolved" ||
        !hasExactWitness(relationship.subject.entity) ||
        !hasExactWitness(relationship.reference.entity)),
    );
    return !hasOffset && !uncheckedStrictReference &&
      analysis.orderConsistency.kind === "consistent" &&
      analysis.orderRangePropagation.kind === "consistent";
  }
  return false;
}

function floatingSpanSatisfiabilityEstablished(moment: CanonicalMoment): boolean {
  const duration = moment.authored.duration;
  if (duration === undefined || duration.kind === "unresolved") return true;
  if (duration.kind === "exact") {
    try {
      let end = Temporal.PlainDate.from("2000-01-01");
      for (const component of duration.expression.components) {
        end = end.add({ [component.unit]: component.value });
      }
      return true;
    } catch (error) {
      if (error instanceof RangeError) return false;
      throw error;
    }
  }
  const finiteWitness = (
    expression: CalendarDurationExpression,
    inclusive: boolean,
    direction: "minimum" | "maximum",
  ): Temporal.PlainDate | undefined => {
    if (expression.components.some((component) =>
      !Number.isSafeInteger(component.value) ||
      (component.unit !== "days" && component.unit !== "weeks"),
    )) {
      return undefined;
    }
    try {
      let start = Temporal.PlainDate.from("2000-01-01");
      for (const component of expression.components) {
        start = start.add({ [component.unit]: component.value });
      }
      return inclusive ? start : start.add({ days: direction === "minimum" ? 1 : -1 });
    } catch (error) {
      if (error instanceof RangeError) return undefined;
      throw error;
    }
  };
  const { minimum, maximum } = duration.bounds;
  if (minimum === undefined || maximum === undefined) {
    const bound = minimum ?? maximum;
    return bound !== undefined &&
      finiteWitness(
        bound.expression,
        bound.inclusive,
        minimum === undefined ? "maximum" : "minimum",
      ) !== undefined;
  }
  const min = finiteWitness(minimum.expression, minimum.inclusive, "minimum");
  const max = finiteWitness(maximum.expression, maximum.inclusive, "maximum");
  return min !== undefined && max !== undefined &&
    Temporal.PlainDate.compare(min, max) <= 0;
}

function createMomentWitnessChecker(
  analysis: CanonicalRawAnalysis,
): (moment: CanonicalMoment) => boolean {
  const entries = new Map(
    analysis.calendar.moments.map((entry) => [entry.moment.id, entry]),
  );
  const witnessed = new Set<EntityId>();
  const visiting = new Set<EntityId>();
  const hasWitness = (id: EntityId): boolean => {
    if (witnessed.has(id)) return true;
    if (visiting.has(id)) return false;
    const entry = entries.get(id);
    if (entry === undefined) return false;
    const authored = analyzeMomentSpecifications(
      entry.moment.specifications,
      (left, right) => Temporal.PlainDate.compare(left, right),
    );
    if (authored.kind === "feasible" && singleDateInRange(authored.range) !== undefined) {
      witnessed.add(id);
      return true;
    }
    visiting.add(id);
    const derived = entry.derived?.provenance.some((source) => {
      if (source.kind !== "derived" || source.method !== "calendar-duration-constraint") {
        return false;
      }
      const inputs = source.inputs.filter((input) => input.kind === "moment");
      return inputs.length > 0 && inputs.every((input) => hasWitness(input.id));
    }) ?? false;
    visiting.delete(id);
    if (derived) witnessed.add(id);
    return derived;
  };
  return (moment) => authoredMomentIsExact(moment) || hasWitness(moment.id);
}

function authoredMomentIsExact(moment: CanonicalMoment): boolean {
  const authored = analyzeMomentSpecifications(
    moment.authored.specifications,
    (left, right) => Temporal.PlainDate.compare(left, right),
  );
  const range = authored.kind === "feasible"
    ? authored.range
    : authored.kind === "unresolved"
      ? authored.knownRange
      : undefined;
  if (range?.lower === undefined || range.upper === undefined) return false;
  const lower = range.lower.inclusive
    ? range.lower.value
    : range.lower.value.add({ days: 1 });
  const upper = range.upper.inclusive
    ? range.upper.value
    : range.upper.value.subtract({ days: 1 });
  return lower.equals(upper);
}

function durationBoundSatisfiability(
  duration: CanonicalDuration,
): "satisfiable" | "contradictory" | "undetermined" {
  if (duration.interpretation.status !== "bounded") return "satisfiable";
  const { minimum, maximum } = duration.interpretation.bounds;
  if (minimum === undefined || maximum === undefined) return "satisfiable";
  const dayWeekTotal = (expression: CalendarDurationExpression): bigint | undefined => {
    if (expression.components.some(
      (component) =>
        !Number.isSafeInteger(component.value) ||
        (component.unit !== "days" && component.unit !== "weeks"),
    )) {
      return undefined;
    }
    return expression.components.reduce(
      (total, component) =>
        total +
        BigInt(component.value) * (component.unit === "weeks" ? 7n : 1n),
      0n,
    );
  };
  const minimumDays = dayWeekTotal(minimum.expression);
  const maximumDays = dayWeekTotal(maximum.expression);
  if (minimumDays === undefined || maximumDays === undefined) {
    return "undetermined";
  }
  const earliest = minimumDays + (minimum.inclusive ? 0n : 1n);
  const latest = maximumDays - (maximum.inclusive ? 0n : 1n);
  return earliest <= latest ? "satisfiable" : "contradictory";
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
  return "unresolved";
}

function momentHasAuthoredContradiction(moment: CanonicalMoment): boolean {
  return analyzeMomentSpecifications(
    moment.authored.specifications,
    (left, right) => Temporal.PlainDate.compare(left, right),
  ).kind === "contradiction";
}

function interpretReferenceRelationship(
  relationship: Omit<CanonicalMomentReferenceRelationship, "interpretation">,
  analysis: CanonicalRawAnalysis,
  ambiguousAnalysisIds: ReadonlySet<EntityId>,
  uniqueBound: boolean,
): CanonicalMomentReferenceRelationship["interpretation"]["state"] {
  if (
    relationship.subject.status === "missing" ||
    relationship.reference.status === "missing"
  ) {
    return "unresolved";
  }
  if (referenceRelationshipContradiction(relationship, analysis, ambiguousAnalysisIds, uniqueBound)) {
    return "contradiction";
  }
  if (ambiguousAnalysisIds.has(relationship.authoredAssertionId)) return "unresolved";
  if (!uniqueBound && relationship.source.endpoint.offset !== undefined) return "unresolved";
  if (
    relationship.source.endpoint.offset !== undefined &&
    calendarRelationshipBlocked(
      analysis,
      relationship.reference.key.id,
      relationship.subject.key.id,
    )
  ) return "unresolved";
  if (analysis.calendar.unresolved.some(
    (issue) => issue.constraintId === relationship.authoredAssertionId,
  )) return "unresolved";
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
  const evaluatedOffset = relationship.source.endpoint.offset !== undefined &&
    analysis.calendar.moments.some(
      (moment) =>
        moment.moment.id === relationship.relationship.subject.id &&
        moment.bounded?.provenance.some((provenance) =>
          provenance.inputs.some((input) =>
            input.kind === "constraint" &&
            input.id === relationship.authoredAssertionId)),
    );
  if (states.every((state) => state !== "unresolved") &&
      (relationship.source.endpoint.offset === undefined || evaluatedOffset)) {
    return "bounded";
  }
  return "unresolved";
}

function referenceRelationshipContradiction(
  relationship: Omit<CanonicalMomentReferenceRelationship, "interpretation">,
  analysis: CanonicalRawAnalysis,
  ambiguousAnalysisIds: ReadonlySet<EntityId>,
  uniqueBound: boolean,
): boolean {
  if (ambiguousAnalysisIds.has(relationship.authoredAssertionId)) return false;
  const id = relationship.authoredAssertionId;
  return (
    (uniqueBound && analysis.orderConsistency.kind === "contradiction" &&
      analysis.orderConsistency.conflicts.some(
        (conflict) =>
          conflict.constraintIds.includes(id) &&
          !conflict.constraintIds.some((item) => ambiguousAnalysisIds.has(item)) &&
          conflict.moments.some((moment) => moment.id === relationship.relationship.subject.id) &&
          conflict.moments.some((moment) => moment.id === relationship.relationship.reference.id),
      )) ||
    (uniqueBound && relationship.source.endpoint.offset !== undefined &&
      analysis.calendar.contradictions.some((issue) =>
        issue.constraintId === id &&
        (issue.momentId === undefined ||
          issue.momentId === relationship.relationship.subject.id ||
          issue.momentId === relationship.relationship.reference.id))) ||
    (analysis.exactOrderChecks.kind === "contradiction" &&
      analysis.exactOrderChecks.conflicts.some(
        (conflict) =>
          conflict.constraintId === id &&
          conflict.subject.id === relationship.relationship.subject.id &&
          conflict.reference.id === relationship.relationship.reference.id &&
          conflict.relation === relationship.relationship.relation,
      )) ||
    (uniqueBound && analysis.orderRangePropagation.kind === "contradiction" &&
      analysis.orderRangePropagation.conflicts.some(
        (conflict) =>
          conflict.constraintIds.includes(id) &&
          !conflict.constraintIds.some((item) => ambiguousAnalysisIds.has(item)) &&
          !conflict.assertionIds.some((item) => ambiguousAnalysisIds.has(item)) &&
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

  const authoredRange = authored.kind === "feasible"
    ? authored.range
    : authored.kind === "unresolved"
      ? authored.knownRange
      : undefined;
  const authoredExact = authoredRange === undefined
    ? undefined
    : singleDate(authoredRange);
  if (authoredExact !== undefined) {
    return {
      status: "exact",
      origin: "specified",
      conditional: false,
      precision: "unknown",
      value: authoredExact,
      range: authoredRange!,
      provenance: [],
      diagnostics,
    };
  }

  const hasPropagatedRange = propagated?.kind === "feasible" &&
    (propagated.constraintIds.length > 0 ||
      (propagated.derivedFrom?.length ?? 0) > 0);
  const derivedRange = hasPropagatedRange
    ? propagated.range
    : calendar?.derived !== undefined
      ? singletonRange(calendar.derived.value)
      : calendar?.bounded?.range;
  if (derivedRange !== undefined) {
    const exact = singleDate(derivedRange);
    const provenance = interpretationProvenance(calendar, propagated);
    return exact === undefined
      ? {
          status: "bounded",
          origin: "derived",
          conditional: model.status !== "consistent",
          precision: "unknown",
          range: derivedRange,
          provenance,
          diagnostics,
        }
      : {
          status: "exact",
          origin: "derived",
          conditional: model.status !== "consistent",
          precision: "unknown",
          value: exact,
          range: derivedRange,
          provenance,
          diagnostics,
        };
  }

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
        precision: "unknown",
        range: authoredRange,
        provenance: [],
        diagnostics,
      }
    : {
        status: "exact",
        origin: "specified",
        conditional: false,
        precision: "unknown",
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

function interpretationProvenance(
  calendar: CalendarMomentModelAnalysis["calendar"]["moments"][number] | undefined,
  propagated:
    | CalendarMomentModelAnalysis["orderRangePropagation"]["momentRanges"][number]
    | undefined,
): readonly DerivedProvenance[] {
  const calendarProvenance =
    calendar?.derived?.provenance ?? calendar?.bounded?.provenance ?? [];
  if (propagated === undefined || propagated.kind === "contradiction") {
    return calendarProvenance;
  }
  const propagationInputs: EntityReference[] = [
    ...propagated.assertionIds.map((id) => ({ kind: "assertion", id }) as const),
    ...propagated.constraintIds.map((id) => ({ kind: "constraint", id }) as const),
    ...(propagated.derivedFrom ?? []),
  ];
  if (propagationInputs.length === 0) return calendarProvenance;
  const calendarInputs = new Set(
    calendarProvenance.flatMap((source) =>
      source.kind === "derived"
        ? source.inputs.map((input) => `${input.kind}\0${input.id}`)
        : [],
    ),
  );
  const addsInput = propagationInputs.some((input) =>
    input.kind === "moment" && input.id === propagated.moment.id
      ? false
      : !calendarInputs.has(`${input.kind}\0${input.id}`),
  );
  return addsInput
    ? [
        ...calendarProvenance,
        {
          kind: "derived",
          inputs: propagationInputs,
          method: "moment-range-propagation",
        },
      ]
    : calendarProvenance;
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
    analysis.exactOrderChecks.unresolvedConstraintIds.includes(constraint.id) &&
    !(constraint.offset === undefined &&
      authoredRangesProveRelation(constraint, moments));
  const interpretedOffset = exactUnresolved && offset?.state === "consistent"
    ? { ...offset, state: "unresolved" as const }
    : offset;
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
        : interpretedOffset?.state === "contradiction"
          ? "contradiction"
          : interpretedOffset?.state === "unresolved" || exactUnresolved
            ? "unresolved"
            : "consistent",
    ...(interpretedOffset === undefined ? {} : { offset: interpretedOffset }),
    diagnostics,
  };
}

function authoredRangesProveRelation(
  constraint: MomentConstraint,
  moments: ReadonlyMap<EntityId, MomentEntity<Temporal.PlainDate>>,
): boolean {
  const subject = moments.get(constraint.subject.id);
  const reference = moments.get(constraint.reference.id);
  if (subject === undefined || reference === undefined) return false;
  const range = (moment: MomentEntity<Temporal.PlainDate>) => {
    const result = analyzeMomentSpecifications(
      moment.specifications,
      (left, right) => Temporal.PlainDate.compare(left, right),
    );
    return result.kind === "feasible"
      ? result.range
      : result.kind === "unresolved"
        ? result.knownRange
        : undefined;
  };
  const subjectRange = range(subject);
  const referenceRange = range(reference);
  if (subjectRange === undefined || referenceRange === undefined) return false;
  const before = (
    upper: LiteralRange<Temporal.PlainDate>["upper"],
    lower: LiteralRange<Temporal.PlainDate>["lower"],
    strict: boolean,
  ) => {
    if (upper === undefined || lower === undefined) return false;
    const comparison = Temporal.PlainDate.compare(upper.value, lower.value);
    return comparison < 0 ||
      comparison === 0 && (!strict || !upper.inclusive || !lower.inclusive);
  };
  switch (constraint.relation) {
    case "before":
      return before(subjectRange.upper, referenceRange.lower, true);
    case "atOrBefore":
      return before(subjectRange.upper, referenceRange.lower, false);
    case "after":
      return before(referenceRange.upper, subjectRange.lower, true);
    case "atOrAfter":
      return before(referenceRange.upper, subjectRange.lower, false);
    case "at": {
      const subjectDate = singleDate(subjectRange);
      const referenceDate = singleDate(referenceRange);
      return subjectDate !== undefined && referenceDate !== undefined &&
        subjectDate.equals(referenceDate);
    }
  }
}

function calendarRelationshipBlocked(
  analysis: CanonicalRawAnalysis,
  start: EntityId,
  end: EntityId,
): boolean {
  const blocked = analysis.calendar.unresolved.some(
    (issue) => issue.reason === "blocked-dependency" && issue.momentId === end,
  );
  if (!blocked) return false;
  const hasAuthoredExact = (id: EntityId) => {
    const moment = analysis.calendar.moments.find((entry) => entry.moment.id === id);
    if (moment === undefined) return false;
    const result = analyzeMomentSpecifications(
      moment.moment.specifications,
      (left, right) => Temporal.PlainDate.compare(left, right),
    );
    const range = result.kind === "feasible"
      ? result.range
      : result.kind === "unresolved"
        ? result.knownRange
        : undefined;
    return range !== undefined && singleDateInRange(range) !== undefined;
  };
  return !hasAuthoredExact(start) || !hasAuthoredExact(end);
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
