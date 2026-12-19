import { render } from "solid-js/web";
import "material-symbols/rounded.css";
import { App } from "./App";

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("missing #root");

render(() => <App />, rootEl);
