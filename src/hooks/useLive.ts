"use client";

import { useSyncExternalStore } from "react";
import { liveState, onLive, waitingState } from "@/lib/liveClient";
import { alsoWorkingText, badgeText, holdersOf } from "@/lib/livePeople";

const none = () => "";

/** The feature is there and answering */
export const useLiveStatus = () => useSyncExternalStore(onLive, () => liveState().status, () => waitingState().status);
/** The others on the desk, one per person */
export const useLivePeople = () => useSyncExternalStore(onLive, () => liveState().people, () => waitingState().people);
/** The Live page's cards; null until they are known */
export const useLiveCards = () => useSyncExternalStore(onLive, () => liveState().cards, () => waitingState().cards);

export interface BadgeView {
  /** Whose initials it carries */
  name: string;
  more: number;
  work: boolean;
  hidden: boolean;
  text: string;
}

/** The badge of one chat row or story card. Kept as text, so a row redraws only when its own badge changes */
export function useLiveBadge(chatKey: string | null, items: readonly { id: string }[]): BadgeView | null {
  const text = useSyncExternalStore(onLive, () => {
    const { index } = liveState();
    if (!index.byChat.size && !index.byItem.size) return "";
    const holders = holdersOf(index, chatKey, items.map((item) => item.id));
    if (!holders.length) return "";
    const view: BadgeView = { name: holders[0].name, more: holders.length - 1, work: holders[0].work, hidden: holders.every((h) => h.hidden), text: badgeText(holders) };
    return JSON.stringify(view);
  }, none);
  return text ? (JSON.parse(text) as BadgeView) : null;
}

/** "Priya is also working on this story.", or "" */
export const useAlsoWorking = (itemIds: readonly string[]) => useSyncExternalStore(onLive, () => alsoWorkingText(holdersOf(liveState().index, null, itemIds)), none);
