import { createMemo, createSignal, type Component, type JSX } from "solid-js";
import { deferred } from "../lib/deferred";

export const loadFeatureBody = () => import("./OfficialGroupBody");

const [body, setBody] = createSignal<Component<{ page: string }>>();
const [failed, setFailed] = createSignal(false);

const GroupsHost = deferred(() => {
  setFailed(false);
  return loadFeatureBody().then(
    (mod) => {
      setBody(() => mod.OfficialPageGroups);
      return mod.OfficialPageGroups;
    },
    (error: unknown) => {
      setFailed(true);
      throw error;
    },
  );
});

/** Feature groups with a local placeholder while the catalog chunk loads. */
function LazyGroups(props: { when: boolean; page: string }): JSX.Element {
  const loaded = GroupsHost(props);
  return [
    loaded,
    createMemo(() => (props.when && !body() && !failed() ? placeholder() : null)) as unknown as JSX.Element,
  ];
}

function placeholder(): HTMLElement {
  const host = document.createElement("div");
  host.className = "official-pending";
  host.setAttribute("aria-busy", "true");
  host.setAttribute("aria-label", "正在载入工具");
  host.setAttribute("data-no-reveal", "");
  for (let i = 0; i < 7; i++) host.append(document.createElement("span"));
  return host;
}

export const LazyOfficialPageGroups = Object.assign(LazyGroups, { preload: GroupsHost.preload });

export async function openSelectedGameDir(...args: [] | [string | null | undefined]): Promise<string> {
  const { openSelectedGameDir: open } = await import("./runFeature");
  return open(...args);
}
