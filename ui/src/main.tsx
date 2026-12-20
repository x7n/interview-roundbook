import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { Workspace } from "../../shared/types.ts";
import { useApi, useRoute } from "./api.ts";
import { Bank } from "./Bank.tsx";
import { Companies, CompanyPage } from "./Companies.tsx";
import { Goal } from "./Goal.tsx";
import { Applications } from "./Applications.tsx";
import { Board } from "./Board.tsx";
import { Openings } from "./Openings.tsx";
import { Position } from "./Position.tsx";
import { Resumes } from "./Resumes.tsx";
import { Failed, NoticeProvider } from "./ui.tsx";
import { WorkspacePage } from "./WorkspacePage.tsx";
import roundbookIcon from "../../shared/assets/roundbook-icon.svg?no-inline";
import "./styles.css";

declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string;
  }
}
// The drawing editor reads this once, while it is being loaded. Set any later, it asks a public host for its fonts.
window.EXCALIDRAW_ASSET_PATH = "/";

/** Draws in a 20-unit box with the stroke the menu styles set. */
const PLACES: { path: string; name: string; icon: string; pages: string[] }[] = [
  { path: "goal", name: "Goal", icon: "M5 17.5V3M5 3.8h10.5l-2.6 3.6 2.6 3.6H5", pages: ["goal", "today"] },
  { path: "openings", name: "Openings", icon: "M8.5 14a5.5 5.5 0 1 1 0-11 5.5 5.5 0 0 1 0 11zM12.5 12.5 17 17", pages: ["openings"] },
  { path: "applications", name: "Applications", icon: "M3 7h14v9H3zM7.5 7V4.5h5V7M3 11h14", pages: ["applications", "board", "position"] },
  { path: "companies", name: "Companies", icon: "M5 17V4h7v13M12 8h3v9M2.5 17h15M8 7h1M8 10h1M8 13h1", pages: ["companies"] },
  { path: "questions", name: "Question bank", icon: "M10 17.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM7.8 7.8a2.3 2.3 0 1 1 3.3 2c-.8.4-1.1.9-1.1 1.7M10 14h.01", pages: ["questions"] },
  { path: "resume", name: "Résumé", icon: "M5 2.5h7l3 3v12H5zM12 2.5v3h3M7.5 9h5M7.5 12h5M7.5 15h3", pages: ["resume"] },
  { path: "workspace", name: "Workspace", icon: "M3 7.5 10 4l7 3.5v8L10 19l-7-3.5zM3 7.5 10 11l7-3.5M10 11v8", pages: ["workspace"] },
];

function App() {
  const [route, go] = useRoute();
  const workspace = useApi<Workspace>("/api/workspace");
  const page = route[0] ?? "goal";
  const profile = workspace.data && workspace.data.profile !== "default" ? workspace.data.profile : null;
  return (
    <div className="shell">
      <nav className="side-menu" aria-label="Roundbook">
        <a className="brand" href="#/goal" aria-label="Roundbook"><img className="mark" src={roundbookIcon} alt="" /><span>Roundbook</span></a>
        {PLACES.map(({ path, name, icon, pages }) => (
          <a key={path} className={`place${path === "workspace" ? " last" : ""}`} href={`#/${path}`} aria-current={pages.includes(page) ? "page" : undefined} title={path === "workspace" && profile ? `${name} · ${profile}` : undefined}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d={icon} /></svg>
            <span>{name}{path === "workspace" && profile && <small> · {profile}</small>}</span>
          </a>
        ))}
      </nav>
      <div className="content">
        <main>
          {workspace.error && <Failed message={workspace.error} />}
          {(page === "today" || page === "goal") && <Goal key={page} />}
          {page === "applications" && !route[1] && <Applications go={go} />}
          {(page === "board" || (page === "applications" && route[1])) && <Board focus={route[1]} go={go} />}
          {page === "position" && route[1] && <Position key={route[1]} id={route[1]} rest={route.slice(2)} go={go} />}
          {page === "openings" && <Openings go={go} />}
          {page === "companies" && (route[1] ? <CompanyPage key={route[1]} id={route[1]} researchOnOpen={route[2] === "research"} practiceId={route[2] === "practice" ? route[3] : undefined} go={go} /> : <Companies go={go} />)}
          {page === "resume" && <Resumes versionId={route[1]} go={go} />}
          {page === "questions" && <Bank questionId={route[1]} go={go} />}
          {page === "workspace" && <WorkspacePage info={workspace.data} reload={workspace.reload} />}
        </main>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <NoticeProvider>
      <App />
    </NoticeProvider>
  </StrictMode>,
);
