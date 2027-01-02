import { deferred } from "../lib/deferred";

export const LazyCommandPalette = deferred(() => import("./CommandPalette").then((mod) => mod.CommandPalette));
export const LazyShortcutDialog = deferred(() => import("../components/ShortcutDialog").then((mod) => mod.ShortcutDialog));
export const LazyToastList = deferred(() => import("../fabrickit/toast").then((mod) => mod.ToastList));
export const LazyAccountProfilePanel = deferred(() => import("../components/AccountProfilePanel").then((mod) => mod.AccountProfilePanel));
export const LazyCreateInstanceDialog = deferred(() => import("../components/CreateInstanceDialog").then((mod) => mod.CreateInstanceDialog));
