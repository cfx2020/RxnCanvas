import { Profiler, StrictMode, type ProfilerOnRenderCallback } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./app/App"
import "./styles.css"

const recordReactCommit: ProfilerOnRenderCallback = (id, phase, actualDuration, baseDuration, startTime, commitTime) => {
  performance.measure("rxncanvas:react", {
    start: startTime,
    end: commitTime,
    detail: { id, phase, actualDuration, baseDuration, startTime, commitTime },
  })
}

const workspace = <App />
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {import.meta.env.VITE_PROFILE_REACT === "1"
      ? <Profiler id="workspace" onRender={recordReactCommit}>{workspace}</Profiler>
      : workspace}
  </StrictMode>,
)
