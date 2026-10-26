// KivaDB Runner: runs .kva files with `kivadb run`, streams what KivaDB
// prints to the "KivaDB Runner" output channel, and marks the failing
// command in the editor.

import * as vscode from "vscode";
import { spawn, ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { buildArgs, displayArgs, LineSplitter, parseProblem, Problem, RunOptions, samePath } from "./runner";

let output: vscode.OutputChannel;
let problems: vscode.DiagnosticCollection;
let status: vscode.StatusBarItem;
let current: ChildProcess | undefined;
let secrets: vscode.SecretStorage;

export function activate(context: vscode.ExtensionContext): void {
  output = vscode.window.createOutputChannel("KivaDB Runner");
  problems = vscode.languages.createDiagnosticCollection("kiva-runner");
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  secrets = context.secrets;
  context.subscriptions.push(
    output,
    problems,
    status,
    vscode.commands.registerCommand("kivadb.runScript", (uri?: vscode.Uri) => runScript(uri)),
    vscode.commands.registerCommand("kivadb.runSelection", () => runSelection()),
    vscode.commands.registerCommand("kivadb.stopScript", () => stop()),
    vscode.commands.registerCommand("kivadb.setRunnerPassword", () => askPassword(true)),
    vscode.commands.registerCommand("kivadb.forgetRunnerPassword", () => forgetPassword()),
    vscode.workspace.onDidChangeTextDocument((e) => problems.delete(e.document.uri)),
  );
}

export function deactivate(): void {
  current?.kill();
}

function settings() {
  return vscode.workspace.getConfiguration("kivadb.runner");
}

/** Runs the .kva file given by the explorer, or the one open in the editor. */
async function runScript(uri?: vscode.Uri): Promise<void> {
  let document: vscode.TextDocument | undefined;
  if (uri) {
    const wanted = uri.toString();
    document = vscode.workspace.textDocuments.find((d) => d.uri.toString() === wanted);
  } else {
    document = vscode.window.activeTextEditor?.document;
    if (!document) {
      vscode.window.showWarningMessage("Open a .kva file to run it.");
      return;
    }
  }
  if (document) {
    if (document.isUntitled) {
      await runText(document.getText(), document.uri, 0);
      return;
    }
    if (document.isDirty && settings().get<boolean>("saveBeforeRun", true)) await document.save();
    uri = document.uri;
  }
  if (!uri || uri.scheme !== "file") {
    vscode.window.showWarningMessage("KivaDB Runner runs files saved on this computer.");
    return;
  }
  await run(uri.fsPath, uri, 0);
}

/** Runs the selected lines, or the line of the cursor, through a temporary file. */
async function runSelection(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;
  const sel = editor.selection;
  const first = sel.start.line;
  const last = sel.isEmpty ? first : sel.end.character === 0 && sel.end.line > first ? sel.end.line - 1 : sel.end.line;
  const range = new vscode.Range(first, 0, last, editor.document.lineAt(last).text.length);
  await runText(editor.document.getText(range), editor.document.uri, first);
}

async function runText(text: string, source: vscode.Uri, lineOffset: number): Promise<void> {
  const file = path.join(os.tmpdir(), `kiva-runner-${process.pid}.kva`);
  fs.writeFileSync(file, text);
  try {
    await run(file, source, lineOffset);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

async function run(file: string, source: vscode.Uri, lineOffset: number): Promise<void> {
  if (current) {
    const answer = await vscode.window.showWarningMessage("A KivaDB script is still running.", "Stop it and run", "Cancel");
    if (answer !== "Stop it and run") return;
    stop();
  }
  const cfg = settings();
  const options: RunOptions = {
    file,
    home: cfg.get<string>("home") || undefined,
    connect: cfg.get<string>("connect") || undefined,
    tls: cfg.get<boolean>("tls", false),
    tlsFingerprint: cfg.get<string>("tlsFingerprint") || undefined,
    user: cfg.get<string>("user") || undefined,
    workspace: cfg.get<string>("workspace") || undefined,
    keepGoing: cfg.get<boolean>("keepGoing", false),
  };
  if (options.user) {
    options.password = await password(options);
    if (options.password === undefined) return;
  }
  const executable = cfg.get<string>("executable") || "kivadb";
  const args = buildArgs(options);

  problems.delete(source);
  if (cfg.get<boolean>("clearOutput", true)) output.clear();
  output.show(true);
  output.appendLine(`▶ ${executable} ${displayArgs(args)}`);
  status.text = "$(sync~spin) KivaDB: running...";
  status.tooltip = "Click to stop the script";
  status.command = "kivadb.stopScript";
  status.show();

  const started = Date.now();
  const found: Problem[] = [];
  const onLine = (line: string) => {
    output.appendLine(line);
    const p = parseProblem(line);
    if (p) found.push(p);
  };
  const child = spawn(executable, args, {
    cwd: path.dirname(source.scheme === "file" ? source.fsPath : file),
    env: { ...process.env, KIVADB_NO_UPDATE_CHECK: "1" },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  current = child;
  for (const stream of [child.stdout, child.stderr]) {
    const lines = new LineSplitter();
    stream.setEncoding("utf8");
    stream.on("data", (chunk: string) => lines.push(chunk).forEach(onLine));
    stream.on("end", () => lines.flush().forEach(onLine));
  }

  await new Promise<void>((resolve) => {
    child.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") {
        output.appendLine(`✖ '${executable}' was not found. Install KivaDB (https://github.com/fomadev/kiva-db#install), or set "kivadb.runner.executable" to the path of kivadb.`);
        vscode.window
          .showErrorMessage(`KivaDB was not found ('${executable}').`, "Open settings")
          .then((a) => a && vscode.commands.executeCommand("workbench.action.openSettings", "kivadb.runner.executable"));
      } else {
        output.appendLine(`✖ ${err.message}`);
      }
      resolve();
    });
    child.on("close", (code, signal) => {
      const seconds = ((Date.now() - started) / 1000).toFixed(2);
      if (signal) output.appendLine(`■ stopped (${seconds} s)`);
      else if (code === 0) output.appendLine(`✔ done in ${seconds} s`);
      else output.appendLine(`✖ kivadb ended with exit code ${code} (${seconds} s)`);
      resolve();
    });
  });
  if (current === child) current = undefined;
  status.hide();
  show(found, file, source, lineOffset);
}

/** Marks each failing command in the file that was run. */
function show(found: Problem[], file: string, source: vscode.Uri, lineOffset: number): void {
  const diagnostics: vscode.Diagnostic[] = [];
  for (const p of found) {
    if (!samePath(p.file, file)) continue;
    const line = Math.max(0, p.line - 1 + lineOffset);
    const d = new vscode.Diagnostic(new vscode.Range(line, 0, line, Number.MAX_SAFE_INTEGER), p.message, vscode.DiagnosticSeverity.Error);
    d.source = "kivadb run";
    diagnostics.push(d);
  }
  problems.set(source, diagnostics);
}

function stop(): void {
  if (!current) return;
  current.kill();
  current = undefined;
}

// Passwords live in VS Code's secret storage, never in the settings.
function secretKey(o: RunOptions): string {
  return `kivadb.runner:${o.user}@${o.connect || "local"}`;
}

async function password(o: RunOptions): Promise<string | undefined> {
  const saved = await secrets.get(secretKey(o));
  if (saved !== undefined) return saved;
  return askPassword(false, o);
}

async function askPassword(always: boolean, o?: RunOptions): Promise<string | undefined> {
  const cfg = settings();
  const opts = o ?? { file: "", user: cfg.get<string>("user") || undefined, connect: cfg.get<string>("connect") || undefined };
  if (!opts.user) {
    vscode.window.showInformationMessage('Set "kivadb.runner.user" first: without a user, kivadb runs as the local administrator.');
    return undefined;
  }
  const value = await vscode.window.showInputBox({
    title: `KivaDB password of ${opts.user} (${opts.connect || "local server"})`,
    password: true,
    ignoreFocusOut: true,
  });
  if (value === undefined) return undefined;
  if (always || (await vscode.window.showInformationMessage("Remember this password in VS Code's secret storage?", "Remember", "Not now")) === "Remember") {
    await secrets.store(secretKey(opts), value);
  }
  return value;
}

async function forgetPassword(): Promise<void> {
  const cfg = settings();
  const key = secretKey({ file: "", user: cfg.get<string>("user") || undefined, connect: cfg.get<string>("connect") || undefined });
  await secrets.delete(key);
  vscode.window.showInformationMessage("The KivaDB password was forgotten.");
}
