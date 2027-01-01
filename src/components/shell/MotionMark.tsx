"use client";

// The mark in motion, for the sign-in page: the ring draws itself, a story comes in from the left through its opening,
// and the dot answers. Same drawing as VartamaanMark. Only transform, opacity and the dash move.
import { Box } from "@mui/material";
import { keyframes } from "@mui/material/styles";

const ring = keyframes({ from: { strokeDashoffset: 1 }, to: { strokeDashoffset: 0 } });
const story = keyframes({ from: { opacity: 0, transform: "translateX(-46px)" }, to: { opacity: 1, transform: "none" } });
const dot = keyframes({ "0%": { transform: "scale(0)" }, "60%": { transform: "scale(1.25)" }, "100%": { transform: "scale(1)" } });
const storyAgain = keyframes({
  "0%": { opacity: 0, transform: "translateX(-46px)" },
  "45%, 70%": { opacity: 1, transform: "none" },
  "100%": { opacity: 0, transform: "translateX(14px)" },
});
const dotAgain = keyframes({ "0%, 40%": { transform: "scale(1)" }, "58%": { transform: "scale(1.3)" }, "80%, 100%": { transform: "scale(1)" } });
const EASE = "cubic-bezier(0.23, 1, 0.32, 1)";

interface Props {
  size?: number;
  /** Seconds before it starts */
  delay?: number;
  /** One after another, `every` seconds apart: while signing in, and quietly behind the headline */
  every?: number;
  /** The ring is there from the start */
  drawn?: boolean;
}

export default function MotionMark({ size = 24, delay = 0, every, drawn = false }: Props) {
  const after = drawn ? delay : delay + 0.35;
  return (
    <Box component="svg" height={size} width={(size * 130) / 110} viewBox="0 0 130 110" fill="none" aria-hidden="true" sx={{ display: "block", flexShrink: 0 }}>
      <Box component="path" d="M40.36 35 A40 40 0 1 1 40.36 75" stroke="currentColor" strokeWidth="15" pathLength={1}
        sx={drawn ? undefined : { strokeDasharray: 1, animation: `${ring} 0.7s ${EASE} ${delay}s both` }} />
      <Box component="rect" x="0" y="47.5" width="54" height="15" fill="currentColor"
        sx={{ animation: every ? `${storyAgain} ${every}s ${EASE} ${after}s infinite both` : `${story} 0.5s ${EASE} ${after}s both` }} />
      <Box component="circle" cx="75" cy="55" r="13" fill="currentColor"
        sx={{ transformBox: "fill-box", transformOrigin: "center", animation: every ? `${dotAgain} ${every}s ease-in-out ${after}s infinite` : `${dot} 0.45s ease-out ${after + 0.25}s both` }} />
    </Box>
  );
}
