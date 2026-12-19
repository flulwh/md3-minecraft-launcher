/** flu's block-built monogram; decorative when accompanied by the wordmark. */
export function FluMark({ size = 32 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ display: "block", "flex-shrink": 0 }}>
      <rect width="32" height="32" rx="5" fill="#B9E78F" />
      <path d="M9 24V11.5C9 9.567 10.567 8 12.5 8H23V12H14V15H21V19H14V24H9Z" fill="#19231D" />
      <path d="M23 20H19V24H23V20Z" fill="#19231D" />
    </svg>
  );
}
