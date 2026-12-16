const entityIdBrand: unique symbol = Symbol("EntityId");

export type EntityId = string & {
  readonly [entityIdBrand]: true;
};

export function parseEntityId(value: string): EntityId {
  if (value.trim().length === 0) {
    throw new Error("Entity IDs must not be empty.");
  }

  return value as EntityId;
}

export function createEntityId(): EntityId {
  return parseEntityId(crypto.randomUUID());
}

export interface EntityReference<Kind extends string = string> {
  readonly id: EntityId;
  readonly kind: Kind;
}

export interface NamedEntity<Kind extends string = string> {
  readonly id: EntityId;
  readonly kind: Kind;
  readonly name: string;
}
