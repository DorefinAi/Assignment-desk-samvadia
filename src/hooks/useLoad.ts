"use client";

import { useCallback, useEffect, useState } from "react";
import { api, apiEnabled } from "@/lib/api";

let answers = 0;

/** Reads one address when it changes, and again when `version` does (what was read stays on screen meanwhile). No
 *  polling. `data` is always the answer for this very address, never the one before.
 *  `key` is new with every answer, so pages read after it are never put behind another one. */
export function useLoad<T>(path: string | null, version = "") {
  const [got, setGot] = useState<{ path: string; key: string; answer: number; data: T | null; error: string | null } | null>(null);
  const [again, setAgain] = useState(0);
  const key = `${version}#${again}`;
  useEffect(() => {
    if (!path || !apiEnabled) return;
    let current = true;
    api<T>(path)
      .then((data) => { if (current) setGot({ path, key, answer: ++answers, data, error: null }); })
      .catch((err) => { if (current) setGot((was) => ({ path, key, answer: was?.path === path ? was.answer : ++answers, data: was?.path === path ? was.data : null, error: err instanceof Error ? err.message : "Could not load. Try again." })); });
    return () => { current = false; };
  }, [path, key]);
  const mine = got?.path === path ? got : null;
  return { data: mine?.data ?? null, error: mine?.error ?? null, loading: !!path && mine?.key !== key, key: `${path}#${mine?.answer ?? 0}`, reload: useCallback(() => setAgain((n) => n + 1), []) };
}
