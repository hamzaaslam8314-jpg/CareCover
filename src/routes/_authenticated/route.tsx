import { createFileRoute, Link, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { signOut } from "firebase/auth";
import {
  Banknote,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  LogOut,
  Settings2,
  ShieldCheck,
  UserMinus,
  Users,
} from "lucide-react";
import { BrandMark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { loadCurrentUserProfile } from "@/lib/data";
import { auth, clearCachedAccessToken } from "@/lib/firebase";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const profile = await loadCurrentUserProfile();
    if (!profile) throw redirect({ to: "/auth" });
    if (profile.role !== "admin" && profile.role !== "hr") {
      throw redirect({ to: "/pending" });
    }
    return { profile };
  },
  component: StaffLayout,
});

const NAV = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/employees", label: "Employees", icon: Users },
  { to: "/leavers", label: "Bulk leavers", icon: UserMinus },
  { to: "/premiums", label: "Premium settings", icon: Banknote },
  { to: "/reports", label: "Reports", icon: FileSpreadsheet },
  { to: "/settings", label: "Rules & form", icon: Settings2 },
  { to: "/activity", label: "Activity log", icon: History },
] as const;

function StaffLayout() {
  const { profile } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const linkClass =
    "flex shrink-0 items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium text-sidebar-foreground/85 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[status=active]:bg-sidebar-accent data-[status=active]:text-sidebar-accent-foreground";

  async function handleSignOut() {
    clearCachedAccessToken();
    await signOut(auth);
    queryClient.clear();
    await navigate({ to: "/auth" });
  }

  return (
    <div className="min-h-screen bg-background lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <aside className="bg-sidebar text-sidebar-foreground lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        <div className="flex items-center gap-3 px-4 py-4">
          <BrandMark className="size-8 shrink-0" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-sidebar-accent-foreground">
              Medical Insurance
            </p>
            <p className="truncate text-xs text-sidebar-foreground/70">HR portal</p>
          </div>
        </div>
        <nav
          aria-label="Main"
          className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-1 lg:flex-col lg:overflow-visible"
        >
          {NAV.map((item) => (
            <Link key={item.to} to={item.to} className={linkClass}>
              <item.icon className="size-4 shrink-0" /> {item.label}
            </Link>
          ))}
          {profile.role === "admin" ? (
            <Link to="/users" className={linkClass}>
              <ShieldCheck className="size-4 shrink-0" /> Staff access
            </Link>
          ) : null}
        </nav>
        <div className="hidden border-t border-sidebar-border p-3 lg:block">
          <div className="mb-2 px-3">
            <p className="truncate text-xs font-medium text-sidebar-accent-foreground">
              {profile.full_name}
            </p>
            <p className="truncate text-xs text-sidebar-foreground/70">{profile.email}</p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start gap-2.5 px-3 text-sidebar-foreground/85 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            onClick={() => void handleSignOut()}
          >
            <LogOut className="size-4 shrink-0" /> Sign out
          </Button>
        </div>
      </aside>
      <div className="min-w-0">
        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
