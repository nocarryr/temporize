export interface RangeEndpoint<Value> {
  readonly value: Value;
  readonly inclusive: boolean;
}

export interface LiteralRange<Value> {
  readonly lower?: RangeEndpoint<Value>;
  readonly upper?: RangeEndpoint<Value>;
}

export type RangeComparator<Value> = (left: Value, right: Value) => number;

export type RangeIntersection<Value> =
  | {
      readonly kind: "feasible";
      readonly range: LiteralRange<Value>;
    }
  | {
      readonly kind: "contradiction";
    };

export function intersectRanges<Value>(
  ranges: Iterable<LiteralRange<Value>>,
  compare: RangeComparator<Value>,
): RangeIntersection<Value> {
  let lower: RangeEndpoint<Value> | undefined;
  let upper: RangeEndpoint<Value> | undefined;

  for (const range of ranges) {
    lower = stricterLower(lower, range.lower, compare);
    upper = stricterUpper(upper, range.upper, compare);
  }

  if (
    lower !== undefined &&
    upper !== undefined &&
    !boundariesAreFeasible(lower, upper, compare)
  ) {
    return { kind: "contradiction" };
  }

  return {
    kind: "feasible",
    range: {
      ...(lower === undefined ? {} : { lower }),
      ...(upper === undefined ? {} : { upper }),
    },
  };
}

function stricterLower<Value>(
  current: RangeEndpoint<Value> | undefined,
  candidate: RangeEndpoint<Value> | undefined,
  compare: RangeComparator<Value>,
): RangeEndpoint<Value> | undefined {
  if (candidate === undefined) {
    return current;
  }
  if (current === undefined) {
    return candidate;
  }

  const order = compare(candidate.value, current.value);
  if (order > 0) {
    return candidate;
  }
  if (order < 0) {
    return current;
  }

  return current.inclusive && !candidate.inclusive ? candidate : current;
}

function stricterUpper<Value>(
  current: RangeEndpoint<Value> | undefined,
  candidate: RangeEndpoint<Value> | undefined,
  compare: RangeComparator<Value>,
): RangeEndpoint<Value> | undefined {
  if (candidate === undefined) {
    return current;
  }
  if (current === undefined) {
    return candidate;
  }

  const order = compare(candidate.value, current.value);
  if (order < 0) {
    return candidate;
  }
  if (order > 0) {
    return current;
  }

  return current.inclusive && !candidate.inclusive ? candidate : current;
}

function boundariesAreFeasible<Value>(
  lower: RangeEndpoint<Value>,
  upper: RangeEndpoint<Value>,
  compare: RangeComparator<Value>,
): boolean {
  const order = compare(lower.value, upper.value);
  return order < 0 || (order === 0 && lower.inclusive && upper.inclusive);
}
