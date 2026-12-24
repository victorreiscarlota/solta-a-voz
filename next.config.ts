import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // O selo do Next fica em cima do botão de tocar
  devIndicators: false,
  // O ffmpeg do site, que não é importado por nenhum código (scripts/ffmpeg.mjs)
  outputFileTracingIncludes: { "/api/songs/*/audio/*": ["./bin/ffmpeg"] },
  turbopack: {
    root: __dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
