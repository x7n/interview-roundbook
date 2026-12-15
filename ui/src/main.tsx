import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { Workspace } from "../../shared/types.ts";
import { useApi, useRoute } from "./api.ts";
import { Bank } from "./Bank.tsx";
import { Board } from "./Board.tsx";
import { Openings } from "./Openings.tsx";
import { Position } from "./Position.tsx";
import { Resumes } from "./Resumes.tsx";
import { Failed, NoticeProvider } from "./ui.tsx";
import { WorkspacePage } from "./WorkspacePage.tsx";
import "./styles.css";

declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string;
  }
}
// The drawing editor reads this once, while it is being loaded. Set any later, it asks a public host for its fonts.
window.EXCALIDRAW_ASSET_PATH = "/";

const STEPS: [path: string, step: string, name: string][] = [
  ["resume", "1", "General résumé"],
  ["openings", "2", "Find openings"],
  ["board", "3–7", "Position board"],
];

function App() {
  const [route, go] = useRoute();
  const workspace = useApi<Workspace>("/api/workspace");
  const page = route[0] ?? "board";
  const section = page === "position" ? "board" : page;
  const link = (path: string, body: React.ReactNode) => (
    <a key={path} href={`#/${path}`} aria-current={section === path ? "page" : undefined}>{body}</a>
  );
  return (
    <>
      <header className="top">
        <a className="brand" href="#/board"><i className="mark" aria-hidden="true" />Roundbook</a>
        <nav aria-label="Job search steps" className="steps-nav">
          {STEPS.map(([path, step, name]) => link(path, <><span className="step-number">{step} · </span>{name}</>))}
        </nav>
        <nav aria-label="Library" className="library-nav">
          {link("questions", "Question bank")}
          {link("workspace", workspace.data && workspace.data.profile !== "default" ? `Workspace · ${workspace.data.profile}` : "Workspace")}
        </nav>
      </header>
      <main>
        {workspace.error && <Failed message={workspace.error} />}
        {page === "board" && <Board focus={route[1]} go={go} />}
        {page === "position" && route[1] && <Position key={route[1]} id={route[1]} rest={route.slice(2)} go={go} />}
        {page === "openings" && <Openings go={go} />}
        {page === "resume" && <Resumes versionId={route[1]} go={go} />}
        {page === "questions" && <Bank questionId={route[1]} go={go} />}
        {page === "workspace" && <WorkspacePage info={workspace.data} reload={workspace.reload} />}
      </main>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <NoticeProvider>
      <App />
    </NoticeProvider>
  </StrictMode>,
);
