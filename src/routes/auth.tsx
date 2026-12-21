import { useState } from "react";
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import { ArrowLeft, Loader2 } from "lucide-react";
import { BrandMark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { ensureUserProfile, loadCurrentUserProfile } from "@/lib/data";
import { auth, googleProvider, setCachedAccessToken } from "@/lib/firebase";

export const Route = createFileRoute("/auth")({
  ssr: false,
  beforeLoad: async () => {
    const profile = await loadCurrentUserProfile();
    if (profile) {
      if (profile.role === "admin" || profile.role === "hr") {
        throw redirect({ to: "/dashboard" });
      }
      throw redirect({ to: "/pending" });
    }
  },
  head: () => ({
    meta: [
      { title: "HR Sign In — Medical Insurance Portal" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
    setBusy(true);
    setError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
      setCachedAccessToken(oauthCred?.accessToken ?? null);
      const profile = await ensureUserProfile(cred.user);
      if (profile.role === "admin" || profile.role === "hr") {
        await navigate({ to: "/dashboard" });
      } else {
        await navigate({ to: "/pending" });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("popup-blocked")) {
        setError(
          "Your browser blocked the sign-in popup. Allow popups for this site or open the portal link in a new tab.",
        );
      } else if (msg.includes("popup-closed-by-user") || msg.includes("cancelled-popup-request")) {
        setError("Sign-in window was closed before completing.");
      } else {
        setError("Could not sign in with Google. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm rounded-xl border border-border bg-card p-8 text-center shadow-sm">
        <BrandMark className="mx-auto size-12" />
        <h1 className="mt-5 text-xl font-semibold text-foreground">HR staff sign in</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Sign in with your Google account to access employee records, reviews, and insurer reports.
        </p>
        {error ? (
          <p
            className="mt-4 rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive"
            role="alert"
          >
            {error}
          </p>
        ) : null}
        <Button className="mt-6 w-full" size="lg" disabled={busy} onClick={() => void signIn()}>
          {busy ? <Loader2 className="animate-spin" /> : null}
          Continue with Google
        </Button>
        <Link
          to="/"
          className="mt-5 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> Back to portal home
        </Link>
      </div>
    </div>
  );
}
