"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { Box, Button, IconButton, InputAdornment, MenuItem, TextField, Typography } from "@mui/material";
import { Eye, EyeOff, FolderTree, Inbox, Moon, Rss, Send, Sun } from "lucide-react";
import { accessOf, readSession, Session, signIn, signInWithApi, useSession } from "@/lib/auth";
import { API_URL, apiEnabled } from "@/lib/api";
import SignInStage, { Stage } from "@/components/shell/SignInStage";
import VartamaanMark from "@/components/shell/VartamaanMark";
import { useThemeMode } from "@/providers/MuiProvider";
import { homePage, Role, ROLE_META, ROLES } from "@/lib/rbac";

// Same look as the digital desk's sign-in (near-black / near-white surfaces, one raised card),
// with the assignment desk's own accent (the orange used for "waiting on the desk") in place of red.
// Status colours are darker in light mode to keep AA contrast.
const PALETTES = {
  dark: {
    bg: "#08090b",
    card: "#111216",
    field: "rgba(255,255,255,0.03)",
    tile: "rgba(255,255,255,0.06)",
    hair: "rgba(255,255,255,0.08)",
    hair2: "rgba(255,255,255,0.14)",
    hairHover: "rgba(255,255,255,0.3)",
    ink: "#f4f5f7",
    ink2: "#a9acb5",
    ink3: "#80838d",
    btnHover: "#ffffff",
    btnDisabled: "rgba(255,255,255,0.12)",
    cardShadow: "0 40px 80px -40px rgba(0,0,0,0.9)",
    error: "#ff6b5e",
    wire: "#c2410c",
    working: "#fb923c",
    done: "#3fe0a5",
  },
  light: {
    bg: "#f6f6f7",
    card: "#ffffff",
    field: "#ffffff",
    tile: "rgba(0,0,0,0.05)",
    hair: "rgba(0,0,0,0.08)",
    hair2: "rgba(0,0,0,0.16)",
    hairHover: "rgba(0,0,0,0.35)",
    ink: "#0b0c0f",
    ink2: "#4b4e56",
    ink3: "#686b73",
    btnHover: "#2a2c32",
    btnDisabled: "rgba(0,0,0,0.08)",
    cardShadow: "0 30px 60px -36px rgba(0,0,0,0.25)",
    error: "#c62828",
    wire: "#c2410c",
    working: "#c2410c",
    done: "#047857",
  },
};

const EASE = "cubic-bezier(0.23, 1, 0.32, 1)";

// Laptops under ~840px tall: the rundown folds into one row of four instead of a list
const SHORT_DESKTOP = "@media (min-width: 900px) and (max-height: 839.95px)";

// What the desk does with one story, in order
const RUNDOWN = [
  { name: "Inbox", detail: "WhatsApp and Outlook in one place", Icon: Inbox },
  { name: "Slug", detail: "Slug and FTP folder made for you", Icon: FolderTree },
  { name: "Approved", detail: "The desk decides once", Icon: Send },
  { name: "Octopus", detail: "Sent on by the RSS feed", Icon: Rss },
];

const STAGES = [
  { label: "Waiting", tone: "ink3" },
  { label: "Working", tone: "working" },
  { label: "Done", tone: "done" },
] as const;

// Rundown plays once: each step moves Waiting -> Working -> Done, a step behind the one above
const FINAL_STEP = RUNDOWN.length - 1 + STAGES.length - 1;

const TICKER = [
  "WhatsApp and Outlook in one inbox",
  "Slug and FTP folder made for you",
  "Approved stories go to Octopus by RSS",
  "Assign a story to a reporter from the desk",
];

// Entrance: header, headline, form, rundown, ticker rise in that order
const rise = (step: number) => ({
  animation: `loginRise 0.7s ${EASE} both`,
  animationDelay: `${0.05 + step * 0.08}s`,
});
// The sign-in card only fades in: a field that takes focus while its card still moves has its label and outline jump
// (owner, 1 Jan 2027)
const fadeIn = (step: number) => ({
  animation: `loginFade 0.5s ${EASE} both`,
  animationDelay: `${0.05 + step * 0.08}s`,
});

// The page gives way to the mark (SignInStage) while signing in
const FADE_MS = 200;
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const istTime = () =>
  new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });

/** First page this account may open (not everyone has the overview); the desk explains if there is none */
const firstPage = (session: Session) => {
  const access = accessOf(session);
  return (access && homePage(access)) ?? "/dashboard";
};

