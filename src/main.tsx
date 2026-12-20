import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/plus-jakarta-sans";
import "@fontsource-variable/rubik";
import { initLang } from "./lib/i18n";

async function start() {
  // In a plain browser during development, use a fake backend so the
  // screens can be previewed. Inside the Sorty window this never runs.
  if (import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)) {
    const { installMockBackend } = await import("./dev/mockBackend");
    await installMockBackend();
  }
  // The language decides the text and the direction, so it comes first.
  await initLang();
  const { default: App } = await import("./App");
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

start();
