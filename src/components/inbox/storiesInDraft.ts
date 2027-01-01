"use client";

// Which stories are in the open New story: their cards in the chat get a purple border (owner, 30 Dec 2026). A small
// store of its own, so adding a message redraws that one card and not the chat.
import { useSyncExternalStore } from "react";
import type { ChatColors } from "./chatTheme";

let inDraft: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const isInDraft = (id: string) => inDraft.has(id);
export function setStoriesInDraft(ids: readonly string[]) {
  if (ids.length === inDraft.size && ids.every((id) => inDraft.has(id))) return;
  inDraft = new Set(ids);
  listeners.forEach((listener) => listener());
}
export const useInDraft = (id: string) => useSyncExternalStore(listen, () => isInDraft(id), () => false);

/** The same border on the card and on the block in New story. The second pixel is a shadow, so nothing moves */
export const inDraftSx = (c: ChatColors) => ({ borderColor: c.inDraft, boxShadow: `0 0 0 1px ${c.inDraft}` });
