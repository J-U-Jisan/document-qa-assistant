import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Let Node resolve the PDF.js worker and SQLite extension from their packages.
  serverExternalPackages: ["pdfjs-dist", "sqlite-vec"],
};

export default nextConfig;
