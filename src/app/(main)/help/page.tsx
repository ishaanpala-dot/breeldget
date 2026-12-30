import type { Metadata } from "next";

export const metadata: Metadata = { title: "Help" };

export default function HelpPage() {
  return (
    <>
      <h1 className="text-lg font-semibold">Help</h1>
      <p className="text-ink-soft mt-2 max-w-prose">
        Breeldget is in early development. Your work stays on this computer.
      </p>
    </>
  );
}
