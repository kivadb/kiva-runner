// What kiva-runner does without VS Code: the command line it builds for
// `kivadb run`, and the problems it reads back from the output. Kept apart
// from extension.ts so that it can be tested with plain Node.

export interface RunOptions {
  /** The .kva file to run. */
  file: string;
  /** KivaDB home directory (--home); empty for the default one. */
  home?: string;
  /** host:port of a running server (--connect); empty for the local one. */
  connect?: string;
  /** Encrypt the --connect connection. */
  tls?: boolean;
  /** Accept only the server certificate with this SHA-256 fingerprint. */
  tlsFingerprint?: string;
  /** Log in as this user (-u). */
  user?: string;
  /** Password of that user (-p). */
  password?: string;
  /** Workspace to run the file in (-w). */
  workspace?: string;
  /** Go on after a failing command (--keep-going). */
  keepGoing?: boolean;
}

/** The arguments of `kivadb` for this run. `run <file>` comes last: its options follow the file. */
export function buildArgs(o: RunOptions): string[] {
  const args: string[] = [];
  if (o.home) args.push("--home", o.home);
  if (o.connect) {
    args.push("--connect", o.connect);
    if (o.tls || o.tlsFingerprint) args.push("--tls");
    if (o.tlsFingerprint) args.push("--tls-fingerprint", o.tlsFingerprint);
  }
  if (o.user) args.push("-u", o.user);
  if (o.user && o.password !== undefined) args.push("-p", o.password);
  if (o.workspace) args.push("-w", o.workspace);
  args.push("run", o.file);
  if (o.keepGoing) args.push("--keep-going");
  return args;
}

/** The same arguments, fit to be shown: the password is hidden. */
export function displayArgs(args: string[]): string {
  return args
    .map((a, i) => (args[i - 1] === "-p" ? "***" : /[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a))
    .join(" ");
}

export interface Problem {
  /** The file as KivaDB printed it. */
  file: string;
  /** 1-based line of the command. */
  line: number;
  message: string;
}

// KivaDB reports a failing command as "<file>:<line>: Error: <message>", and
// a file it refuses before running anything as "Error: <file>:<line>: <message>".
const PROBLEM = /^(?:Error: )?(.+?\.kva):(\d+): (?:Error: )?(.+)$/i;

/** The problem reported by one line of `kivadb run` output, if any. */
export function parseProblem(line: string): Problem | undefined {
  const m = PROBLEM.exec(line.trim());
  if (!m) return undefined;
  return { file: m[1], line: Number(m[2]), message: m[3] };
}

/** Whether two paths name the same file (Windows paths ignore case and slash direction). */
export function samePath(a: string, b: string, windows = process.platform === "win32"): boolean {
  const norm = (p: string) => {
    const s = p.replace(/\\/g, "/").replace(/\/+$/, "");
    return windows ? s.toLowerCase() : s;
  };
  return norm(a) === norm(b);
}

/** Splits a stream of text into complete lines; the last, unfinished one is kept for later. */
export class LineSplitter {
  private rest = "";

  push(chunk: string): string[] {
    const text = this.rest + chunk;
    const lines = text.split(/\r?\n/);
    this.rest = lines.pop() ?? "";
    return lines;
  }

  flush(): string[] {
    const last = this.rest;
    this.rest = "";
    return last ? [last] : [];
  }
}
