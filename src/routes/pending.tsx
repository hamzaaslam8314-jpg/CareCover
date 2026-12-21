import { useState } from "react";
import { createFileRoute, redirect, useNavigate, useRouter } from "@tanstack/react-router";
import { signOut } from "firebase/auth";
import { Clock, LogOut, RefreshCw } from "lucide-react";
import { BrandMark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { loadCurrentUserProfile } from "@/lib/data";
import { auth } from "@/lib/firebase";

export const Route = createFileRoute("/pending")({
  ssr: false,
  beforeLoad: async () => {
    const profile = await loadCurrentUserProfile();
    if (!profile) throw redirect({ to: "/auth" });
    if (profile.role === "admin" || profile.role === "hr") {
      throw redirect({ to: "/dashboard" });
    }
    return { profile };
  },
  head: () => ({
    meta: [
      { title: "Access Pending — Medical Insurance Portal" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PendingPage,
});

function PendingPage() {
  const { profile } = Route.useRouteContext();
  const navigate = useNavigate();
  const router = useRouter();
  const [checking, setChecking] = useState(false);

  async function recheck() {
    setChecking(true);
    try {
      await router.invalidate();
      const updated = await loadCurrentUserProfile();
      if (updated && (updated.role === "admin" || updated.role === "hr")) {
        await navigate({ to: "/dashboard" });
      }
    } finally {
      setChecking(false);
    }
  }

  async function handleSignOut() {
    await signOut(auth);
    await navigate({ to: "/auth" });
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-8 text-center shadow-sm">
        <BrandMark className="mx-auto size-12" />
        <Clock className="mx-auto mt-4 size-7 text-warning" />
        <h1 className="mt-3 text-xl font-semibold text-foreground">Access pending approval</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          You are signed in as <span className="font-medium text-foreground">{profile.email}</span>,
          but an administrator has not assigned you an HR or Admin role yet.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button variant="outline" disabled={checking} onClick={() => void recheck()}>
            <RefreshCw className={checking ? "animate-spin" : undefined} /> Check again
          </Button>
          <Button variant="ghost" onClick={() => void handleSignOut()}>
            <LogOut /> Sign out
          </Button>
        </div>
      </div>
    </div>
  );
}
