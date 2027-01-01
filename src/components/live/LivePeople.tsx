"use client";

// The small live marks: who else is on the desk (top bar), who has a chat or story open (rows and cards), and the line
// in New story. Each reads the live store itself, so only the mark redraws, never the row or the desk around it.
import React from "react";
import { Box, Theme, Tooltip, Typography, useMediaQuery } from "@mui/material";
import { initials } from "@/components/inbox/chatTheme";
import { isRole, ROLE_META } from "@/lib/rbac";
import { useAlsoWorking, useLiveBadge, useLivePeople, useLiveStatus } from "@/hooks/useLive";
import { namesText, onDeskText, personColours, stackOf } from "@/lib/livePeople";

const discSx = { borderRadius: "50%", display: "grid", placeItems: "center", flexShrink: 0, fontWeight: 700, lineHeight: 1 } as const;
/** Solid, so one disc covers the edge of the one under it */
const grey = (theme: Theme) => (theme.palette.mode === "dark" ? "#3A3A3A" : "#E4E6E8");

/** Initials in a grey disc, or in the person's own colour where their cursor has it too; pale when the person's tabs are all in the background */
export function PersonDisc({ name, size, hidden = false, colour }: { name: string; size: number; hidden?: boolean; colour?: string }) {
  return (
    <Box component="span" aria-hidden sx={{ ...discSx, width: size, height: size, fontSize: size * 0.38, color: colour ? "#fff" : "text.primary", backgroundColor: colour ?? grey }}>
      <Box component="span" sx={{ opacity: hidden ? (colour ? 0.7 : 0.45) : 1 }}>{initials(name)}</Box>
    </Box>
  );
}

/** Top bar: the others on the desk, up to four (two on a phone), then +N */
export function LiveStack() {
  const people = useLivePeople();
  const roomy = useMediaQuery((theme: Theme) => theme.breakpoints.up("sm"), { noSsr: true });
  if (!people.length) return null;
  const { shown, rest } = stackOf(people, roomy ? 4 : 2);
  const colours = personColours(people.map((person) => person.user_id));
  const itemSx = { borderRadius: "50%", boxShadow: (theme: Theme) => `0 0 0 2px ${theme.palette.background.paper}`, "& + &": { ml: "-5px" } } as const;
  return (
    <Box component="ul" aria-label="Others on the desk" sx={{ display: "flex", alignItems: "center", flexShrink: 0, listStyle: "none", m: 0, p: 0 }}>
      {shown.map((person) => (
        <Tooltip key={person.user_id} title={`${onDeskText(person)}${isRole(person.role) ? ` (${ROLE_META[person.role].label})` : ""}`}>
          <Box component="li" sx={itemSx}><PersonDisc name={person.name} size={28} hidden={person.hidden} colour={colours.get(person.user_id)} /></Box>
        </Tooltip>
      ))}
      {rest.length > 0 && (
        <Tooltip title={`${namesText(rest.map((person) => person.name))} ${rest.length > 1 ? "are" : "is"} on the desk`}>
          <Box component="li" sx={itemSx}>
            <Box component="span" aria-hidden sx={{ ...discSx, width: 28, height: 28, fontSize: "0.6875rem", color: "text.primary", backgroundColor: grey, fontVariantNumeric: "tabular-nums" }}>+{rest.length}</Box>
          </Box>
        </Tooltip>
      )}
    </Box>
  );
}

/** Someone else has this chat or story open: their initials, solid while they work on it, an outline while they look */
export function LiveBadge({ chatKey = null, items }: { chatKey?: string | null; items: readonly { id: string }[] }) {
  const badge = useLiveBadge(chatKey, items);
  if (!badge) return null;
  return (
    <Tooltip title={badge.text}>
      <Box component="span" role="img" aria-label={badge.text} sx={{ display: "inline-flex", alignItems: "center", gap: 0.25, flexShrink: 0, opacity: badge.hidden ? 0.55 : 1 }}>
        <Box component="span" aria-hidden sx={{ ...discSx, width: 20, height: 20, fontSize: "0.5625rem", border: "1.5px solid", borderColor: "text.primary", ...(badge.work ? { backgroundColor: "text.primary", color: "background.paper" } : { color: "text.primary" }) }}>{initials(badge.name)}</Box>
        {badge.more > 0 && <Box component="span" aria-hidden sx={{ fontSize: "0.6875rem", fontWeight: 600, color: "text.primary" }}>+{badge.more}</Box>}
      </Box>
    </Tooltip>
  );
}

/** New story: somebody else is working on the same one */
export function LiveAlsoWorking({ itemIds }: { itemIds: readonly string[] }) {
  const text = useAlsoWorking(itemIds);
  // The empty status stays on the page: a screen reader only reads out a change inside one it already knows
  return <Typography role="status" sx={text ? { px: 2, pt: 1.25, flexShrink: 0, fontSize: "0.75rem", color: "text.secondary", overflowWrap: "anywhere" } : undefined}>{text}</Typography>;
}

/** Account menu, for everyone while the feature is on */
export function LiveNote() {
  if (useLiveStatus() !== "on") return null;
  return <Typography sx={{ mt: 0.75, maxWidth: 220, fontSize: "0.6875rem", lineHeight: 1.45, color: "text.secondary" }}>Everyone on the desk can see your page, open story and cursor while you work. Admins also see your last action.</Typography>;
}
