/*
 * mount.js — runs a Fabric Kit engine for a React component and cleans up
 * after it. The engines are plain JavaScript that wire themselves to the page
 * (listeners on the document, resize observers, a few elements of their own);
 * mount() records everything an engine attaches and changes while it's being
 * set up, and dispose() takes it all back, so a component can come and go (or
 * be set up twice in a row, as React's Strict Mode does) without leaving
 * anything behind.
 *
 *   const m = mount(() => new Engine(root, options));
 *   m.instance;   // the engine
 *   m.dispose();  // on unmount: listeners and observers off, the DOM as it was, then instance.destroy()
 *                 // (and destroy() on anything it owns that registered itself, like each ClothDrop)
 */
export function mount(create) {
  const ac = new AbortController();
  const observers = [];
  // the DOM changes the engine makes while it sets up (added nodes,
  // attributes, text), to undo on dispose
  const watch = new MutationObserver(() => {});
  watch.observe(document, { childList: true, subtree: true, attributes: true, attributeOldValue: true, characterData: true, characterDataOldValue: true });
  const proto = EventTarget.prototype;
  const add = proto.addEventListener;
  proto.addEventListener = function (type, fn, opts) {
    const o = typeof opts === "object" && opts !== null ? { ...opts } : { capture: !!opts };
    o.signal = o.signal && AbortSignal.any ? AbortSignal.any([o.signal, ac.signal]) : o.signal || ac.signal;
    return add.call(this, type, fn, o);
  };
  const saved = {};
  for (const name of ["ResizeObserver", "IntersectionObserver", "MutationObserver"]) {
    const Base = window[name];
    if (!Base) continue;
    saved[name] = Base;
    window[name] = class extends Base {
      constructor(cb, o) { super(cb, o); observers.push(this); }
    };
  }
  // anything that registers itself while the engine sets up (each ClothDrop
  // does) is destroyed with it, so its animation and drawing context go too
  const owned = [], before = globalThis.__fabricOwned;
  globalThis.__fabricOwned = owned;
  let instance, changes = [];
  try {
    instance = create();
  } finally {
    globalThis.__fabricOwned = before;
    proto.addEventListener = add;
    Object.assign(window, saved);
    changes = watch.takeRecords();
    watch.disconnect();
  }
  return {
    instance,
    dispose() {
      ac.abort();
      for (const o of observers) o.disconnect();
      instance?.destroy?.();
      for (const o of owned) o.destroy?.();
      // undo the set-up's DOM changes, newest first
      for (let i = changes.length - 1; i >= 0; i--) {
        const r = changes[i];
        if (r.type === "attributes") {
          if (r.oldValue === null) r.target.removeAttribute(r.attributeName);
          else r.target.setAttribute(r.attributeName, r.oldValue);
        } else if (r.type === "characterData") {
          r.target.data = r.oldValue;
        } else {
          for (const n of r.addedNodes) if (n.parentNode === r.target) n.remove();
          const before = r.nextSibling?.parentNode === r.target ? r.nextSibling : null;
          for (const n of r.removedNodes) r.target.insertBefore(n, before);
        }
      }
    },
  };
}
