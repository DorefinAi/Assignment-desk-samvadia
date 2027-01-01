"use client";

// Intake shows every story as a chat, WhatsApp Web style, whether it came by WhatsApp or email.
// These are the surface colours for each theme; text and buttons keep the desk theme. The WhatsApp values follow jazimabbas/whatsapp-web-ui (light and dark).
import { useTheme } from "@mui/material";
import { Source } from "@/types/desk";

export interface ChatColors {
  /** Conversation background */
  wall: string;
  /** Line colour of the newsroom doodles on the wall */
  wallDoodle: string;
  /** The wall's repeating doodle tile, ready for background-image */
  wallpaper: string;
  /** Header and composer bars */
  bar: string;
  bubble: string;
  /** Rows inside a bubble (attachments) */
  bubbleInset: string;
  /** Time stamps, previews, secondary text */
  meta: string;
  list: string;
  listHover: string;
  listSelected: string;
  /** Hairlines between list rows */
  line: string;
  /** Active filter pill */
  pill: string;
  pillText: string;
  /** "Waiting for review" dot and time */
  unread: string;
  /** Sender name colour inside a bubble, per source */
  name: Record<Source, string>;
  /** The "TODAY" tag above the messages */
  dateTag: string;
  dateTagText: string;
  /** Yellow notice strip in the chat (rejected, sent to Octopus) */
  notice: string;
  noticeText: string;
  /** The newsroom's own replies (sent from its WhatsApp Business phone): WhatsApp's sent bubble, on the right of the wall */
  outBubble: string;
  /** Name and time inside that bubble; 4.5:1 or better on outBubble */
  outMeta: string;
  /** Blue "read" ticks on a newsroom reply (3:1 or better on outBubble) */
  tickRead: string;
  /** "Not delivered" on a newsroom reply (4.5:1 or better on outBubble) */
  failed: string;
  /** The border of a story that is in New story, there and in the chat */
  inDraft: string;
}

// ─── Chat wallpaper ────────────────────────────────────────────────────────────
// Our own newsroom doodles (drawn for the desk, not taken from any chat app): thin-line icons on a 400px tile,
// each turned a little, all kept 20px or more inside the edges (measured: 21px at the closest) so none is cut
// where the tiles meet.
// Each icon is drawn in a 24-unit box; the stroke stays 1.2px whatever the scale.
// SenderConversation puts it on the message pane with background-attachment "scroll", so it stays still behind the messages.
const DOODLES: Record<string, string> = {
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>',
  camera: '<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.5"/>',
  video: '<rect x="2" y="7" width="13" height="10" rx="2"/><path d="M15 10.5l6-3.5v10l-6-3.5"/>',
  paper: '<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M6 8h12M6 11h5M6 14h5M6 17h5"/><rect x="13" y="11" width="5" height="6"/>',
  pen: '<path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3"/>',
  notepad: '<rect x="5" y="4" width="14" height="17" rx="1.5"/><path d="M8.5 2.5v3M12 2.5v3M15.5 2.5v3M8 10h8M8 13.5h8M8 17h5"/>',
  dish: '<path d="M4.5 9.5a10 10 0 0 0 10 10zM9.5 14.5l5-5M17 4.5a4 4 0 0 1 2.5 2.5M17.5 1.5a7 7 0 0 1 5 5"/><circle cx="15.5" cy="8.5" r="1.3"/>',
  tower: '<path d="M12 9l-4 12M12 9l4 12M9.3 17h5.4M8 4.5a5 5 0 0 0 0 6M16 4.5a5 5 0 0 1 0 6M5.5 2.5a8.5 8.5 0 0 0 0 10M18.5 2.5a8.5 8.5 0 0 1 0 10"/><circle cx="12" cy="7.5" r="1.5"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5l5.5 3.5-5.5 3.5z"/>',
  pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  mail: '<rect x="3" y="6" width="18" height="12" rx="1.5"/><path d="M3.5 7l8.5 6.5L20.5 7"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M10.5 18.5h3"/>',
  speech: '<path d="M4 5h16v10H10l-4 4v-4H4z"/><path d="M8 9h8M8 12h5"/>',
  coffee: '<path d="M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 10.5h1.5a2.5 2.5 0 0 1 0 5H16M8.5 3.5c-.8 1 .8 2 0 3M12 3.5c-.8 1 .8 2 0 3"/>',
  headphones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>',
  hash: '<path d="M9.5 4l-2 16M16.5 4l-2 16M5 9h15M4 15h15"/>',
  quote: '<path d="M5 17c3-1.5 4-4 4-7H5V5h5v5M14 17c3-1.5 4-4 4-7h-4V5h5v5"/>',
  wave: '<path d="M4 10a11 11 0 0 1 16 0M7 13.5a6.5 6.5 0 0 1 10 0"/><circle cx="12" cy="17.5" r="1.2"/>',
  bookmark: '<path d="M7 3.5h10v17l-5-4-5 4z"/>',
  // Small marks, so the wall reads as texture rather than rows of icons
  dot: '<circle cx="12" cy="12" r="2"/>',
  spark: '<path d="M12 7v10M7 12h10"/>',
};

