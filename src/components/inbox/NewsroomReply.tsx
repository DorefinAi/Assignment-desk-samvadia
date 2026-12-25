"use client";

// The newsroom's own replies, sent from its WhatsApp Business phone, standing on the chat wall between the story
// cards the way WhatsApp shows a sent message: right side, the sent-bubble colour, the tail on the first bubble,
// the time and delivery ticks bottom-right. Never part of a story card, its text or its counts.
import React, { useMemo } from "react";
import { Box, Typography } from "@mui/material";
import { ThreadMessage } from "@/types/desk";
import RichText from "./RichText";
import { ChatColors, useChatColors } from "./chatTheme";
import { Stamp } from "./MessageTime";
import ChangeNote from "./ChangeNote";
import QuotedLine from "./QuotedLine";

const shadow = "0 1px 0.5px rgba(11, 20, 26, 0.13)";
const TEXT = { fontSize: "0.90625rem", lineHeight: 1.6, display: "flow-root" } as const;

const bubbleSx = (c: ChatColors, first: boolean) => ({
  position: "relative",
  width: "fit-content",
  maxWidth: "100%",
  px: 1.125,
  py: 0.75,
  borderRadius: "8px",
  backgroundColor: c.bubble,
  color: "text.primary",
  boxShadow: shadow,
  // WhatsApp's tail, top right, on the first bubble only
  ...(first && {
    borderTopRightRadius: 0,
    "&::before": { content: '""', position: "absolute", top: 0, right: -8, width: 0, height: 0, borderTop: `7px solid ${c.bubble}`, borderLeft: `7px solid ${c.bubble}`, borderBottom: "7px solid transparent", borderRight: "7px solid transparent" },
  }),
});

interface Props {
  /** Replies sent in a row, oldest first */
  messages: ThreadMessage[];
  /** Chat search text, marked in the replies too */
  highlight?: string;
}

export default React.memo(function NewsroomReply({ messages, highlight = "" }: Props) {
  const base = useChatColors();
  // Inside the sent bubble: its own surface, and a time / tick colour that reads on it
  const c = useMemo(() => ({ ...base, bubble: base.outBubble, meta: base.outMeta }), [base]);
  return (
    <Box
      component="article"
      aria-label="Newsroom, reply sent from the newsroom phone"
      sx={{ alignSelf: "flex-end", flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "3px", maxWidth: { xs: "88%", md: "70%", lg: "60%", xl: "52%" }, mr: 1 }}
    >
      {messages.map((m, i) => (
        <Box key={m.id} sx={bubbleSx(c, i === 0)}>
          {i === 0 && (
            <Typography component="h3" title={m.senderContact || undefined} sx={{ m: 0, mb: "1px", fontSize: "0.78125rem", fontWeight: 600, lineHeight: 1.4, color: c.meta }}>
              Newsroom
            </Typography>
          )}
          <QuotedLine message={m} c={c} />
          <Typography component="div" sx={{ ...TEXT, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            <RichText text={(m.bodyText || m.text).trim()} highlight={highlight} />
            <Stamp message={m} at={m.receivedAt} c={c} />
          </Typography>
          <ChangeNote message={m} c={c} />
        </Box>
      ))}
    </Box>
  );
});
