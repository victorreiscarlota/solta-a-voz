import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // O selo do Next fica em cima do botão de tocar
  devIndicators: false,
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
