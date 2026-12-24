"use client";

// Under a message its sender changed in WhatsApp (owner, 24 Dec 2026): the bubble has the new text, marked "Edited", and
// what it said before opens on a press. A deleted message stays readable and says so.
import React, { useState } from "react";
import { Box, ButtonBase, Typography } from "@mui/material";
import { Pencil, Trash2 } from "lucide-react";
import { isOutgoing, ThreadMessage } from "@/types/desk";
import { ChatColors } from "./chatTheme";
import CopyTextButton from "./CopyTextButton";
import { clockTime } from "./threadModel";

const line = { display: "flex", alignItems: "center", gap: 0.5, fontSize: "0.75rem", fontWeight: 600, lineHeight: 1.6 } as const;

/** The time, with the date when it was not the day the message was sent */
const when = (iso: string, sent: string) => new Date(iso).toDateString() === new Date(sent).toDateString()
  ? clockTime(iso) : `${new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}, ${clockTime(iso)}`;

/** about: which file of an album it is ("Photo 2"), when the album joins several messages */
export default function ChangeNote({ message, c, about }: { message: ThreadMessage; c: ChatColors; about?: string }) {
  const [open, setOpen] = useState(false);
  const { editedAt, deletedAt } = message;
  if (!editedAt && !deletedAt) return null;
  const earlier = (message.earlierTexts ?? []).filter((text) => text.trim());
  const who = isOutgoing(message) ? "the newsroom" : "the reporter";
  const named = about ? `${about} · ` : "";
  return (
    <Box sx={{ clear: "both", mt: 0.5, px: 0.25 }}>
      {editedAt && (
        <Box sx={{ ...line, flexWrap: "wrap", color: isOutgoing(message) ? c.meta : c.name.outlook }}>
          <Pencil size={12} aria-hidden />
          <span title={`Changed in WhatsApp by ${who}`}>{named}Edited {when(editedAt, message.receivedAt)}</span>
          {earlier.length > 0 && (
            <ButtonBase onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label={about ? `${open ? "Hide" : "Show"} earlier text of ${about}` : undefined}
              sx={{ px: 0.5, py: 0.25, borderRadius: "4px", fontFamily: "inherit", fontSize: "0.75rem", fontWeight: 500, color: c.meta, textDecoration: "underline", "&.Mui-focusVisible": { outline: "2px solid", outlineColor: "primary.main" } }}>
              {open ? "Hide earlier text" : "Show earlier text"}
            </ButtonBase>
          )}
        </Box>
      )}
      {open && earlier.map((text, i) => (
        <Typography key={i} component="div" sx={{ mt: 0.5, px: 1, py: 0.75, borderRadius: "6px", backgroundColor: c.bubbleInset, color: "text.primary", fontSize: "0.8125rem", lineHeight: 1.6, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{text}</Typography>
      ))}
      {message.editLeftOut && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
          <Typography sx={{ fontSize: "0.75rem", color: (t) => (t.palette.mode === "dark" ? "#fdba74" : "#C2410C"), lineHeight: 1.5 }}>The story text does not have this new wording. Copy it from here if you need it.</Typography>
          <CopyTextButton text={message.text.trim()} label="Copy the new wording" sx={{ flexShrink: 0 }} />
        </Box>
      )}
      {deletedAt && <Box sx={{ ...line, color: c.failed }}><Trash2 size={12} aria-hidden />{named}Deleted by {who}, {when(deletedAt, message.receivedAt)}</Box>}
    </Box>
  );
}
