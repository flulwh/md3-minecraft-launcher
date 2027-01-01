const STYLE_ID = "flu-keep-alive-motion";
export const KEEP_ALIVE_REVISIT_ATTR = "data-keep-alive-revisit";

/**
 * Keep-alive hides inactive pages, then shows them again. Depending on the hide
 * strategy, that can restart CSS entrance animations and look like a full
 * refresh even though the page never remounted. First visits still animate;
 * revisits stay put.
 */
const REVISIT_CSS = `
.keep-alive-page[${KEEP_ALIVE_REVISIT_ATTR}] [data-motion-page],
.keep-alive-page[${KEEP_ALIVE_REVISIT_ATTR}] .home-hero,
.keep-alive-page[${KEEP_ALIVE_REVISIT_ATTR}] .home-deck,
.keep-alive-page[${KEEP_ALIVE_REVISIT_ATTR}] .home-library,
.keep-alive-page[${KEEP_ALIVE_REVISIT_ATTR}] .home-transfer,
.keep-alive-page[${KEEP_ALIVE_REVISIT_ATTR}] .home-quick,
.keep-alive-page[${KEEP_ALIVE_REVISIT_ATTR}] .home-servers,
.keep-alive-page[${KEEP_ALIVE_REVISIT_ATTR}] .home-library .home-row,
.keep-alive-page[${KEEP_ALIVE_REVISIT_ATTR}] .instance-grid > .instance-select-wrap,
.keep-alive-page[${KEEP_ALIVE_REVISIT_ATTR}] .instance-grid > .instance-card,
.keep-alive-page[${KEEP_ALIVE_REVISIT_ATTR}] .help-grid > .help-card,
.keep-alive-page[${KEEP_ALIVE_REVISIT_ATTR}] .studio-overview .studio-card,
.keep-alive-page[${KEEP_ALIVE_REVISIT_ATTR}] .fk-card.set-section,
.keep-alive-page[${KEEP_ALIVE_REVISIT_ATTR}] .detail-hero,
.keep-alive-page[${KEEP_ALIVE_REVISIT_ATTR}] .market-detail-hero {
  animation: none !important;
}
`;

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = REVISIT_CSS;
  document.head.append(style);
}

function isKeepAlivePage(node: EventTarget | null): node is HTMLElement {
  return node instanceof HTMLElement && node.classList.contains("keep-alive-page");
}

function isInactive(page: HTMLElement): boolean {
  return page.hidden === true
    || page.getAttribute("aria-hidden") === "true"
    || !page.hasAttribute("data-page-active");
}

function markRevisit(page: HTMLElement): void {
  page.setAttribute(KEEP_ALIVE_REVISIT_ATTR, "");
}

function scanInactivePages(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>(".keep-alive-page").forEach((page) => {
    if (isInactive(page)) markRevisit(page);
  });
}

export function bindKeepAliveMotion(): () => void {
  if (typeof document === "undefined") return () => undefined;
  ensureStyle();
  scanInactivePages();

  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "attributes" && isKeepAlivePage(record.target) && isInactive(record.target)) {
        markRevisit(record.target);
        continue;
      }
      for (const node of record.addedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        if (isKeepAlivePage(node) && isInactive(node)) markRevisit(node);
        else scanInactivePages(node);
      }
    }
  });

  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["hidden", "aria-hidden", "data-page-active"],
  });

  return () => observer.disconnect();
}