export default function LoginPage() {
  const router = useRouter();
  const session = useSession();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  // Demo data only: the role is picked here so each view can be tried. With the backend, the account decides it.
  const [role, setRole] = useState<Role>("assignment_desk");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [clock, setClock] = useState("");
  const { mode, toggleTheme } = useThemeMode();
  const C = PALETTES[mode];

  const card = useRef<HTMLFormElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const corner = useRef<HTMLSpanElement>(null);
  const stage = useRef<Stage>(null);
  /** The opening has come as far as the page, and the mark to its corner */
  const [opened, setOpened] = useState(false);
  const endOpening = useRef<() => void>(() => undefined);
  const [landed, setLanded] = useState(false);
  /** Signing in on this page: the mark has the window, and the welcome plays before the desk opens */
  const signingIn = useRef(false);
  const [onStage, setOnStage] = useState(false);
  const [refused, setRefused] = useState(false);

  useEffect(() => {
    if (session && !signingIn.current) router.replace(firstPage(session));
  }, [session, router]);

  // The opening. A key or a click ends it at once: somebody who wants to type does not wait for it
  useEffect(() => {
    const mark = stage.current;
    if (!mark || readSession()) return;
    const end = () => {
      endOpening.current = () => undefined;
      window.removeEventListener("keydown", skip);
      window.removeEventListener("pointerdown", skip);
      flushSync(() => { setOpened(true); setLanded(true); }); // the small mark is there before the large one goes
      mark.clear();
    };
    endOpening.current = end;
    const skip = (event: Event) => {
      end();
      if (!(event instanceof KeyboardEvent) || document.activeElement !== document.body) return;
      if (event.key === "Tab" || event.key === "Enter") event.preventDefault(); // it only skips, it does not send the empty form
      usernameRef.current?.focus();
    };
    window.addEventListener("keydown", skip);
    window.addEventListener("pointerdown", skip);
    const play = async () => {
      await mark.open();
      if (corner.current) {
        const there = mark.flyTo(corner.current.getBoundingClientRect());
        setOpened(true);
        await there;
      }
      end();
    };
    const start = setTimeout(() => { if (calm()) end(); else void play(); }, 0);
    return () => {
      clearTimeout(start);
      window.removeEventListener("keydown", skip);
      window.removeEventListener("pointerdown", skip);
      mark.clear();
    };
  }, []);

  const shake = () => {
    if (!calm()) card.current?.animate([0, -7, 6, -4, 3, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 360, easing: "ease-out" });
  };

  // IST clock, after hydration so the server HTML matches; the one-time rundown starts with the page
  useEffect(() => {
    const first = setTimeout(() => {
      setClock(istTime());
      if (calm()) {
        setStep(FINAL_STEP);
        usernameRef.current?.focus();  // no entrance, so no animationend to wait for
      }
    }, 0);
    const clockTimer = setInterval(() => setClock(istTime()), 15000);
    return () => {
      clearTimeout(first);
      clearInterval(clockTimer);
    };
  }, []);
  useEffect(() => {
    if (!opened) return;
    let rundownTimer: ReturnType<typeof setInterval> | undefined;
    const start = setTimeout(() => {
      rundownTimer = setInterval(() => {
        setStep((s) => {
          if (s + 1 >= FINAL_STEP && rundownTimer) clearInterval(rundownTimer);
          return Math.min(s + 1, FINAL_STEP);
        });
      }, 650);
    }, 900);
    return () => {
      clearTimeout(start);
      if (rundownTimer) clearInterval(rundownTimer);
    };
  }, [opened]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!username.trim() || !password) {
      setError("Enter your username and password.");
      shake();
      return;
    }
    endOpening.current(); // a password manager may send the form before the opening is over
    const mark = calm() ? null : stage.current;
    // Drawn first: without the last error line the button is a little higher
    flushSync(() => {
      setBusy(true);
      setError("");
      setRefused(false);
      setOnStage(!!mark);
    });
    signingIn.current = true;
    const gathered = mark && button.current ? mark.gather(button.current.getBoundingClientRect()) : Promise.resolve();
    try {
      let name = username.trim();
      if (apiEnabled) name = await signInWithApi(API_URL, name, password);
      else signIn(name, role);
      const first = readSession();
      if (!first) throw new Error("This browser does not keep the sign-in. Allow site data for Samvadia and try again.");
      router.prefetch(firstPage(first)); // the desk loads while the welcome plays
      await gathered;
      if (mark) await mark.welcome(`Welcome, ${name}`);
      const now = readSession();
      if (!now) throw new Error("You were signed out in another tab. Sign in again.");
      router.replace(firstPage(now));
    } catch (err) {
      // fetch itself throws a TypeError or a TimeoutError, with the browser's own words, when nothing answers
      const text = err instanceof TypeError || (err instanceof Error && err.name === "TimeoutError") ? "Samvadia does not answer. Check the internet connection and try again." : err instanceof Error ? err.message : "Could not sign in.";
      const wrong = text.startsWith("Wrong");
      await gathered;
      await mark?.refuse(wrong ? "Not recognised" : "Could not sign in");
      signingIn.current = false;
      // Drawn first: the error line moves the button the dot goes back to
      flushSync(() => {
        setError(text);
        setRefused(wrong);
        if (wrong) setPassword("");
      });
      if (mark && button.current) await mark.scatter(button.current.getBoundingClientRect());
      flushSync(() => { setBusy(false); setOnStage(false); });
      if (wrong) passwordRef.current?.focus();
      setTimeout(() => { if (!signingIn.current) mark?.clear(); }, FADE_MS); // not when it is already tried again
    }
  };

  const fieldSx = {
    "& .MuiOutlinedInput-root": {
      borderRadius: "12px",
      bgcolor: C.field,
      color: C.ink,
      // The desk theme sets 0.875rem for dense tables; the sign-in uses full-size fields
      fontSize: "1rem",
      "& fieldset": { borderColor: C.hair2 },
      "&:hover fieldset": { borderColor: C.hairHover },
      "&.Mui-focused fieldset": { borderColor: C.ink, borderWidth: "1px" },
      "&.Mui-error fieldset": { borderColor: C.error },
    },
    "& .MuiInputLabel-root": { color: C.ink3, fontSize: "1rem" },
    "& .MuiInputLabel-root.Mui-focused": { color: C.ink },
    "& .MuiInputLabel-root.Mui-error": { color: C.error },
    "& .MuiSelect-icon": { color: C.ink3 },
    "& .MuiFormHelperText-root": { color: C.ink3, mx: 0.5 },
    "& input:-webkit-autofill": {
      WebkitBoxShadow: `0 0 0 100px ${C.field} inset`,  // a saved password keeps the field's own colour
      WebkitTextFillColor: C.ink,
      caretColor: C.ink,
    },
  };

  return (
    <Box sx={{ height: "100dvh", bgcolor: C.bg, color: C.ink, 'html[data-theme="dark"] &': { bgcolor: PALETTES.dark.bg, color: PALETTES.dark.ink } }}>
    <SignInStage ref={stage} error={C.error} />
    {/* With reduced motion there is no stage to say it */}
    <Box role="status" sx={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" }}>{busy && !onStage ? "Signing in…" : ""}</Box>
    <Box
      sx={{
        // Exactly one screen tall, so the login never scrolls. The extras drop out as the screen gets
        // shorter; only a screen too short for the card (a phone on its side) lets the middle scroll,
        // so Sign in is always reachable.
        height: "100dvh",
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr)",
        gridTemplateRows: "auto minmax(0, 1fr) auto",
        overflow: "hidden",
        opacity: opened && !onStage ? 1 : 0,
        pointerEvents: opened && !onStage ? "auto" : "none",
        transition: `opacity ${FADE_MS}ms ease-out`,
        // What rises and fades in waits for the page
        "& *": opened ? {} : { animationPlayState: "paused !important" },
        "@keyframes loginRise": { from: { opacity: 0, transform: "translateY(14px)" }, to: { opacity: 1, transform: "none" } },
        "@keyframes loginFade": { from: { opacity: 0 }, to: { opacity: 1 } },
        "@keyframes loginTicker": { from: { transform: "translateX(0)" }, to: { transform: "translateX(-50%)" } },
        "@media (prefers-reduced-motion: reduce)": { opacity: 1, pointerEvents: "auto", transition: "none", "& *": { animation: "none !important", transition: "none !important" } },
      }}
    >
      {/* Top bar */}
      <Box
        component="header"
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 2,
          px: { xs: 2, sm: 4, md: 6 },
          py: { xs: 2, md: 3 },
          "@media (max-height: 759.95px)": { py: 1.25 },
          ...fadeIn(0),
        }}
      >
        <Box sx={{ display: "inline-flex", alignItems: "center", gap: 1.25, minWidth: 0 }}>
          <Box component="span" ref={corner} sx={{ display: "inline-flex", visibility: landed ? "visible" : "hidden", "@media (prefers-reduced-motion: reduce)": { visibility: "visible" } }}><VartamaanMark size={28} /></Box>
          <Typography component="span" sx={{ fontSize: "1.375rem", fontWeight: 600, letterSpacing: "-0.03em", lineHeight: 1.15 }}>
            Samvadia
          </Typography>
          <Typography component="span" noWrap sx={{ fontSize: "0.8125rem", color: C.ink3, display: { xs: "none", sm: "inline" } }}>
            Assignment desk
          </Typography>
        </Box>
        <Box sx={{ display: "inline-flex", alignItems: "center", gap: { xs: 1, sm: 2 } }}>
          <Typography component="span" sx={{ fontSize: "0.8125rem", color: C.ink3, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
            {clock && `${clock} IST`}
          </Typography>
          <IconButton
            onClick={toggleTheme}
            aria-label={mode === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            sx={{
              width: 44,
              height: 44,
              color: C.ink2,
              border: `1px solid ${C.hair2}`,
              borderRadius: "12px",
              "&:hover": { color: C.ink, bgcolor: C.tile },
              "&.Mui-focusVisible": { outline: `2px solid ${C.ink}`, outlineOffset: 2 },
            }}
          >
            {mode === "dark" ? <Sun size={18} /> : <Moon size={18} />}
          </IconButton>
        </Box>
      </Box>

      {/* Phone: headline, form stacked. Tablet: headline across, form and rundown side by side. Desktop: pitch left, form right */}
      <Box
        component="main"
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "minmax(0, 1.15fr) minmax(340px, 420px)" },
          gridTemplateAreas: { xs: '"pitch" "form" "rundown"', md: '"pitch form" "rundown form"' },
          "@media (min-width: 700px) and (max-width: 899.95px)": {
            gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
            gridTemplateAreas: '"pitch pitch" "form rundown"',
            columnGap: 3,
            alignItems: "start",
          },
          // "safe" keeps the top reachable when the stack is taller than the screen
          alignContent: "safe center",
          columnGap: { md: 6, lg: 12 },
          rowGap: { xs: 3, sm: 4, md: 5 },
          width: "100%",
          maxWidth: 1200,
          mx: "auto",
          px: { xs: 2, sm: 4, md: 6 },
          pt: { xs: 1, md: 4 },
          pb: { xs: 4, md: 6 },
          minHeight: 0,
          overflowY: "auto",
          "@media (max-height: 759.95px)": { pt: 0, pb: 2, rowGap: 2 },
          "@media (max-height: 699.95px)": { pb: 1.5, rowGap: 1.5 },
        }}
      >
        <Box sx={{ gridArea: "pitch", minWidth: 0, alignSelf: { md: "end" } }}>
          <Typography
            component="h1"
            sx={{
              // Sized by height as well as width, so a short laptop screen gets a shorter headline
              fontSize: "clamp(2rem, min(1.2rem + 4.6vw, 8.5vh), 4.5rem)",
              "@media (max-height: 699.95px)": { fontSize: "clamp(2rem, min(1.2rem + 4.6vw, 7vh), 4.5rem)" },
              lineHeight: 1,
              fontWeight: 700,
              letterSpacing: "-0.04em",
              m: 0,
              ...rise(1),
            }}
          >
            Every source.
            <Box component="span" sx={{ display: "block", color: C.ink3 }}>
              One desk.
            </Box>
          </Typography>
          <Typography
            sx={{
              mt: { xs: 1.5, md: 3 },
              maxWidth: 500,
              fontSize: "clamp(0.9375rem, 0.88rem + 0.25vw, 1.0625rem)",
              lineHeight: 1.6,
              color: C.ink2,
              ...rise(2),
              // The headline says enough when the screen is very short
              // (phones up to 899px tall: the demo role field makes the card taller than the digital desk's)
              "@media (max-height: 599.95px), (max-width: 899.95px) and (max-height: 699.95px), (max-width: 699.95px) and (max-height: 899.95px)": { display: "none" },
            }}
          >
            Samvadia brings WhatsApp and Outlook into one inbox for the 1st India News assignment desk, makes the slug and FTP
            folder, and sends approved stories to Octopus by RSS.
          </Typography>
        </Box>

        {/* Sign-in card: the one raised surface on the page */}
        <Box
          component="form"
          ref={card}
          onSubmit={handleSubmit}
          noValidate
          sx={{
            gridArea: "form",
            alignSelf: "center",
            width: "100%",
            maxWidth: { xs: 480, md: "none" },
            "@media (min-width: 700px)": { maxWidth: "none" },
            p: { xs: 2.5, sm: 4 },
            "@media (max-height: 699.95px)": { p: 2.5, gap: 2 },
            borderRadius: "20px",
            border: `1px solid ${C.hair2}`,
            bgcolor: C.card,
            boxShadow: C.cardShadow,
            display: "flex",
            flexDirection: "column",
            gap: 2.25,
            ...fadeIn(3),
          }}
          // Username takes focus once the card is there, not while it appears
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget && !username && document.activeElement === document.body) usernameRef.current?.focus();
          }}
        >
          <Box>
            <Typography component="h2" sx={{ fontSize: "1.375rem", fontWeight: 700, letterSpacing: "-0.02em", m: 0, color: C.ink }}>
              Sign in to the desk
            </Typography>
            <Typography sx={{ mt: 0.75, color: C.ink2, fontSize: "0.875rem" }}>
              {apiEnabled ? "Use your newsroom account." : "Demo data: pick a role to try each view."}
            </Typography>
          </Box>

          <TextField label="Username" inputRef={usernameRef} autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} fullWidth sx={fieldSx} />
          <TextField
            label="Password" inputRef={passwordRef} error={refused} type={showPassword ? "text" : "password"} autoComplete="current-password" value={password}
            onChange={(e) => { setPassword(e.target.value); setRefused(false); }} fullWidth sx={fieldSx}
            slotProps={{ input: { endAdornment: (
              <InputAdornment position="end">
                <IconButton
                  edge="end" size="small" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}
                  onClick={() => setShowPassword((shown) => !shown)} onMouseDown={(event) => event.preventDefault()}
                  sx={{ color: C.ink3, "&:hover": { color: C.ink } }}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </IconButton>
              </InputAdornment>
            ) } }}
          />
          {!apiEnabled && (
            <TextField select label="Role (demo)" value={role} onChange={(e) => setRole(e.target.value as Role)} fullWidth helperText={ROLE_META[role].description} sx={fieldSx}>
              {ROLES.map((r) => (
                <MenuItem key={r} value={r}>
                  {ROLE_META[r].label}
                </MenuItem>
              ))}
            </TextField>
          )}
          {error && (
            <Typography role="alert" sx={{ fontSize: "0.8125rem", fontWeight: 600, color: C.error }}>
              {error}
            </Typography>
          )}
          <Button
            ref={button}
            type="submit"
            fullWidth
            disabled={busy}
            sx={{
              mt: 0.5,
              minHeight: 50,
              borderRadius: "12px",
              bgcolor: C.ink,
              color: C.bg,
              fontSize: "0.9375rem",
              fontWeight: 700,
              textTransform: "none",
              transition: `transform 0.16s ${EASE}, background-color 0.16s ${EASE}`,
              "&:hover": { bgcolor: C.btnHover },
              "&:active": { transform: "scale(0.98)" },
              "&.Mui-focusVisible": { outline: `2px solid ${C.ink}`, outlineOffset: 3 },
              "&.Mui-disabled": { bgcolor: C.btnDisabled, color: C.ink3 },
            }}
          >
            {busy ? "Signing in…" : "Sign in"}
          </Button>
          <Typography sx={{ textAlign: "center", color: C.ink3, fontSize: "0.8125rem" }}>No account yet? Ask your desk admin for access.</Typography>
        </Box>

        {/* How one story moves through the desk: plays once on load, then rests on Done */}
        <Box sx={{ gridArea: "rundown", minWidth: 0, alignSelf: { md: "start" }, ...rise(4), "@media (max-width: 699.95px)": { display: "none" } }}>
          <Box
            role="img"
            aria-label="One story moving from the inbox to a slug, approval and Octopus"
            sx={{
              maxWidth: { xs: 480, md: 500 },
              "@media (min-width: 700px) and (max-width: 899.95px)": { maxWidth: "none" },
              borderRadius: "16px",
              border: `1px solid ${C.hair}`,
              overflow: "hidden",
              [SHORT_DESKTOP]: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(96px, 1fr))" },
            }}
          >
            <Typography
              sx={{ px: 2, py: 1.25, borderBottom: `1px solid ${C.hair}`, fontSize: "0.8125rem", fontWeight: 600, color: C.ink2, [SHORT_DESKTOP]: { gridColumn: "1 / -1" } }}
            >
              One story, inbox to Octopus
            </Typography>
            {RUNDOWN.map(({ name, detail, Icon }, i) => {
              const stage = STAGES[Math.max(0, Math.min(step - i, STAGES.length - 1))];
              const stageColor = C[stage.tone];
              return (
                <Box
                  key={name}
                  sx={{
                    display: "grid",
                    gridTemplateColumns: "32px minmax(0, 1fr) auto",
                    alignItems: "center",
                    gap: 1.5,
                    px: 2,
                    py: 1.25,
                    "& + &": { borderTop: `1px solid ${C.hair}` },
                    [SHORT_DESKTOP]: {
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "flex-start",
                      gap: 1,
                      px: 1.5,
                      "& + &": { borderTop: 0, borderLeft: `1px solid ${C.hair}` },
                    },
                  }}
                >
                  <Box sx={{ width: 32, height: 32, borderRadius: "8px", display: "grid", placeItems: "center", bgcolor: C.tile }}>
                    <Icon size={17} aria-hidden />
                  </Box>
                  <Box sx={{ minWidth: 0, maxWidth: "100%" }}>
                    <Typography noWrap sx={{ fontSize: "0.875rem", fontWeight: 600 }}>
                      {name}
                    </Typography>
                    <Typography noWrap sx={{ fontSize: "0.75rem", color: C.ink3, [SHORT_DESKTOP]: { display: "none" } }}>
                      {detail}
                    </Typography>
                  </Box>
                  <Box
                    key={stage.label}
                    sx={{ display: "inline-flex", alignItems: "center", gap: 0.75, fontSize: "0.75rem", fontWeight: 600, color: stageColor, animation: `loginRise 0.4s ${EASE} both` }}
                  >
                    <Box component="span" sx={{ width: 6, height: 6, borderRadius: "50%", bgcolor: stageColor }} />
                    {stage.label}
                  </Box>
                </Box>
              );
            })}
          </Box>
        </Box>
      </Box>

      {/* Wire ticker, the newsroom's own idiom */}
      <Box component="footer" sx={{ ...rise(5), "@media (max-height: 459.95px)": { display: "none" } }}>
        <Box
          sx={{
            display: "flex",
            alignItems: "stretch",
            borderTop: `1px solid ${C.hair}`,
            borderBottom: `1px solid ${C.hair}`,
            overflow: "hidden",
            "&:hover .login-ticker": { animationPlayState: "paused" },
          }}
        >
          <Box sx={{ flexShrink: 0, display: "flex", alignItems: "center", px: { xs: 1.5, sm: 2 }, bgcolor: C.wire, color: "#fff", fontSize: "0.75rem", fontWeight: 800, letterSpacing: "0.04em" }}>
            Desk wire
          </Box>
          <Box
            sx={{
              flex: 1,
              minWidth: 0,
              overflow: "hidden",
              maskImage: "linear-gradient(90deg, transparent, #000 4%, #000 96%, transparent)",
              WebkitMaskImage: "linear-gradient(90deg, transparent, #000 4%, #000 96%, transparent)",
            }}
          >
            <Box className="login-ticker" sx={{ display: "flex", width: "max-content", py: 1.25, animation: "loginTicker 40s linear infinite" }}>
              {/* Two copies so the loop is seamless; each copy is the list twice so it is wider than a desktop screen */}
              {[...TICKER, ...TICKER, ...TICKER, ...TICKER].map((line, i) => (
                <Box
                  key={i}
                  component="span"
                  aria-hidden={i >= TICKER.length}
                  sx={{ display: "inline-flex", alignItems: "center", gap: 3, pr: 3, fontSize: "0.8125rem", color: C.ink2, whiteSpace: "nowrap" }}
                >
                  {line}
                  <Box component="span" sx={{ width: 4, height: 4, borderRadius: "50%", bgcolor: C.ink3 }} />
                </Box>
              ))}
            </Box>
          </Box>
        </Box>
        <Typography sx={{ textAlign: "center", py: 1.75, px: 2, color: C.ink3, fontSize: "0.75rem", "@media (max-height: 759.95px)": { py: 1 } }}>
          Samvadia · Assignment desk · 1st India News
        </Typography>
      </Box>
    </Box>
    </Box>
  );
}
