const entityIdBrand: unique symbol = Symbol("EntityId");

/**
 * An opaque, nonempty identifier.
 *
 * @remarks
 * An ID alone is not a kind-qualified lookup key. IDs also identify
 * assertions and constraints; their roles depend on their context.
 */
export type EntityId = string & {
  readonly [entityIdBrand]: true;
};

/**
 * Validates an imported identifier without changing its spelling.
 *
 * @param value - An identifier containing at least one non-whitespace character.
 * @returns The original string as an {@link EntityId}.
 * @throws If the identifier is empty or consists only of whitespace.
 */
export function parseEntityId(value: string): EntityId {
  if (value.trim().length === 0) {
    throw new Error("Entity IDs must not be empty.");
  }

  return value as EntityId;
}

export function createEntityId(): EntityId {
  return parseEntityId(crypto.randomUUID());
}

/**
 * Kind-qualified identity for a domain entity.
 *
 * @remarks
 * The containing model defines the key's scope and equality. JavaScript
 * object identity alone does not provide structural key equality.
 *
 * @typeParam Kind - The entity category; defaults to any string.
 */
export interface EntityKey<Kind extends string = string> {
  readonly id: EntityId;
  readonly kind: Kind;
}

/**
 * A reference to an entity that may be missing or unresolved.
 *
 * @remarks
 * This has the same structural type as {@link EntityKey}; the names distinguish
 * identity from the role of referring to an entity, not nominal types.
 *
 * @typeParam Kind - The referenced entity category; defaults to any string.
 */
export type EntityReference<Kind extends string = string> = EntityKey<Kind>;

/**
 * Common identity and authored name of a domain entity.
 *
 * @typeParam Kind - The entity category; defaults to any string.
 */
export interface NamedEntity<Kind extends string = string> extends EntityKey<Kind> {
  readonly name: string;
}
