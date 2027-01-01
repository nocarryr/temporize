import js from "@eslint/js";
import jsxA11y from "eslint-plugin-jsx-a11y-x";
import reactDom from "eslint-plugin-react-dom";
import reactHooks from "eslint-plugin-react-hooks";
import reactJsx from "eslint-plugin-react-jsx";
import reactX from "eslint-plugin-react-x";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "**/.turbo/**",
      ".agents/**",
      "coverage/**",
      "convex/_generated/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked.map((config) => ({
    ...config,
    files: ["**/*.{ts,tsx,mts,cts}"],
  })),
  {
    files: ["**/*.{js,mjs,cjs,ts,tsx}"],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["*/_generated/server", "*/_generated/server.js"],
              importNames: [
                "query", "mutation", "action",
                "internalQuery", "internalMutation", "internalAction",
                "QueryCtx", "MutationCtx", "ActionCtx",
                "InternalQueryCtx", "InternalMutationCtx", "InternalActionCtx",
              ],
              message: "Use functions.ts for query, mutation, or action",
            },
          ],
        },
      ],
    }
  },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["apps/web/src/**/*.{ts,tsx}"],
    plugins: {
      "react-dom": reactDom,
      "react-hooks": reactHooks,
      "react-jsx": reactJsx,
      "react-x": reactX,
      "jsx-a11y-x": jsxA11y,
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-floating-promises": "error",
      "react-dom/no-dangerously-set-innerhtml-with-children": "error",
      "react-dom/no-find-dom-node": "error",
      "react-dom/no-render-return-value": "error",
      "react-dom/no-unknown-property": "error",
      "react-dom/no-unsafe-target-blank": "error",
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "react-jsx/no-children-prop": "error",
      "react-jsx/no-comment-textnodes": "error",
      "react-x/no-direct-mutation-state": "error",
      "react-x/no-missing-component-display-name": "error",
      "react-x/no-missing-key": "error",
      "jsx-a11y-x/alt-text": "error",
      "jsx-a11y-x/anchor-has-content": "error",
      "jsx-a11y-x/aria-props": "error",
      "jsx-a11y-x/aria-proptypes": "error",
      "jsx-a11y-x/aria-unsupported-elements": "error",
    },
  },
);
