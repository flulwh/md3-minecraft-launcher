/** Best-effort filtering before process output is stored or broadcast.
 * Arbitrary game/mod logs may use other formats, so this is not a guarantee
 * that a log is safe to publish externally. */
export function launchSecrets(args: string[]): string[] {
  const secrets = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    const inline = /^--(?:accessToken|clientToken|authSession)=(.+)$/i.exec(arg)?.[1];
    const separate = /^--(?:accessToken|clientToken|authSession)$/i.test(arg) ? args[i + 1] : undefined;
    const value = inline ?? separate;
    if (!value) continue;
    if (value.length >= 5) secrets.add(value);
    const sessionToken = /^token:([^:]+):/i.exec(value)?.[1];
    if (sessionToken && sessionToken.length >= 5) secrets.add(sessionToken);
  }
  return [...secrets].sort((a, b) => b.length - a.length);
}

export function redactProcessLine(line: string, secrets: string[]): string {
  let result = line;
  for (const secret of secrets) result = result.split(secret).join("[REDACTED]");
  return result
    .replace(/(--(?:accessToken|clientToken|authSession)(?:=|\s+))[^\s]+/gi, "$1[REDACTED]")
    .replace(/((?:access[_-]?token|client[_-]?token|password)["']?\s*[=:]\s*["']?)[^\s,"'}]+/gi, "$1[REDACTED]");
}

/** Redact a structured argv array while keeping its token boundaries intact. */
export function redactLaunchArgs(args: string[]): string[] {
  const secrets = launchSecrets(args);
  const out: string[] = [];
  let redactNext = false;
  for (const arg of args) {
    if (redactNext) {
      out.push("[REDACTED]");
      redactNext = false;
      continue;
    }
    if (/^--(?:accessToken|clientToken|authSession)$/i.test(arg)) {
      out.push(arg);
      redactNext = true;
      continue;
    }
    out.push(redactProcessLine(arg, secrets));
  }
  return out;
}
