import type { NextConfig } from "next";
import { BASE_PATH } from "./app/lib/base-path";

const nextConfig: NextConfig = {
  // Empty at the app's own address, "/chow" when built to live under a path (app/lib/base-path.ts). Framework URLs
  // (assets, links, router) pick this up; raw fetch() and location URLs use withBase from the same module, so the two
  // can't drift apart.
  ...(BASE_PATH ? { basePath: BASE_PATH } : {}),
};

export default nextConfig;
