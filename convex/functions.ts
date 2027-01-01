/* eslint-disable no-restricted-imports */
import {
  query as rawQuery,
  internalQuery as rawInternalQuery,
  mutation as rawMutation,
  internalMutation as rawInternalMutation,
  action as rawAction,
  internalAction as rawInternalAction,
} from "./_generated/server";
/* eslint-enable no-restricted-imports */

import type { DataModel } from "./_generated/dataModel";
import { Triggers } from "convex-helpers/server/triggers";
import {
  customCtx,
  customQuery,
  customMutation,
  customAction,
  type CustomCtx,
} from "convex-helpers/server/customFunctions";

const triggers = new Triggers<DataModel>();


/**
 * Custom query, mutation, and action functions and types
 * using `convex-helpers/server/customFunctions`.
 *
 * Mutations are wrapped with `convex-helpers/server/triggers`
 * to enable the trigger checks defined above.
 *
 * > **Important:** all query and mutation functions and types **must** be imported from this file.
 * > There is a lint rule to enforce this.
 */
export const query = customQuery(
  rawQuery,
  customCtx(() => ({})),
);

export const internalQuery = customQuery(
  rawInternalQuery,
  customCtx(() => ({})),
);

export const mutation = customMutation(
  rawMutation,
  customCtx(triggers.wrapDB)
);

export const internalMutation = customMutation(
  rawInternalMutation,
  customCtx(triggers.wrapDB)
);

export const action = customAction(
  rawAction,
  customCtx(() => ({})),
);

export const internalAction = customAction(
  rawInternalAction,
  customCtx(() => ({})),
);

export type QueryCtx = CustomCtx<typeof query>;
export type InternalQueryCtx = CustomCtx<typeof internalQuery>;
export type MutationCtx = CustomCtx<typeof mutation>;
export type InternalMutationCtx = CustomCtx<typeof internalMutation>;
export type ActionCtx = CustomCtx<typeof action>;
export type InternalActionCtx = CustomCtx<typeof internalAction>;
