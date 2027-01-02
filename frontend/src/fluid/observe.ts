type Dispose = () => void;
type Mount = (node: HTMLElement) => Dispose | void;

/** Scan once at startup, then visit only inserted/removed subtrees (including portals). */
export function observeFluidNodes(bindings: Record<string, Mount>): Dispose {
  const entries = Object.entries(bindings);
  const selector = Object.keys(bindings).join(",");
  const mounted = new Map<HTMLElement, Dispose | void>();
  const visit = (root: Node, fn: (node: HTMLElement) => void): void => {
    if (!(root instanceof HTMLElement) || root.hasAttribute("data-motion-ghost")) return;
    if (root.matches(selector)) fn(root);
    root.querySelectorAll<HTMLElement>(selector).forEach(fn);
  };
  const mount = (node: HTMLElement): void => {
    if (mounted.has(node) || !node.isConnected) return;
    const binding = entries.find(([key]) => node.matches(key));
    if (binding) mounted.set(node, binding[1](node));
  };
  const remove = (node: HTMLElement): void => {
    if (node.isConnected) return;
    mounted.get(node)?.();
    mounted.delete(node);
  };
  const observer = new MutationObserver((changes) => {
    for (const change of changes) {
      for (const node of change.removedNodes) visit(node, remove);
      for (const node of change.addedNodes) visit(node, mount);
    }
  });
  visit(document.body, mount);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    observer.disconnect();
    mounted.forEach((dispose) => dispose?.());
    mounted.clear();
  };
}
