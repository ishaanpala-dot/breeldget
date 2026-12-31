"use client";

import { AudioLines, Captions, Clapperboard, Film, Sparkles } from "lucide-react";
import { Tabs } from "radix-ui";
import { CaptionsSection } from "./CaptionsSection";
import { MediaSection } from "./MediaSection";
import type { useAssets } from "./useAssets";
import type { Speech } from "./useSpeech";

const SECTIONS = [
  { id: "media", label: "Media", icon: Film },
  { id: "references", label: "References", icon: Clapperboard },
  { id: "captions", label: "Captions", icon: Captions },
  { id: "audio", label: "Audio", icon: AudioLines },
  { id: "effects", label: "Effects", icon: Sparkles },
] as const;

function ComingSoon({ title, children }: { title: string; children: string }) {
  return (
    <>
      <h2 className="font-semibold">{title}</h2>
      <p className="text-ink-soft mt-4">{children}</p>
    </>
  );
}

type Media = ReturnType<typeof useAssets>;

export function LibraryPanel({
  open,
  onOpen,
  media,
  selectedId,
  onSelect,
  onAdd,
  speech,
  frameRate,
  onAddCaption,
}: {
  open: boolean;
  onOpen: () => void;
  media: Media;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onAdd: (id: string) => void;
  speech: Speech;
  frameRate: number;
  onAddCaption: () => void;
}) {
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
        <Tabs.Content value="media" className="p-4">
          <MediaSection
            title="Media"
            role="source"
            kinds={["video", "image", "audio"]}
            accept="video/*,image/*,audio/*"
            empty="No footage yet. Import the video, images and music you want to edit."
            media={media}
            selectedId={selectedId}
            onSelect={onSelect}
            onAdd={onAdd}
          />
        </Tabs.Content>
        <Tabs.Content value="references" className="p-4">
          <MediaSection
            title="References"
            role="reference"
            kinds={["reference-video"]}
            accept="video/*"
            empty="No reference videos yet. Import videos whose editing style you like. They guide the edit and are never placed on your timeline."
            media={media}
            selectedId={selectedId}
            onSelect={onSelect}
            onAdd={onAdd}
          />
        </Tabs.Content>
        <Tabs.Content value="captions" className="p-4">
          <CaptionsSection
            assets={media.assets}
            speech={speech}
            frameRate={frameRate}
            onAdd={onAddCaption}
          />
        </Tabs.Content>
        <Tabs.Content value="audio" className="p-4">
          <MediaSection
            title="Audio"
            role="source"
            kinds={["audio"]}
            accept="audio/*"
            empty="No audio yet. Import music or a voice-over. It will also be listed under Media."
            media={media}
            selectedId={selectedId}
            onSelect={onSelect}
            onAdd={onAdd}
          />
        </Tabs.Content>
        <Tabs.Content value="effects" className="p-4">
          <ComingSoon title="Effects">Transitions and punch-ins are coming soon.</ComingSoon>
        </Tabs.Content>
      </div>
    </Tabs.Root>
  );
}
