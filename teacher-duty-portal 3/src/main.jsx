import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

if ("serviceWorker" in navigator) {
  if (import.meta.env.PROD) {
    window.addEventListener("load", () => {
      // The build id in the URL makes the browser treat every deploy as a new service worker.
      navigator.serviceWorker
        .register(`/service-worker.js?v=${__BUILD_ID__}`)
        .catch((err) => console.warn("Service worker registration failed:", err));
    });

    // When a new version takes over, reload once so the page and its files match.
    let hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController) { hadController = true; return; } // first install: nothing stale to replace
      if (reloading) return;
      reloading = true;
      window.location.reload();
    });
  } else {
    // In development, remove any worker left over from a production build so it can't serve stale files.
    navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
  }
}
