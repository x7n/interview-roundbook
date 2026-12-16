import { CaptureUpdateAction, Excalidraw, getSceneVersion, loadFromBlob, MainMenu, serializeAsJSON } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";
import { useRef, useState } from "react";
import { api, useApi, useAutosave } from "./api.ts";
import { Button, Failed, Saved, useNotify } from "./ui.tsx";

export default function Diagram({ path, title, file, onSaved }: {
  path: string; title: string; /** The name a saved copy takes. */ file: string; /** drawn is false once the canvas is emptied. */ onSaved: (drawn: boolean) => void;
}) {
  const scene = useApi<ExcalidrawInitialDataState | null>(path);
  const [wide, setWide] = useState(false);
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

  if (scene.error) return <Failed message={scene.error} />;
  return (
    <section className={`diagram${wide ? " diagram-wide" : ""}`} aria-label={title}>
      <header className="row between">
        <h3>{title}</h3>
        <div className="row">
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
      <div className="canvas" onPointerEnter={() => editor.current?.refresh()} onPointerDownCapture={() => editor.current?.refresh()}>
        {scene.ready && (
          <Excalidraw
            theme="light"
            initialData={{ ...scene.data, scrollToContent: true }}
            excalidrawAPI={(value) => (editor.current = value)}
            aiEnabled={false}
            validateEmbeddable={false}
            onChange={(elements, appState, files) => {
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
              <MainMenu.DefaultItems.ClearCanvas />
              <MainMenu.DefaultItems.ChangeCanvasBackground />
            </MainMenu>
          </Excalidraw>
        )}
      </div>
    </section>
  );
}
