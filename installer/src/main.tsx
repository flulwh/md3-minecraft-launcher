import { render } from "solid-js/web";
import { App } from "./App";
import "./setup.css";

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");
render(() => <App />, root);
