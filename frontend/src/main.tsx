import { render } from "solid-js/web";
import "material-symbols/rounded.css";
// Load the application styles from the entry point so they are present before
// the first render in both Vite and the packaged Electron renderer.
// One coordinated Fabric Kit import (tokens → components → launcher layers).
import "./fabric/index.css";
import "./design-system/tokens/surfaces.css";
import "./global.css";
import { App } from "./App";

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("missing #root");

render(() => <App />, rootEl);
