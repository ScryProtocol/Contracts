// The URL prefix the app is served under: none, since it has its own address (https://chow.eat/). To serve it under a
// path instead (https://example.com/chow/), build with NEXT_PUBLIC_BASE_PATH=/chow: next.config.ts reads `basePath`
// from here, so framework URLs (assets, links, router) and the raw fetch()/location URLs built with withBase always
// agree, and vite.config.ts writes the value into every bundle, so the browser's copy is the build's.
const fromBuild = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
if (fromBuild && !/^\/[A-Za-z0-9._~-]+(\/[A-Za-z0-9._~-]+)*$/.test(fromBuild)) throw new Error(`NEXT_PUBLIC_BASE_PATH must look like /chow, not ${JSON.stringify(fromBuild)}.`);
export const BASE_PATH: string = fromBuild;
export const withBase = (path: string) => `${BASE_PATH}${path}`;
