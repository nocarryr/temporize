import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  envDir: "../../",
  plugins: [react()],
  build: {
    // `rolldownOptions` is now the preferred key instead of `rollupOptions`.  `rollupOptions` is deprecated.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'convex-vendor',
              test: /[\\/]node_modules[\\/]convex[\\/]/,
              priority: 20,
            },
            {
              name: 'react-vendor',
              test: /[\\/]node_modules[\\/]react-dom[\\/]/,
              priority: 15
            },
            {
              name: 'vendor',
              test: /node_modules/,
              priority: 5,
            },
          ],
        },
      },
    },
  },
});
