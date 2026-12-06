import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { BRAND } from "@shared/brand";

document.title = BRAND.name;
createRoot(document.getElementById("root")!).render(<App />);
