import type { ReactNode } from "react";
import { AppNav } from "@/components/shared/AppNav";

export default function MainLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AppNav />
      <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
    </>
  );
}
