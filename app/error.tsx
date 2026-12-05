"use client";
export default function PageError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return <main className="entry-sheet px-6 py-20"><div className="mx-auto w-full max-w-lg">
    <p className="folio-kicker">Page unavailable</p><h1 className="entry-title">This page couldn’t load.</h1>
    <p className="mt-4 leading-relaxed text-muted-foreground">Try loading the page again. If you just sent a request, check its status before submitting another.</p>
    <button type="button" className="btn-primary mt-6" onClick={retry}>Try again</button>
  </div></main>;
}
