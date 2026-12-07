"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { Decision } from "./types";

/**
 * Decisions live in this browser only (see DECISIONS.md #1).
 * Storage can be unavailable (private mode, blocked) — then we fall back to memory.
 */
const KEY = "payables-copilot:decisions:v1";
type Store = Record<string, Decision>;

let memory: Store = {};
let loaded = false;
const listeners = new Set<() => void>();

function load(): Store {
  if (!loaded) {
    loaded = true;
    try {
      memory = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    } catch {
      memory = {};
    }
  }
  return memory;
}

function save(next: Store) {
  memory = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* in-memory only */
  }
  listeners.forEach((l) => l());
}

const EMPTY: Store = {};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useDecisions() {
  const decisions = useSyncExternalStore(subscribe, load, () => EMPTY);
  const decide = useCallback((id: string, d: Omit<Decision, "at">) => save({ ...load(), [id]: { ...d, at: new Date().toISOString() } }), []);
  const undo = useCallback((id: string) => {
    const next = { ...load() };
    delete next[id];
    save(next);
  }, []);
  const reset = useCallback(() => save({}), []);
  return { decisions, decide, undo, reset };
}
