import type { NextConfig } from "next";

const apiUrl = process.env.API_URL ?? "http://localhost:8080";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // Том Docker web_next переживает рестарт. Постоянный dev-кэш Turbopack
    // тогда отдает прошлый CSS, хотя исходники уже другие.
    turbopackFileSystemCacheForDev: false,
  },
  // Compose включает WATCHPACK_POLLING: bind mount Docker Desktop на Windows
  // не отдает inotify, а Turbopack не читает эту переменную сам.
  ...(process.env.WATCHPACK_POLLING === "true"
    ? { watchOptions: { pollIntervalMs: 1000 } }
    : {}),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${apiUrl}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
