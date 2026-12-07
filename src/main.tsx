import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Classes, BlueprintProvider } from "@blueprintjs/core";
import "@blueprintjs/core/lib/css/blueprint.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "./styles.css";
import App from "./App";

document.body.classList.add(Classes.DARK);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BlueprintProvider>
      <App />
    </BlueprintProvider>
  </StrictMode>,
);
