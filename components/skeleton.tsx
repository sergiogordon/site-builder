export function PageSkeleton({ label = "Loading workspace" }: { label?: string }) {
  return <div role="status" aria-busy="true" className="mx-auto w-full max-w-6xl space-y-5 px-4 py-8 sm:px-6">
    <span className="sr-only">{label}</span><div aria-hidden className="space-y-5">
      <div className="h-3 w-24 rounded bg-muted" /><div className="h-8 w-2/5 max-w-80 rounded bg-muted" />
      <div className="grid gap-4 sm:grid-cols-2">{[0,1].map(i => <div className="space-y-4 rounded-lg border bg-card p-5" key={i}><div className="h-3 w-1/3 rounded bg-muted" /><div className="h-3 w-4/5 animate-pulse rounded bg-muted" /><div className="h-3 w-3/5 rounded bg-muted" /></div>)}</div>
    </div></div>;
}
