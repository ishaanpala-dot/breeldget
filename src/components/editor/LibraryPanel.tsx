"use client";

import { AudioLines, Captions, Clapperboard, Film, Sparkles } from "lucide-react";
import { Tabs } from "radix-ui";

const SECTIONS = [
  {
    id: "media",
    label: "Media",
    icon: Film,
    empty: "No footage yet",
    detail: "Your own video, images and music for this edit will be listed here.",
    pending: "Importing is coming soon.",
  },
  {
    id: "references",
    label: "References",
    icon: Clapperboard,
    empty: "No reference videos yet",
    detail:
      "Videos whose editing style you like. They guide the edit and are never placed on your timeline.",
    pending: "Importing is coming soon.",
  },
  {
    id: "captions",
    label: "Captions",
    icon: Captions,
    empty: "No captions yet",
    detail: "Captions will come from the speech in your footage.",
    pending: "Captions are coming soon.",
  },
  {
    id: "audio",
    label: "Audio",
    icon: AudioLines,
    empty: "No audio yet",
    detail: "Music and voice-over for this edit will be listed here.",
    pending: "Audio is coming soon.",
  },
  {
    id: "effects",
    label: "Effects",
    icon: Sparkles,
    empty: "No effects yet",
    detail: "Transitions and punch-ins will be listed here.",
    pending: "Effects are coming soon.",
  },
] as const;

export function LibraryPanel({ open, onOpen }: { open: boolean; onOpen: () => void }) {
  return (
    <Tabs.Root
      defaultValue="media"
      orientation="vertical"
      className="relative z-20 flex min-h-0 shrink-0"
    >
      <Tabs.List
        aria-label="Library"
        className="border-line bg-panel flex w-18 flex-col gap-1 overflow-y-auto border-r p-1"
      >
        {SECTIONS.map(({ id, label, icon: Icon }) => (
          <Tabs.Trigger
            key={id}
            value={id}
            onClick={onOpen}
            className="text-ink-soft hover:text-ink data-[state=active]:bg-hover data-[state=active]:text-ink flex flex-col items-center gap-1 rounded py-2 text-[11px]"
          >
            <Icon size={18} aria-hidden />
            {label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      <div
        className={`border-line bg-panel w-64 overflow-y-auto border-r max-lg:absolute max-lg:inset-y-0 max-lg:left-full max-lg:shadow-2xl ${open ? "" : "hidden"}`}
      >
        {SECTIONS.map(({ id, label, empty, detail, pending }) => (
          <Tabs.Content key={id} value={id} className="p-4">
            <h2 className="font-semibold">{label}</h2>
            <p className="mt-4">{empty}</p>
            <p className="text-ink-soft mt-1">{detail}</p>
            <p className="text-ink-faint mt-3">{pending}</p>
          </Tabs.Content>
        ))}
      </div>
    </Tabs.Root>
  );
}
