"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ProjectSettingsFields } from "@/components/projects/ProjectSettingsFields";
import type { DraftView } from "@/features/ai/schema";
import { DEFAULT_CAPTION_STYLE } from "@/features/captions/styles";
import type { AssetView } from "@/features/media/schema";
import type { Project } from "@/features/projects/schema";
import {
  countUses,
  deleteClip,
  findItem,
  getVideoTrack,
  insertClip,
  splitClipAt,
} from "@/features/timeline/operations";
import { addAudio, addCaption, deleteItem, splitAudioAt } from "@/features/timeline/placed";
import type { TranscriptView } from "@/features/speech/schema";
import type { RenderJobView } from "@/features/rendering/schema";
import type { EditSummary, EditVersion } from "@/features/timeline/schema";
import { frameToMs, msToFrame } from "@/lib/time";
import {
  createEditorStore,
  EditorStoreContext,
  useEditor,
  useEditorStore,
} from "@/stores/editorStore";
import { deleteEdit } from "@/lib/api/editsClient";
import { AiSummary } from "./ai/AiSummary";
import { EditMenu } from "./ai/EditMenu";
import { type DraftForm, GenerateDialog } from "./ai/GenerateDialog";
import { useDraft } from "./ai/useDraft";
import { AssetInspector } from "./AssetInspector";
import { AssetPreview } from "./AssetPreview";
import { AudioInspector } from "./inspector/AudioInspector";
import { CaptionInspector } from "./inspector/CaptionInspector";
import { ClipInspector } from "./inspector/ClipInspector";
import { ExportDialog } from "./export/ExportDialog";
import { useExports } from "./export/useExports";
import { InspectorPanel } from "./InspectorPanel";
import { LibraryPanel } from "./LibraryPanel";
import { PreviewPanel } from "./PreviewPanel";
import { TimelinePanel } from "./timeline/TimelinePanel";
import { TopBar } from "./TopBar";
import { useAssets } from "./useAssets";
import { type PanelSide, useEditorPanels } from "./useEditorPanels";
import { useProjectAutosave } from "./useProjectAutosave";
import type { SaveState } from "./useSaveQueue";
import { useShortcuts } from "./useShortcuts";
import { useSpeech } from "./useSpeech";
import { useTimelineAutosave } from "./useTimelineAutosave";

type Props = {
  initialProject: Project;
  initialAssets: AssetView[];
  initialEdit: EditVersion;
  edits: EditSummary[];
  initialDraft: DraftView | null;
  initialTranscripts: TranscriptView[];
  initialExports: RenderJobView[];
  maxUploadBytes: number;
};

export function EditorShell(props: Props) {
  const [store] = useState(() => createEditorStore(props.initialEdit.timeline));
  return (
    <EditorStoreContext value={store}>
      <Editor {...props} />
    </EditorStoreContext>
  );
}

/** One indicator for both kinds of save: a problem matters most, then work in progress. */
const combine = (a: SaveState, b: SaveState): SaveState =>
  [a, b].find((state) => state.status === "error") ??
  [a, b].find((state) => state.status === "saving") ??
  a;

