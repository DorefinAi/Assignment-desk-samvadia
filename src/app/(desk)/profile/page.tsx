"use client";

// A person's own work and the leaderboard: /profile, /profile?tab=leaderboard, and for who manages users
// /profile?user=<id>. Opened from the account menu and from Users and roles.
import React, { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Box, Tab, Tabs } from "@mui/material";
import { apiEnabled } from "@/lib/api";
import { EmptyState } from "@/components/common/shared";
import ProfileView from "@/components/profile/ProfileView";
import LeaderboardView from "@/components/profile/LeaderboardView";

export default function ProfilePage() {
  return (
    <Suspense>
      <Profile />
    </Suspense>
  );
}

function Profile() {
  const params = useSearchParams();
  const router = useRouter();
  const user = params.get("user");
  const board = params.get("tab") === "leaderboard";
  return (
    <Box sx={{ px: { xs: 2, md: 3 }, py: 2, maxWidth: 1120, mx: "auto" }}>
      <Tabs value={board ? "leaderboard" : "profile"} onChange={(_, tab) => router.replace(tab === "leaderboard" ? "/profile?tab=leaderboard" : "/profile")} sx={{ mb: 2, minHeight: 40, "& .MuiTab-root": { minHeight: 40, textTransform: "none", fontSize: "0.875rem" } }}>
        <Tab value="profile" label={user && !board ? "Profile" : "My profile"} />
        <Tab value="leaderboard" label="Leaderboard" />
      </Tabs>
      {!apiEnabled ? <EmptyState title="Not on sample data" hint="Profiles count real approvals, so they need the Samvadia server." />
        : board ? <LeaderboardView /> : <ProfileView key={user ?? "me"} userId={user} />}
    </Box>
  );
}
