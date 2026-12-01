import type { NextConfig } from "next";

// Static export: the site is plain HTML/JS (no server). It reads the blockchains directly from the browser.
const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  reactStrictMode: true,
};

export default nextConfig;
