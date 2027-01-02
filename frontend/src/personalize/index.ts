import "./personalize.css";
import { startRuntime } from "./runtime";

/** Idempotent: applies the saved theme to <html> and keeps it in sync. */
export function initPersonalize(): void {
  startRuntime();
}
