# Fabric UI runtime architecture

The launcher uses the official Fabric Kit **CSS tokens and component stylesheets**
(`src/components/fabricui/*.css`) but does **not** run Fabric Kit's JS engines
(`src/lib/fabricui/*-engine.js`, `mount.js`, `cloth-drop.js`) in the Electron renderer.

Why: the engines are written for the library's React demos and depend on canvas /
WebGL plus `mount.js` monkey-patching `EventTarget.prototype.addEventListener` and
rolling back DOM mutations with a `MutationObserver`. Under SolidJS that produced
flickering controls, swallowed events, canvas warnings and unstable animation state.

How it works now:

- `src/fabric/index.css` is the single coordinated cascade: tokens → official
  component CSS → Solid wrapper CSS → `motion.css` → launcher/layout/polish.
- Solid wrappers in `src/ui/fabric-*.tsx` own state and set the exact attributes
  official Fabric CSS expects: `[aria-checked]`, `[data-visible]`, `[data-open]`,
  `[data-state="open"]`, `[aria-selected]`, `[data-active]`.
- `src/fabric/motion.css` provides the CSS-only transitions/keyframes previously
  drawn on canvas (switch knob, progress fill/ring, skeleton shimmer, dialog pop,
  toast slide), with a single motion ceiling driven by
  `document.documentElement.dataset.motion` (`full|balanced|reduced|off`) and
  `prefers-reduced-motion`.
- `src/lib/fabricui/*` and `src/scripts/fabric-raw/*` are kept only as an upstream
  reference mirror; nothing under `src/` imports them at runtime.
