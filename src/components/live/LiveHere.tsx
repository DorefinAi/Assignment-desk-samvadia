"use client";

// Tells Samvadia this tab is on the desk, and on which page. Draws nothing. Only the backend provider mounts it.
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { setLivePage, startLive } from "@/lib/liveClient";
import { Access, canOpen, deskRoute } from "@/lib/rbac";

export default function LiveHere({ access }: { access: Access }) {
  const pathname = usePathname();
  const page = canOpen(access, pathname) ? deskRoute(pathname) : null;
  useEffect(() => startLive(), []);
  useEffect(() => setLivePage(page), [page]);
  return null;
}
