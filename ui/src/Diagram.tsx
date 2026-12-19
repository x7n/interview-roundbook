import { CaptureUpdateAction, Excalidraw, getSceneVersion, loadFromBlob, MainMenu, newElementWith, serializeAsJSON } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api, useApi, useAutosave } from "./api.ts";
import { Button, Dialog, Failed, Saved, useNotify } from "./ui.tsx";

/** When Excalidraw's own Clear canvas is offered. */
const offersClear = (state: { viewModeEnabled: boolean; openDialog: { name: string } | null }) =>
  !state.viewModeEnabled && state.openDialog?.name !== "elementLinkSelector";

export default function Diagram({ path, title, file, onSaved, hideTitle = false }: {
  path: string; title: string; /** The name a saved copy takes. */ file: string; /** drawn is false once the canvas is emptied. */ onSaved: (drawn: boolean) => void; hideTitle?: boolean;
}) {
  const scene = useApi<ExcalidrawInitialDataState | null>(path);
  const [wide, setWide] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearOffered, setClearOffered] = useState(true);
  const canvas = useRef<HTMLDivElement>(null);
  const editor = useRef<ExcalidrawImperativeAPI | null>(null);
  const version = useRef<number | null>(null);
  const background = useRef<string | undefined>(undefined);
  const notify = useNotify();
  const { state, change } = useAutosave((drawing: string) => {
    const next = JSON.parse(drawing) as { elements: unknown[] };
    return api("PUT", path, next).then(() => onSaved(next.elements.length > 0));
  }, 800);

  const exportFile = () => {
    const current = editor.current;
    if (!current) return;
    const text = serializeAsJSON(current.getSceneElements(), current.getAppState(), current.getFiles(), "local");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    link.download = `${file}.excalidraw`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const importFile = async (file: File) => {
    try {
      const opened = await loadFromBlob(file, null, null);
      editor.current?.addFiles(Object.values(opened.files ?? {}));
      editor.current?.updateScene({ elements: opened.elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
      editor.current?.scrollToContent(undefined, { fitToContent: true });
    } catch {
      notify("That file is not an Excalidraw drawing.", "error");
    }
  };

  /** Back to the editor, so its undo key reaches it. */
  const closeClear = () => {
    // Nothing outside the dialog can take focus until it is gone.
    flushSync(() => setClearing(false));
    canvas.current?.querySelector<HTMLElement>(".excalidraw-container")?.focus();
  };
  const clear = () => {
    const current = editor.current;
    current?.updateScene({
      elements: current.getSceneElementsIncludingDeleted().map((element) => newElementWith(element, { isDeleted: true })),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    closeClear();
  };

  if (scene.error) return <Failed message={scene.error} />;
  return (
    <section className={`diagram${wide ? " diagram-wide" : ""}`} aria-label={title}>
      <header className="row between">
        {!hideTitle && <h3>{title}</h3>}
        <div className="row" style={hideTitle ? { marginLeft: "auto", justifyContent: "flex-end" } : undefined}>
          <Saved state={state} />
          <label className="btn btn-quiet btn-small file-button">
            Open file
            <input type="file" accept=".excalidraw,application/json" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void importFile(file); }} />
          </label>
          <Button tone="quiet" small onClick={exportFile}>Save a copy</Button>
          <Button tone="quiet" small aria-pressed={wide} onClick={() => setWide(!wide)}>{wide ? "Exit full size" : "Full size"}</Button>
        </div>
      </header>
      {/* The editor re-measures its place only on scroll and resize, so content growing above it would offset the pointer. */}
      {/*
        * Excalidraw keeps one "clear canvas" confirmation for every editor on the page, so confirming it could clear the
        * other drawing. Its menu item and its key are replaced with a confirmation of this editor's own, which like
        * Excalidraw's is not offered in view mode or while linking elements, and leaves the key to a text box.
        */}
      <div
        className="canvas" ref={canvas}
        onPointerEnter={() => editor.current?.refresh()} onPointerDownCapture={() => editor.current?.refresh()}
        onKeyDownCapture={(event) => {
          if (!(event.metaKey || event.ctrlKey) || (event.key !== "Backspace" && event.key !== "Delete")) return;
          const appState = editor.current?.getAppState();
          if (appState && !offersClear(appState)) return;
          // In a text box the key deletes text.
          if ((event.target as HTMLElement).closest("input, textarea, [contenteditable]")) return;
          event.preventDefault();
          event.stopPropagation();
          setClearing(true);
        }}
      >
        {scene.ready && (
          <Excalidraw
            theme="light"
            initialData={{ ...scene.data, scrollToContent: true }}
            excalidrawAPI={(value) => (editor.current = value)}
            aiEnabled={false}
            validateEmbeddable={false}
            onChange={(elements, appState, files) => {
              setClearOffered(offersClear(appState));
              const next = getSceneVersion(elements);
              // The editor also reports pointer moves and selection, which are not edits.
              if (next === version.current && appState.viewBackgroundColor === background.current) return;
              const first = version.current === null;
              version.current = next;
              background.current = appState.viewBackgroundColor;
              if (!first) change(serializeAsJSON(elements, appState, files, "local"));
            }}
          >
            <MainMenu>
              <MainMenu.DefaultItems.SaveAsImage />
              {clearOffered && <MainMenu.Item onSelect={() => setClearing(true)}>Clear canvas</MainMenu.Item>}
              <MainMenu.DefaultItems.ChangeCanvasBackground />
            </MainMenu>
          </Excalidraw>
        )}
      </div>
      {clearing && (
        <Dialog title="Clear canvas" onClose={closeClear}>
          <p>This removes everything on the {title.toLowerCase()}. No other drawing changes.</p>
          <div className="row">
            <Button tone="danger" onClick={clear}>Clear canvas</Button>
            <Button onClick={closeClear}>Keep</Button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
