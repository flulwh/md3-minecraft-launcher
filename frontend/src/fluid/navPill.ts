import { bindFlowPills } from "./flowPill";

/** Sidebar destinations share the same flowing pill as the rest of the app. */
export function bindNavPill(): () => void {
  return bindFlowPills();
}
