"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadChow, mutate } from "./client";
import { changeDemoGroups, checkDemoProfile, isDemoGroup, readDemoGroups, saveDemoGroups, withDemoGroups } from "./demo-groups";
import type { Action, Bootstrap } from "./types";

export type Act = (action: Action, fields: Record<string, unknown>) => Promise<{ ok: true; groupId?: string; nudged?: number }>;

const POLL_MS = 20_000;
const LOAD_FAILED = "Chow couldn't load. Try again.";
const SAVED_BUT_STALE = "Your change was saved, but the latest view couldn't load. Refresh to see it.";
function deviceStorage() {
  try { return window.localStorage; } catch { return undefined; }
}
/** The invite code in the address, if any. It never changes while the page is open. */
const inviteInAddress = () => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("invite") || "");

// ./client throws plain Errors carrying user-facing copy. Network, parse and abort
// failures (TypeError, SyntaxError, AbortError) get the friendly fallback instead.
// The screens draw the same line with failure() in ../components/kit.tsx.
function messageOf(err: unknown): string {
  return err instanceof Error && err.name === "Error" && err.message ? err.message : LOAD_FAILED;
}

/**
 * The app's data: loaded as the page opens, every 20 s while the tab is showing, on focus, and after every change.
 * `onLoad` hears each load that lands, with the invite code in the address: the place to act once on what the server
 * says (open the invited group's sheet, come back to a listing after signing in), as the answer arrives.
 */
export function useChow(onLoad?: (data: Bootstrap, invite: string) => void): {
  data: Bootstrap | null;
  invite: string;
  loading: boolean;
  error: string;
  warning: string;
  refresh: () => Promise<void>;
  act: Act;
} {
  const [data, setData] = useState<Bootstrap | null>(null);
  const [invite] = useState(inviteInAddress);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");

  const alive = useRef(false);
  const sequence = useRef(0);
  const mutating = useRef(0);
  const dataRef = useRef<Bootstrap | null>(null);
  const serverRef = useRef<Bootstrap | null>(null);
  const onLoadRef = useRef(onLoad);
  useEffect(() => { onLoadRef.current = onLoad; });

  // State is set only once the answer is in, in the promise's callbacks: the mount effect below starts a load without
  // setting anything itself.
  const refresh = useCallback((): Promise<void> => {
    const id = ++sequence.current;
    const latest = () => alive.current && id === sequence.current;
    return loadChow(invite).then((next) => {
      if (!latest()) return;
      serverRef.current = next;
      const merged = withDemoGroups(next, next.user ? readDemoGroups(deviceStorage(), next.user.id) : []);
      // An idle poll that brought the same answer (a 304 behind the scenes) changes nothing on screen.
      const same = dataRef.current !== null && JSON.stringify(dataRef.current) === JSON.stringify(merged);
      if (!same) {
        dataRef.current = merged;
        setData(merged);
      }
      setError("");
      setWarning("");
      setLoading(false);
      onLoadRef.current?.(dataRef.current ?? merged, invite);
    }).catch((err: unknown) => {
      // Superseded by a newer load, a mutation or unmount: that owner sets the state.
      if (!latest()) return;
      setLoading(false);
      if (dataRef.current) setWarning(messageOf(err));
      else setError(messageOf(err));
      throw err;
    });
  }, [invite]);

  useEffect(() => {
    alive.current = true;
    refresh().catch(() => {});
    // Nothing to see in a hidden tab: polls wait until it shows again, and one runs as soon as it does.
    const poll = () => {
      if (mutating.current === 0 && !document.hidden) refresh().catch(() => {});
    };
    const timer = window.setInterval(poll, POLL_MS);
    window.addEventListener("focus", poll);
    document.addEventListener("visibilitychange", poll);
    return () => {
      alive.current = false;
      sequence.current += 1;
      window.clearInterval(timer);
      window.removeEventListener("focus", poll);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [refresh]);

  const act = useCallback<Act>(
    async (action, fields) => {
      sequence.current += 1; // drop in-flight loads; they may predate this change
      mutating.current += 1;
      try {
        const current = serverRef.current;
        if (typeof fields.groupId === "string" && isDemoGroup(fields.groupId)) {
          if (!current?.user || !current.profile) throw new Error("Sign in and set up your household first.");
          const { id } = current.user;
          const next = changeDemoGroups(readDemoGroups(deviceStorage(), id), id, current.profile, action, fields);
          saveDemoGroups(deviceStorage(), id, next);
          const merged = withDemoGroups(current, next);
          dataRef.current = merged;
          setData(merged);
          setWarning("");
          return { ok: true, groupId: fields.groupId };
        }
        if (action === "demo.approve") throw new Error("Preview approval is only available for practice groups.");
        if (action === "profile.save" && current?.user) {
          checkDemoProfile(readDemoGroups(deviceStorage(), current.user.id), current.user.id, fields);
        }
        let result: Awaited<ReturnType<typeof mutate>>;
        try {
          result = await mutate(action, fields); // API errors propagate to the caller
        } catch (err) {
          // Refused, often because the group moved on since the screen was drawn (409): show where it stands now,
          // beside the message. This also brings back what an earlier change saved whose own load this one cut short.
          await refresh().catch(() => {});
          throw err;
        }
        try {
          await refresh();
        } catch {
          // The change is saved; resolve anyway so nobody repeats a successful mutation.
          if (alive.current) setWarning(SAVED_BUT_STALE);
        }
        return result;
      } finally {
        mutating.current -= 1;
      }
    },
    [refresh],
  );

  return { data, invite, loading, error, warning, refresh, act };
}
