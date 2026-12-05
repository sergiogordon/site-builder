export function WorkHeading({ label, title, children, level = 2 }: { label?: string; title: string; children?: React.ReactNode; level?: 1 | 2 }) {
  const H = level === 1 ? "h1" : "h2";
  return <header className="mb-5 max-w-3xl">{label && <p className="work-label mb-2">{label}</p>}<H className={level === 1 ? "work-heading" : "work-h2"}>{title}</H>{children && <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">{children}</p>}</header>;
}
