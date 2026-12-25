// The message a WhatsApp reply answers, above the reply as in the chat app. Only shown: the two stay separate stories.
import React from "react";
import { Box, Typography } from "@mui/material";
import { ThreadMessage } from "@/types/desk";
import { ChatColors } from "./chatTheme";

const KIND: Record<string, string> = { image: "Photo", video: "Video", audio: "Audio", document: "Document" };

export default function QuotedLine({ message, name, c }: { message: ThreadMessage; /** Who a number in the chat is */ name?: (contact: string) => string; c: ChatColors }) {
  const quoted = message.replyTo;
  if (!quoted) return null;
  const who = !quoted.found ? "" : quoted.fromNewsroom ? "Newsroom" : name?.(quoted.senderContact) || quoted.senderContact;
  const text = !quoted.found ? "The first message is not in Samvadia." : quoted.text.trim() || (quoted.kind ? KIND[quoted.kind] ?? "File" : "Message");
  return (
    <Box data-quoted sx={{ mb: 0.75, px: 1, py: 0.5, maxWidth: 520, borderLeft: "3px solid", borderColor: "text.secondary", borderRadius: "4px", backgroundColor: c.bubbleInset }}>
      <Typography component="p" sx={{ m: 0, fontSize: "0.71875rem", fontWeight: 600, color: c.meta }}>{who ? `Reply to ${who}` : "Reply"}</Typography>
      <Typography component="p" sx={{ m: 0, fontSize: "0.78125rem", lineHeight: 1.5, color: c.meta, overflowWrap: "anywhere", display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{text}</Typography>
    </Box>
  );
}
