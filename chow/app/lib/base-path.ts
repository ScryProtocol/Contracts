// URL prefix the app is served under (self-hosted at pogchamp.tv/chow). next.config.ts reads `basePath` from here, so
// framework URLs (assets, links, router) and the raw fetch()/location URLs built with withBase always agree.
export const BASE_PATH = "/chow";
export const withBase = (path: string) => `${BASE_PATH}${path}`;
