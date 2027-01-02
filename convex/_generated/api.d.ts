/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as durationSpecifications from "../durationSpecifications.js";
import type * as durations from "../durations.js";
import type * as functions from "../functions.js";
import type * as groups from "../groups.js";
import type * as momentConstraints from "../momentConstraints.js";
import type * as momentSpecifications from "../momentSpecifications.js";
import type * as moments from "../moments.js";
import type * as projects from "../projects.js";
import type * as timelines from "../timelines.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  durationSpecifications: typeof durationSpecifications;
  durations: typeof durations;
  functions: typeof functions;
  groups: typeof groups;
  momentConstraints: typeof momentConstraints;
  momentSpecifications: typeof momentSpecifications;
  moments: typeof moments;
  projects: typeof projects;
  timelines: typeof timelines;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authPassword: import("@convex-dev/auth/components/password/_generated/component.js").ComponentApi<"authPassword">;
  authUsername: import("@convex-dev/auth/components/username/_generated/component.js").ComponentApi<"authUsername">;
};
