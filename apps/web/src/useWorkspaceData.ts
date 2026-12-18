import { usePaginatedQuery } from "convex/react";
import { useEffect } from "react";
import { api } from "../../../convex/_generated/api";
import type { Doc } from "../../../convex/_generated/dataModel";

const pageSize = 25;

export function useWorkspaceData(project: Doc<"projects">, timeline: Doc<"timelines">) {
  const args = { projectId: project._id, timelineId: timeline._id };
  const moments = usePaginatedQuery(api.moments.list, args, { initialNumItems: pageSize });
  const orders = usePaginatedQuery(api.momentConstraints.list, args, { initialNumItems: pageSize });
  const durations = usePaginatedQuery(api.durations.list, args, { initialNumItems: pageSize });
  const durationConstraints = usePaginatedQuery(api.durations.listConstraints, args, { initialNumItems: pageSize });
  const { status: momentStatus, loadMore: loadMoreMoments } = moments;
  const { status: orderStatus, loadMore: loadMoreOrders } = orders;
  const { status: durationStatus, loadMore: loadMoreDurations } = durations;
  const { status: constraintStatus, loadMore: loadMoreConstraints } = durationConstraints;

  useEffect(() => {
    const pages = [
      { status: momentStatus, loadMore: loadMoreMoments },
      { status: orderStatus, loadMore: loadMoreOrders },
      { status: durationStatus, loadMore: loadMoreDurations },
      { status: constraintStatus, loadMore: loadMoreConstraints },
    ];
    if (pages.some((page) => page.status === "LoadingMore")) return;
    pages.find((page) => page.status === "CanLoadMore")?.loadMore(pageSize);
  }, [
    momentStatus, loadMoreMoments,
    orderStatus, loadMoreOrders,
    durationStatus, loadMoreDurations,
    constraintStatus, loadMoreConstraints,
  ]);

  return {
    moments,
    orders,
    durations,
    durationConstraints,
    complete: [moments, orders, durations, durationConstraints].every((page) => page.status === "Exhausted"),
  };
}
