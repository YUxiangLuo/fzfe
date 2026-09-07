import "./shiyan.css";
import App from "./App.tsx";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installPortalSessionLifecycle } from '../../utils/portalSessionLifecycle';

const disposeSessionLifecycle = installPortalSessionLifecycle('student');
if (import.meta.hot) import.meta.hot.dispose(disposeSessionLifecycle);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
