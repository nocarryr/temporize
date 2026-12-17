import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  envDir: "../../",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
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
              name: 'graph-vendor',
              test: /[\\/]node_modules[\\/](@xyflow|@dagrejs|d3-[^\\/]+)[\\/]/,
              priority: 18,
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
