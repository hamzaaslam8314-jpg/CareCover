export function BrandMark({ className = "size-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="14" className="fill-primary" />
      <path
        d="M32 12 14 19v13c0 11 7.5 17.5 18 21 10.5-3.5 18-10 18-21V19z"
        className="fill-primary-foreground"
      />
      <path d="M29 24h6v6h6v6h-6v6h-6v-6h-6v-6h6z" className="fill-primary" />
    </svg>
  );
}
