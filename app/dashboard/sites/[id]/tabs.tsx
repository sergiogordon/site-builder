"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";

export function SiteTabs({ id }: { id: string }) {
  const path = usePathname();
  const base = `/dashboard/sites/${id}`;
  const tabs = [
    { href: base, label: "Content" },
    { href: `${base}/leads`, label: "Leads" },
    { href: `${base}/costs`, label: "Cost sheet" },
    { href: `${base}/settings`, label: "Business details" },
    { href: `${base}/domain`, label: "Domains" },
  ];
  return (
    <nav className="mt-6 flex flex-wrap gap-x-1 border-b border-line" aria-label="Site sections">
      {tabs.map((t) => {
        const active = t.href === base ? path === base : path.startsWith(t.href);
        return (
          <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined}
            className={clsx("whitespace-nowrap border-b-2 px-2 py-2 sm:px-3 sm:py-3 text-sm font-medium transition", active ? "border-ink text-ink" : "border-transparent text-muted-foreground hover:text-ink")}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
