// Message text with clickable links and, while searching the chat, the matches marked.
import React from "react";
import { Box } from "@mui/material";

const URL_RE = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;
// Trailing punctuation usually ends the sentence, not the link
const TRAIL = /[.,;:!?)\]}]+$/;

function marked(text: string, query: string, keyBase: string): React.ReactNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return [text];
  const out: React.ReactNode[] = [];
  const lower = text.toLowerCase();
  let at = 0;
  let n = 0;
  for (let i = lower.indexOf(q); i !== -1; i = lower.indexOf(q, i + q.length)) {
    if (i > at) out.push(text.slice(at, i));
    out.push(
      <Box component="mark" key={`${keyBase}-m${n++}`} data-hit="" sx={{ backgroundColor: "rgba(194, 65, 12, 0.18)", color: "inherit", borderRadius: "2px", "&[data-current]": { backgroundColor: "rgba(194, 65, 12, 0.45)", outline: "1px solid #C2410C" } }}>
        {text.slice(i, i + q.length)}
      </Box>
    );
    at = i + q.length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

export default function RichText({ text, highlight = "" }: { text: string; highlight?: string }) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(URL_RE)) {
    const start = m.index ?? 0;
    let url = m[0];
    const trail = TRAIL.exec(url)?.[0] ?? "";
    if (trail) url = url.slice(0, -trail.length);
    if (start > last) parts.push(...marked(text.slice(last, start), highlight, `t${n}`));
    const href = url.startsWith("http") ? url : `https://${url}`;
    parts.push(
      <Box component="a" key={`a${n}`} href={href} target="_blank" rel="noopener noreferrer" onClick={(e: React.MouseEvent) => e.stopPropagation()} sx={{ color: "text.primary", fontWeight: 500, textDecoration: "underline", textUnderlineOffset: "2px", wordBreak: "break-all", "&:hover": { textDecoration: "none" } }}>
        {marked(url, highlight, `u${n}`)}
      </Box>
    );
    last = start + url.length;
    n++;
  }
  if (last < text.length) parts.push(...marked(text.slice(last), highlight, `t${n}`));
  return <>{parts}</>;
}
