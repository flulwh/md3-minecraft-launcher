const MARK = "M22.5 22.5H97.5A22.5 22.5 0 0 1 120 45V97.5A22.5 22.5 0 0 1 97.5 120H22.5A22.5 22.5 0 0 1 0 97.5V45A22.5 22.5 0 0 1 22.5 22.5Z";
const LETTER = "M33.75 90V43.125C33.75 35.876 39.626 30 46.875 30H86.25V45H52.5V56.25H78.75V71.25H52.5V90H33.75Z";
const DOT = "M86.25 75H71.25V90H86.25V75Z";

/** Static flu monogram. The artwork spans y 22.5–120, so the viewBox is shifted to centre it. */
export function FluMark({ size = 32 }: { size?: number }) {
  return (
    <svg class="flu-mark" aria-hidden="true" width={size} height={size} viewBox="0 11.25 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ display: "block", "flex-shrink": 0 }}>
      <path d={MARK} fill="var(--fluid-accent, var(--md-primary-container, #c4b5fd))" />
      <path d={LETTER} fill="var(--fluid-on-accent, var(--md-on-primary-container, #1c1640))" />
      <path d={DOT} fill="var(--fluid-on-accent, var(--md-on-primary-container, #1c1640))" />
    </svg>
  );
}
