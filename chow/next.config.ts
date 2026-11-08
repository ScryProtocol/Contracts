import type { NextConfig } from "next";
import { BASE_PATH } from "./app/lib/base-path";

const nextConfig: NextConfig = {
  // Served under https://pogchamp.tv/chow. Framework URLs (assets, links, router) pick this up; raw fetch() and
  // location URLs use withBase from the same module, so the two can't drift apart.
  basePath: BASE_PATH,
};

export default nextConfig;
