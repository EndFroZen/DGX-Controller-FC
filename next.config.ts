import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allow live reload when the dev page is opened from the LAN address
  allowedDevOrigins: ["192.168.22.51"],
  cacheComponents: true,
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
