// URL prefix the app is served under (self-hosted at pogchamp.tv/chow).
// Must match `basePath` in next.config.ts — framework URLs (assets, links,
// router) pick that up automatically; raw fetch()/location URLs use this.
export const BASE_PATH = "/chow";
export const withBase = (path: string) => `${BASE_PATH}${path}`;
