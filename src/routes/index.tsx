import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, ClipboardCheck, FileSpreadsheet, ShieldCheck } from "lucide-react";
import { BrandMark } from "@/components/brand";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "CareCover — Employee Medical Insurance Portal" },
      {
        name: "description",
        content:
          "Online medical insurance registration for employees and their families, with HR review and insurer-ready reporting.",
      },
      { property: "og:title", content: "CareCover — Employee Medical Insurance Portal" },
      {
        property: "og:description",
        content: "Online medical insurance registration for employees and their families.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

const points = [
  {
    icon: ShieldCheck,
    title: "Your own link",
    text: "HR sends you a personal link to enter your family details and upload certificates—no account needed.",
  },
  {
    icon: ClipboardCheck,
    title: "Checked automatically",
    text: "Relations, ages, CNIC numbers and certificates are checked as you type, so nothing comes back for avoidable mistakes.",
  },
  {
    icon: FileSpreadsheet,
    title: "HR review & reports",
    text: "HR reviews submissions, calculates pro-rated premiums, and exports insurer-ready Excel schedules.",
  },
];

function Index() {
  return (
    <div className="min-h-screen bg-background">
      <header className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-5">
        <div className="flex min-w-0 items-center gap-3">
          <BrandMark className="size-9 shrink-0" />
          <span className="truncate font-semibold text-foreground">Medical Insurance Portal</span>
        </div>
        <Button asChild>
          <Link to="/auth">
            HR sign in <ArrowRight />
          </Link>
        </Button>
      </header>
      <main className="mx-auto max-w-5xl px-5 pb-20 pt-10 sm:pt-16">
        <p className="text-sm font-medium uppercase tracking-widest text-primary">
          Compensation &amp; Benefits
        </p>
        <h1 className="mt-3 max-w-3xl text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
          Medical insurance registration for you and your family
        </h1>
        <p className="mt-5 max-w-2xl text-lg text-muted-foreground">
          Employees register through the personal link shared by HR. HR staff sign in here to review
          submissions, manage coverage changes, and export insurer reports.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild size="lg">
            <Link to="/auth">
              HR sign in <ArrowRight />
            </Link>
          </Button>
        </div>
        <div className="mt-12 grid gap-4 sm:grid-cols-3">
          {points.map((p) => (
            <div key={p.title} className="rounded-lg border border-border bg-card p-5">
              <p.icon className="size-6 text-primary" />
              <h2 className="mt-4 font-semibold text-foreground">{p.title}</h2>
              <p className="mt-2 text-sm text-muted-foreground">{p.text}</p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
