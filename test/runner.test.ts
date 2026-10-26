import { test } from "node:test";
import assert from "node:assert/strict";
import { buildArgs, displayArgs, LineSplitter, parseProblem, samePath } from "../src/runner";

test("a local run is just: run <file>", () => {
  assert.deepEqual(buildArgs({ file: "C:\\data\\init.kva" }), ["run", "C:\\data\\init.kva"]);
});

test("options come before run, --keep-going after the file", () => {
  const args = buildArgs({
    file: "init.kva",
    home: "./essais",
    connect: "31.25.236.110:2911",
    tlsFingerprint: "77:45:F5",
    user: "chiku",
    password: "secret",
    workspace: "malanda",
    keepGoing: true,
  });
  assert.deepEqual(args, [
    "--home", "./essais",
    "--connect", "31.25.236.110:2911", "--tls", "--tls-fingerprint", "77:45:F5",
    "-u", "chiku", "-p", "secret",
    "-w", "malanda",
    "run", "init.kva", "--keep-going",
  ]);
});

test("TLS and the password only go with what needs them", () => {
  assert.deepEqual(buildArgs({ file: "a.kva", tls: true }), ["run", "a.kva"]);
  assert.deepEqual(buildArgs({ file: "a.kva", password: "x" }), ["run", "a.kva"]);
  assert.deepEqual(buildArgs({ file: "a.kva", user: "kiva", password: "" }), ["-u", "kiva", "-p", "", "run", "a.kva"]);
});

test("the password is never shown", () => {
  const shown = displayArgs(["-u", "chiku", "-p", "secret", "run", "C:\\My Files\\a.kva"]);
  assert.equal(shown, '-u chiku -p *** run "C:\\My Files\\a.kva"');
});

test("problems are read from kivadb run output", () => {
  assert.deepEqual(parseProblem("C:\\Temp\\t.kva:2: Error: String values like 'oups' must be quoted (\"\" or '')."), {
    file: "C:\\Temp\\t.kva",
    line: 2,
    message: "String values like 'oups' must be quoted (\"\" or '').",
  });
  assert.deepEqual(parseProblem("Error: /home/a/u.kva:7: this command opens a { or [ that is never closed"), {
    file: "/home/a/u.kva",
    line: 7,
    message: "this command opens a { or [ that is never closed",
  });
  assert.equal(parseProblem("C:\\Temp\\t.kva: stopped at line 2 (2 of 4 commands run)."), undefined);
  assert.equal(parseProblem("OK: a saved."), undefined);
});

test("paths compare like the file system does", () => {
  assert.ok(samePath("C:\\Temp\\T.kva", "c:/temp/t.kva", true));
  assert.ok(!samePath("/tmp/T.kva", "/tmp/t.kva", false));
});

test("output is split into whole lines as it arrives", () => {
  const s = new LineSplitter();
  assert.deepEqual(s.push("OK: a sa"), []);
  assert.deepEqual(s.push("ved.\r\nOK: b"), ["OK: a saved."]);
  assert.deepEqual(s.push(" saved.\n"), ["OK: b saved."]);
  assert.deepEqual(s.push("end"), []);
  assert.deepEqual(s.flush(), ["end"]);
});
