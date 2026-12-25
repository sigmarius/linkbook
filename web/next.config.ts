import type { NextConfig } from "next";

const apiUrl = process.env.API_URL ?? "http://localhost:8080";

const isComposeDev = process.env.WATCHPACK_POLLING === "true";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Compose включает WATCHPACK_POLLING. В Docker постоянный dev-кэш Turbopack
  // может отдать прошлый CSS из тома web_next. На хосте кэш Next не трогаем.
  ...(isComposeDev
    ? {
        experimental: {
          turbopackFileSystemCacheForDev: false,
        },
        // Bind mount Docker Desktop на Windows не отдает inotify,
        // а Turbopack не читает WATCHPACK_POLLING сам.
        watchOptions: { pollIntervalMs: 1000 },
      }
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
