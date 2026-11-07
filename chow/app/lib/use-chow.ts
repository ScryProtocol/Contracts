"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadChow, mutate } from "./client";
import { changeDemoGroups, checkDemoProfile, isDemoGroup, readDemoGroups, saveDemoGroups, withDemoGroups } from "./demo-groups";
import type { Action, Bootstrap } from "./types";

export type Act = (action: Action, fields: Record<string, unknown>) => Promise<{ ok: true; groupId?: string }>;

const POLL_MS = 20_000;
const LOAD_FAILED = "Chow couldn't load. Try again.";
const SAVED_BUT_STALE = "Your change was saved, but the latest view couldn't load. Refresh to see it.";
function deviceStorage() {
  try { return window.localStorage; } catch { return undefined; }
}

// ./client throws plain Errors carrying user-facing copy. Network, parse and abort
// failures (TypeError, SyntaxError, AbortError) get the friendly fallback instead.
function messageOf(err: unknown): string {
  return err instanceof Error && err.name === "Error" && err.message ? err.message : LOAD_FAILED;
}

export function useChow(): {
  data: Bootstrap | null;
  invite: string;
  loading: boolean;
  error: string;
  warning: string;
  refresh: () => Promise<void>;
  act: Act;
} {
  const [data, setData] = useState<Bootstrap | null>(null);
  const [invite, setInvite] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");

  const alive = useRef(false);
  const inviteRef = useRef("");
  const sequence = useRef(0);
  const mutating = useRef(0);
  const dataRef = useRef<Bootstrap | null>(null);
  const serverRef = useRef<Bootstrap | null>(null);

  const refresh = useCallback(async () => {
    const id = ++sequence.current;
    const latest = () => alive.current && id === sequence.current;
    try {
      const next = await loadChow(inviteRef.current);
      if (!latest()) return;
      serverRef.current = next;
      const merged = withDemoGroups(next, next.user ? readDemoGroups(deviceStorage(), next.user.id) : []);
      dataRef.current = merged;
      setData(merged);
      setError("");
      setWarning("");
      setLoading(false);
    } catch (err) {
      // Superseded by a newer load, a mutation or unmount: that owner sets the state.
      if (!latest()) return;
      setLoading(false);
      if (dataRef.current) setWarning(messageOf(err));
      else setError(messageOf(err));
      throw err;
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    const code = new URLSearchParams(window.location.search).get("invite") || "";
    inviteRef.current = code;
    setInvite(code);
    refresh().catch(() => {});
    const poll = () => {
      if (mutating.current === 0) refresh().catch(() => {});
    };
    const timer = window.setInterval(poll, POLL_MS);
    window.addEventListener("focus", poll);
    return () => {
      alive.current = false;
      sequence.current += 1;
      window.clearInterval(timer);
      window.removeEventListener("focus", poll);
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
        const result = await mutate(action, fields); // API errors propagate to the caller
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