function Editor({
  initialProject,
  initialAssets,
  initialEdit,
  edits,
  initialDraft,
  initialTranscripts,
  initialExports,
  maxUploadBytes,
}: Props) {
  const router = useRouter();
  const store = useEditorStore();
  const projectSave = useProjectAutosave(initialProject);
  const timelineSave = useTimelineAutosave(initialEdit, store);
  const { project } = projectSave;
  const { frameRate } = project.settings;
  const media = useAssets(project.id, initialAssets, maxUploadBytes);
  const speech = useSpeech(project.id, initialTranscripts, store);
  const exports = useExports(project.id, initialExports);
  const [exportOpen, setExportOpen] = useState(false);
  const draft = useDraft(project.id, initialEdit.id, initialDraft);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [draftForm, setDraftForm] = useState<DraftForm>({
    brief: initialEdit.brief,
    targetMs: initialEdit.ai?.targetMs ?? 30_000,
    captions: true,
    musicId: null,
    leftOut: [],
  });
  const saveState = combine(projectSave.saveState, timelineSave.saveState);
  const { isWide, panels, setPanel } = useEditorPanels();
  const [showGuides, setShowGuides] = useState(true);

  const timeline = useEditor((state) => state.timeline);
  const selection = useEditor((state) => state.selection);
  const selectedAsset =
    selection?.type === "asset" ? media.assets.find((asset) => asset.id === selection.id) : null;
  const selected = selection?.type === "clip" ? findItem(timeline, selection.id) : null;
  const [newCaptionId, setNewCaptionId] = useState<string | null>(null);

  /** Opening another edit reloads the editor, so nothing may be under way. */
  const blockedBy = media.uploads.some((upload) => upload.status !== "failed")
    ? "Wait for the import to finish before opening another edit."
    : saveState.status !== "saved"
      ? "Your latest changes need to be saved first."
      : null;
  const openEdit = (editId: string) => router.push(`/projects/${project.id}?edit=${editId}`);

  const togglePanel = (side: PanelSide) => setPanel(side, !panels[side]);
  const toggleGuides = () => setShowGuides((shown) => !shown);
  const overlayOpen = !isWide && (panels.left || panels.right);
  const closeOverlay = () => setPanel("left", false);

  function selectAsset(id: string) {
    store.getState().select({ type: "asset", id });
    // On a narrow window the panel would cover the preview that was just asked for.
    if (!isWide) closeOverlay();
  }

  function insertAsset(assetId: string, index: number) {
    const asset = media.assets.find((item) => item.id === assetId);
    if (!asset || asset.status !== "ready") return;
    const id = crypto.randomUUID();
    const { edit, seek, select } = store.getState();
    edit((current) => insertClip(current, asset, index, id));
    const added = findItem(store.getState().timeline, id);
    if (added?.type !== "video") return; // The track is locked.
    select({ type: "clip", id });
    seek(added.item.timelineStartMs);
  }

  function insertAudio(assetId: string, timeMs?: number) {
    const asset = media.assets.find((item) => item.id === assetId);
    if (!asset || asset.status !== "ready") return;
    const id = crypto.randomUUID();
    const { edit, select } = store.getState();
    edit((current) => addAudio(current, asset, id, timeMs), { track: "audio" });
    if (findItem(store.getState().timeline, id)) select({ type: "clip", id });
  }

  function addToEnd(assetId: string) {
    const isAudio = media.assets.some((item) => item.id === assetId && item.kind === "audio");
    if (isAudio) insertAudio(assetId);
    else insertAsset(assetId, getVideoTrack(timeline).clips.length);
  }

  function addCaptionAtPlayhead() {
    const id = crypto.randomUUID();
    const { edit, select, seek, playheadMs } = store.getState();
    edit((current) => addCaption(current, playheadMs, id, DEFAULT_CAPTION_STYLE), {
      track: "captions",
    });
    const added = findItem(store.getState().timeline, id);
    if (added?.type !== "captions") return;
    const { startMs, endMs } = added.item;
    setNewCaptionId(id);
    select({ type: "clip", id });
    if (playheadMs < startMs || playheadMs >= endMs) seek(startMs);
    setPanel("right", true);
  }

  /** What is selected on the timeline right now, for shortcuts and buttons. */
  function getSelected() {
    const { selection: current, timeline: latest } = store.getState();
    return current?.type === "clip" ? findItem(latest, current.id) : null;
  }

  function split() {
    const { edit, playheadMs } = store.getState();
    const target = getSelected();
    const newId = crypto.randomUUID();
    if (target?.type === "captions") return;
    if (target?.type === "audio") {
      const { id } = target.item;
      edit((current) => splitAudioAt(current, id, playheadMs, newId), { track: "audio" });
    } else {
      edit((current) => splitClipAt(current, playheadMs, newId));
    }
  }

  function deleteSelected() {
    const target = getSelected();
    if (!target) return;
    const remove = target.type === "video" ? deleteClip : deleteItem;
    store.getState().edit((current) => remove(current, target.item.id), { track: target.type });
  }

  function step(frames: number) {
    const { seek, setPlaying, playheadMs } = store.getState();
    setPlaying(false);
    seek(frameToMs(msToFrame(playheadMs, frameRate) + frames, frameRate));
  }

  // A file dropped outside a drop area would otherwise replace the editor with that file.
  useEffect(() => {
    const ignore = (event: DragEvent) => event.preventDefault();
    window.addEventListener("dragover", ignore);
    window.addEventListener("drop", ignore);
    return () => {
      window.removeEventListener("dragover", ignore);
      window.removeEventListener("drop", ignore);
    };
  }, []);

  // Keep the Help page in step with these.
  useShortcuts({
    "[": () => togglePanel("left"),
    "]": () => togglePanel("right"),
    g: toggleGuides,
    n: () => store.getState().toggleSnapping(),
    s: split,
    c: addCaptionAtPlayhead,
    delete: deleteSelected,
    backspace: deleteSelected,
    " ": () => store.getState().setPlaying(!store.getState().playing),
    arrowleft: () => step(-1),
    arrowright: () => step(1),
    home: () => store.getState().seek(0),
    end: () => store.getState().seek(store.getState().timeline.durationMs),
    "mod+z": () => store.getState().undo(),
    "mod+shift+z": () => store.getState().redo(),
    "mod+y": () => store.getState().redo(),
    ...(overlayOpen ? { escape: closeOverlay } : {}),
  });

  function renderInspector() {
    if (selectedAsset) {
      return (
        <AssetInspector
          key={selectedAsset.id}
          asset={selectedAsset}
          uses={countUses(timeline, selectedAsset.id)}
          speech={speech}
          onRetry={() => media.retry(selectedAsset.id)}
          onDelete={async () => {
            await media.remove(selectedAsset.id);
            store.getState().forgetAsset(selectedAsset.id);
            store.getState().select(null);
          }}
        />
      );
    }
    if (selected?.type === "captions") {
      return (
        <CaptionInspector
          key={selected.item.id}
          caption={selected.item}
          frameRate={frameRate}
          needsChecking={speech.needsChecking(selected.item)}
          isNew={selected.item.id === newCaptionId}
          onTextFocus={() => setNewCaptionId(null)}
        />
      );
    }
    const source = media.assets.find((asset) => asset.id === selected?.item.assetId);
    if (selected && source) {
      const ItemInspector = selected.type === "audio" ? AudioInspector : ClipInspector;
      return (
        <ItemInspector
          key={selected.item.id}
          clip={selected.item}
          asset={source}
          frameRate={frameRate}
          reason={initialEdit.ai?.reasons.find(({ clipId }) => clipId === selected.item.id)?.reason}
        />
      );
    }
    return (
      <>
        {initialEdit.ai && <AiSummary brief={initialEdit.brief} ai={initialEdit.ai} />}
        <h2 className="font-semibold">Project settings</h2>
        <p className="text-ink-soft mt-1 mb-4">
          Nothing is selected, so these apply to the project.
        </p>
        <ProjectSettingsFields
          settings={project.settings}
          onChange={(settings) => projectSave.save({ settings })}
        />
      </>
    );
  }

  return (
    <div className="flex h-dvh min-h-[36rem] flex-col">
      <TopBar
        project={project}
        saveState={saveState}
        panels={panels}
        onRename={(name) => projectSave.save({ name })}
        onRetrySave={() => {
          if (projectSave.saveState.status === "error") void projectSave.retry();
          if (timelineSave.saveState.status === "error") void timelineSave.retry();
        }}
        onTogglePanel={togglePanel}
        editMenu={
          <EditMenu
            edits={edits}
            currentId={initialEdit.id}
            blockedBy={blockedBy}
            onOpen={openEdit}
            onDelete={async () => {
              await deleteEdit(initialEdit);
              router.replace(`/projects/${project.id}`);
            }}
          />
        }
        draft={draft.draft}
        onGenerate={() => {
          store.getState().setPlaying(false);
          setGenerateOpen(true);
        }}
        exports={exports}
        onExport={() => {
          store.getState().setPlaying(false);
          exports.markSeen();
          setExportOpen(true);
        }}
      />
      {generateOpen && (
        <GenerateDialog
          assets={media.assets}
          draft={draft}
          form={draftForm}
          onChange={setDraftForm}
          blockedBy={blockedBy}
          onOpenEdit={openEdit}
          onClose={() => setGenerateOpen(false)}
        />
      )}
      {exportOpen && (
        <ExportDialog
          project={project}
          exports={exports}
          saveState={saveState}
          getSaved={timelineSave.getSaved}
          onClose={() => {
            exports.markSeen();
            setExportOpen(false);
          }}
        />
      )}
      <main className="relative flex min-h-0 flex-1">
        <LibraryPanel
          open={panels.left}
          onOpen={() => setPanel("left", true)}
          media={media}
          selectedId={selectedAsset?.id ?? null}
          onSelect={selectAsset}
          onAdd={addToEnd}
          speech={speech}
          frameRate={frameRate}
          onAddCaption={addCaptionAtPlayhead}
        />
        {selectedAsset ? (
          <AssetPreview
            key={selectedAsset.id}
            asset={selectedAsset}
            onClose={() => store.getState().select(null)}
          />
        ) : (
          <PreviewPanel
            settings={project.settings}
            assets={media.assets}
            showGuides={showGuides}
            onToggleGuides={toggleGuides}
          />
        )}
        {overlayOpen && (
          <div aria-hidden className="absolute inset-0 z-10 bg-black/40" onClick={closeOverlay} />
        )}
        <InspectorPanel open={panels.right}>{renderInspector()}</InspectorPanel>
      </main>
      <TimelinePanel
        assets={media.assets}
        frameRate={frameRate}
        onSplit={split}
        onDelete={deleteSelected}
        onInsertAsset={insertAsset}
        onInsertAudio={insertAudio}
      />
    </div>
  );
}
