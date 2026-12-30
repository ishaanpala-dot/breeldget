import type { ReactNode } from "react";

/** Full-page message for errors and missing pages. */
export function StatusScreen({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action: ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 px-6">
      <h1 className="text-lg font-semibold">{title}</h1>
      <div className="text-ink-soft">{children}</div>
      <div className="mt-2 flex gap-2">{action}</div>
    </main>
  );
}
