"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Projects" },
  { href: "/settings", label: "Settings" },
  { href: "/help", label: "Help" },
];

export function AppNav() {
  const pathname = usePathname();
  return (
    <header className="border-line bg-panel border-b">
      <div className="mx-auto flex h-12 max-w-5xl items-center gap-6 px-4">
        <span className="font-semibold">Breeldget</span>
        <nav aria-label="Main" className="flex gap-1">
          {LINKS.map(({ href, label }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`rounded px-2.5 py-1 ${active ? "bg-hover text-ink" : "text-ink-soft hover:text-ink"}`}
              >
                {label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
