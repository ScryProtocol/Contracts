import type { MascotId } from "./types";

/** Household characters, in picker order. The artwork in public/mascots is used as drawn. */
export const MASCOT_IDS = ["simmer", "pip-and-poppy", "brew", "radi", "crumb"] as const;
export const DEFAULT_MASCOT: MascotId = "simmer";
export const MASCOTS: Record<MascotId, { name: string; kind: string; src: string }> = {
  simmer: { name: "Simmer", kind: "the stockpot", src: "/mascots/simmer.svg" },
  "pip-and-poppy": { name: "Pip & Poppy", kind: "two peas in a pod", src: "/mascots/pip-and-poppy.svg" },
  brew: { name: "Brew", kind: "the teapot", src: "/mascots/brew.svg" },
  radi: { name: "Radi", kind: "the radish", src: "/mascots/radi.svg" },
  crumb: { name: "Crumb", kind: "the slice of toast", src: "/mascots/crumb.svg" },
};

export const isMascot = (v: unknown): v is MascotId => typeof v === "string" && (MASCOT_IDS as readonly string[]).includes(v);
/** Profiles saved before characters existed, or anything unrecognised, show Simmer. */
export const mascotId = (v: unknown): MascotId => (isMascot(v) ? v : DEFAULT_MASCOT);
