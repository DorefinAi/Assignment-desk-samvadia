"use client";

// A chat bubble's time line, shared by the story card's bubbles (ThreadView) and the newsroom's replies on the chat
// wall (NewsroomReply): the sent time, "Taken in HH:MM" when a reporter's message reached Samvadia late, and
// WhatsApp ticks on the newsroom's own replies.
import React from "react";
import { Box, Typography } from "@mui/material";
import { Check, CheckCheck } from "lucide-react";
import { DeliveryStatus, isOutgoing, ThreadMessage } from "@/types/desk";
import { ChatColors } from "./chatTheme";
import { clockTime, takenInLate } from "./threadModel";

const DELIVERY_LABEL: Record<DeliveryStatus, string> = { sent: "Sent", delivered: "Delivered", read: "Read", failed: "Not delivered" };

/** "18 Dec 2026, 01:42" for hover titles */
const fullTime = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

/** WhatsApp ticks on a newsroom reply: one grey (sent), two grey (delivered), two blue (read); "Not delivered" in red */
function Ticks({ message, c }: { message: ThreadMessage; c: ChatColors }) {
  const status = message.deliveryStatus;
  if (!status) return null;
  const at = message.deliveryStatusAt;
  const label = DELIVERY_LABEL[status];
  const title = at ? `${label} at ${fullTime(at)}` : label;
  if (status === "failed") {
    return (
      <Box component="span" title={title} sx={{ color: c.failed, fontWeight: 600 }}>
        {label}
      </Box>
    );
  }
  const Icon = status === "sent" ? Check : CheckCheck;
  return (
    <Box component="span" role="img" aria-label={at ? `${label} ${clockTime(at)}` : label} title={title} sx={{ display: "inline-flex", color: status === "read" ? c.tickRead : c.meta }}>
      <Icon size={15} strokeWidth={2} aria-hidden />
    </Box>
  );
}

/** The time, plus "Taken in HH:MM" on a late reporter's message, or the ticks on a newsroom reply */
export function TimeLine({ message, at, c, hideTime = false, hideLate = false }: { message: ThreadMessage; at: string; c: ChatColors; /** The card says this time already */ hideTime?: boolean; hideLate?: boolean }) {
  const late = hideLate ? null : takenInLate(message);
  return (
    <>
      {!hideTime && <time dateTime={at}>{clockTime(at)}</time>}
      {late && (
        <Box component="span" title={`Sent ${fullTime(message.receivedAt)}, taken in by Samvadia ${fullTime(late)}`}>
          {hideTime ? "" : "· "}Taken in <time dateTime={late}>{clockTime(late)}</time>
        </Box>
      )}
      {isOutgoing(message) && <Ticks message={message} c={c} />}
    </>
  );
}

export const timeLineSx = (c: ChatColors) => ({ display: "inline-flex", alignItems: "center", gap: 0.5, fontSize: "0.6875rem", lineHeight: "15px", color: c.meta, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }) as const;

/** WhatsApp's time stamp: floats to the end of the last line, or drops under it when the line is full */
export function Stamp({ message, at, c, hideTime, hideLate }: { message: ThreadMessage; at: string; c: ChatColors; hideTime?: boolean; hideLate?: boolean }) {
  return (
    <Typography component="span" sx={{ ...timeLineSx(c), float: "right", position: "relative", top: 7, ml: 1.5, mb: "-2px" }}>
      <TimeLine message={message} at={at} c={c} hideTime={hideTime} hideLate={hideLate} />
    </Typography>
  );
}
