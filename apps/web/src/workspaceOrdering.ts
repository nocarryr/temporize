import type { SidebarChronologicalDate } from "./workspaceModel";

export function compareSidebarChronologicalDates(
  left: SidebarChronologicalDate,
  right: SidebarChronologicalDate,
): number {
  return left.since(right, { largestUnit: "days" }).sign;
}

/**
 * Compare stable workspace items by their resolved chronological position.
 * Items without a single usable position follow dated items. The stable key
 * keeps equal and unresolved items in a deterministic order.
 */
export function compareChronological(
  leftDate: string | undefined,
  leftKey: string,
  rightDate: string | undefined,
  rightKey: string,
): number {
  if (leftDate !== undefined && rightDate !== undefined) {
    const byDate = leftDate.localeCompare(rightDate);
    if (byDate !== 0) return byDate;
  } else if (leftDate !== undefined) {
    return -1;
  } else if (rightDate !== undefined) {
    return 1;
  }
  return leftKey.localeCompare(rightKey);
}

/**
 * Compare sidebar items using canonical exact Moment dates.
 */
export function compareSidebarChronological(
  leftDate: SidebarChronologicalDate | undefined,
  leftKey: string,
  rightDate: SidebarChronologicalDate | undefined,
  rightKey: string,
): number {
  if (leftDate !== undefined && rightDate !== undefined) {
    const byDate = compareSidebarChronologicalDates(leftDate, rightDate);
    if (byDate !== 0) return byDate;
  } else if (leftDate !== undefined) {
    return -1;
  } else if (rightDate !== undefined) {
    return 1;
  }
  return leftKey.localeCompare(rightKey);
}

export function sortChronologically<T>(
  items: readonly T[],
  dateOf: (item: T) => string | undefined,
  keyOf: (item: T) => string,
): T[] {
  return [...items].sort((left, right) =>
    compareChronological(dateOf(left), keyOf(left), dateOf(right), keyOf(right)),
  );
}
