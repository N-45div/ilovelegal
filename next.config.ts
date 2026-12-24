import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  // The corpus and recorded runs are read with fs at runtime: ship them with every server route.
  outputFileTracingIncludes: {
    "/*": ["./data/corpus/**/*", "./data/demo/**/*", "./data/law/**/*"],
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
