import { z } from "zod";
// zod checks whether it may compile validators with eval; it never needs to, and the content policy forbids it.
z.config({ jitless: true });
import { startA11y } from "./lib/a11y";
import { createRoot } from "react-dom/client";
import App from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { guardAgainstPageTranslation } from "./lib/translateGuard";
import { initMotion } from "./lib/motion";
// Read before anything moves on from the address they arrived at.
import "./lib/cameFrom";
initMotion();
// Fonts are served by us, not by Google: no visitor IP goes to a third party (GDPR).
import "@fontsource/rubik/hebrew-400.css";
import "@fontsource/rubik/hebrew-700.css";
import "@fontsource/rubik/400.css";
import "@fontsource/rubik/700.css";
import "@fontsource/heebo/400.css";
import "@fontsource/heebo/500.css";
import "@fontsource/heebo/600.css";
import "@fontsource/heebo/700.css";
import "@fontsource/heebo/800.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/manrope/600.css";
import "@fontsource/manrope/700.css";
import "@fontsource/manrope/800.css";
import "./index.css";
guardAgainstPageTranslation();
createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
startA11y();