/** [icon, x, y, degrees, scale] on the 400px tile: 16 icons in a loose scatter, smaller ones where four cells meet.
 *  Every shape stays 20px or more inside the edges. */
const DOODLE_LAYOUT: [string, number, number, number, number][] = [
  ["mic", 50, 44, -18, 1.6], ["paper", 158, 58, 12, 1.5], ["clock", 238, 34, -6, 1.3], ["camera", 346, 66, 20, 1.6],
  ["pin", 40, 160, 10, 1.45], ["dish", 162, 146, -22, 1.65], ["coffee", 262, 162, 14, 1.45], ["mail", 352, 140, -12, 1.5],
  ["video", 62, 262, -10, 1.6], ["tower", 148, 252, 8, 1.45], ["pen", 248, 248, -24, 1.55], ["speech", 352, 258, 10, 1.45],
  ["phone", 44, 356, 22, 1.4], ["notepad", 146, 360, -12, 1.5], ["play", 256, 350, 16, 1.35], ["headphones", 356, 362, -18, 1.45],
  ["hash", 104, 104, 12, 0.85], ["quote", 206, 98, -8, 0.9], ["wave", 300, 106, 16, 0.95],
  ["bookmark", 98, 206, -14, 0.9], ["spark", 210, 204, 20, 1.1], ["hash", 302, 196, -20, 0.8],
  ["wave", 102, 306, -12, 0.9], ["bookmark", 200, 302, 18, 0.85], ["quote", 304, 310, 6, 0.85],
  ["dot", 26, 102, 0, 0.9], ["dot", 374, 206, 0, 0.9], ["dot", 202, 374, 0, 0.9], ["spark", 252, 104, 0, 0.7], ["dot", 156, 202, 0, 0.8],
];

/** The tile as a CSS url(): one data URL per theme, built once, so the wall costs no request */
function doodleTile(stroke: string): string {
  const shapes = DOODLE_LAYOUT.map(([name, x, y, deg, scale]) => `<g transform="translate(${x} ${y}) rotate(${deg}) scale(${scale}) translate(-12 -12)">${DOODLES[name]}</g>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400"><g fill="none" stroke="${stroke}" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">${shapes.replace(/<(path|rect|circle) /g, '<$1 vector-effect="non-scaling-stroke" ')}</g></svg>`;
  return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
}

/** Doodles a few percent darker (light) or lighter (dark) than the wall, in the same hue */
const LIGHT_DOODLE = "#dad3c7";
const DARK_DOODLE = "#19262d";

const LIGHT: ChatColors = {
  wall: "#efeae2",
  wallDoodle: LIGHT_DOODLE,
  wallpaper: doodleTile(LIGHT_DOODLE),
  bar: "#ededed",
  bubble: "#ffffff",
  bubbleInset: "#f5f5f5",
  meta: "#667781",
  list: "#ffffff",
  listHover: "#f5f5f5",
  listSelected: "#ebebeb",
  line: "#ededed",
  pill: "#d9fdd3",
  pillText: "#0a6b37",
  unread: "#1a9e4b",
  name: { whatsapp: "#0a7a3e", outlook: "#0f6cbd", portal: "#7C3AED", desk: "#92400E" },
  dateTag: "#e1f2fa",
  dateTagText: "#1f2a30",
  notice: "#fdf4c5",
  noticeText: "#3d3200",
  outBubble: "#d9fdd3",
  outMeta: "#54656f",
  tickRead: "#027eb5",
  failed: "#c5221f",
  inDraft: "#7C3AED",
};

const DARK: ChatColors = {
  wall: "#0b141a",
  wallDoodle: DARK_DOODLE,
  wallpaper: doodleTile(DARK_DOODLE),
  bar: "#323739",
  bubble: "#262d31",
  bubbleInset: "#1e2428",
  meta: "#a6a8aa",
  list: "#131c21",
  listHover: "#1e2a30",
  listSelected: "#323739",
  line: "#3c4247",
  pill: "#103529",
  pillText: "#4ade80",
  unread: "#25d366",
  name: { whatsapp: "#4ade80", outlook: "#6cb4ff", portal: "#C4B5FD", desk: "#FBBF24" },
  dateTag: "#1e2a30",
  dateTagText: "rgba(241, 241, 242, 0.92)",
  notice: "#20272b",
  noticeText: "#fad964",
  outBubble: "#005c4b",
  outMeta: "#c4cfcc",
  tickRead: "#53bdeb",
  failed: "#ffb4ab",
  inDraft: "#A78BFA",
};

export function useChatColors(): ChatColors {
  return useTheme().palette.mode === "dark" ? DARK : LIGHT;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

/** The chat list's round filter pills (sources, status tabs, list filters) */
export const pillSx = (c: ChatColors, active: boolean) => ({
  display: "inline-flex",
  alignItems: "center",
  gap: 0.5,
  height: 30,
  px: 1.25,
  border: 0,
  borderRadius: "999px",
  backgroundColor: active ? c.pill : c.bar,
  color: active ? c.pillText : c.meta,
  fontFamily: "inherit",
  fontSize: "0.75rem",
  fontWeight: 600,
  whiteSpace: "nowrap",
  cursor: "pointer",
  flexShrink: 0,
  "&:hover": { filter: "brightness(0.97)" },
});
