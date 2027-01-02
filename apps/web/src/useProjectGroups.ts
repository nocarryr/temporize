import { usePaginatedQuery } from "convex/react";
import type { UsePaginatedQueryReturnType } from "convex/react";
import { useEffect } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";

export type ProjectGroupsResult = UsePaginatedQueryReturnType<
  typeof api.groups.list
>;

export function useProjectGroups(
  projectId: Id<"projects">,
): ProjectGroupsResult {
  const groups = usePaginatedQuery(
    api.groups.list,
    { projectId },
    { initialNumItems: 25 },
  );
  const { loadMore, status } = groups;

  useEffect(() => {
    if (status === "CanLoadMore") {
      loadMore(25);
    }
  }, [loadMore, status]);

  return groups;
}
