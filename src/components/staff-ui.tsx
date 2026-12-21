import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { STATUS_LABEL } from "@/lib/data";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
        {description ? (
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

const TONE: Record<string, string> = {
  invited: "bg-muted text-muted-foreground",
  submitted: "bg-warning-soft text-warning",
  returned: "bg-warning-soft text-warning",
  approved: "bg-success-soft text-success",
  active: "bg-success-soft text-success",
  pending: "bg-warning-soft text-warning",
  rejected: "bg-destructive-soft text-destructive",
  deleted: "bg-destructive-soft text-destructive",
  left: "bg-muted text-muted-foreground",
};
const MEMBER_LABEL: Record<string, string> = {
  pending: "Pending",
  active: "Covered",
  deleted: "Removed",
  rejected: "Rejected",
};

export function StatusBadge({
  status,
  kind = "employee",
}: {
  status: string;
  kind?: "employee" | "member";
}) {
  const label = kind === "employee" ? STATUS_LABEL[status] : MEMBER_LABEL[status];
  return (
    <span
      className={cn(
        "inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium",
        TONE[status] ?? "bg-muted text-muted-foreground",
      )}
    >
      {label ?? status}
    </span>
  );
}

export function Panel({
  title,
  description,
  children,
  actions,
  className,
}: {
  title?: string;
  description?: string;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-lg border border-border bg-card", className)}>
      {title ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-semibold text-foreground">{title}</h2>
            {description ? (
              <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
            ) : null}
          </div>
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function RouteError({ error, reset }: { error?: unknown; reset?: () => void }) {
  if (error) {
    console.error("Portal route error:", error);
  }
  return (
    <div className="rounded-lg border border-border bg-card p-8 text-center">
      <h1 className="text-lg font-semibold text-foreground">This page didn't load</h1>
      <p className="mt-2 text-sm text-muted-foreground">Please refresh the page and try again.</p>
      {reset ? (
        <button
          type="button"
          onClick={() => reset()}
          className="mt-4 inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          Try again
        </button>
      ) : null}
    </div>
  );
}

export function RouteNotFound() {
  return (
    <div className="rounded-lg border border-border bg-card p-8 text-center">
      <h1 className="text-lg font-semibold text-foreground">Not found</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        This record does not exist or was removed.
      </p>
    </div>
  );
}
