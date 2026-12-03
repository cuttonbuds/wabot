import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Emit .next/standalone with a self-contained server.js for the Dockerfile.
  output: "standalone",
  // pdfjs-dist (via pdf-parse) loads pdf.worker.mjs next to itself at runtime;
  // bundling breaks that path ("Setting up fake worker failed"). Load both from
  // node_modules instead, and make sure the standalone output ships the worker.
  serverExternalPackages: ["pdf-parse", "pdfjs-dist"],
  outputFileTracingIncludes: {
    "/api/ai/knowledge/upload": ["./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
  },
  // Allow local network IP access during development
  allowedDevOrigins: ["192.168.1.2", "localhost", "127.0.0.1"],
};

export default nextConfig;
