import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { run } from "./exec.ts";

const payload = "зере (когда поднят `) саммари статьи. ".repeat(20_000);

function emitScript(dir: string, stream: "stdout" | "stderr"): string {
  const file = join(dir, `emit-${stream}.mjs`);
  writeFileSync(file, `process.${stream}.write(${JSON.stringify(payload)});\n`);
  return file;
}

describe("run utf8", () => {
  it("собирает длинный кириллический stdout без потери символов", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ralph-exec-"));
    const result = await run(process.execPath, [emitScript(dir, "stdout")], { log: false });
    assert.equal(result.code, 0);
    assert.equal(result.stdout, payload);
    assert.equal(result.stdout.includes("\uFFFD"), false);
  });

  it("два одинаковых запуска дают один и тот же stdout", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ralph-exec-"));
    const script = emitScript(dir, "stdout");
    const first = await run(process.execPath, [script], { log: false });
    const second = await run(process.execPath, [script], { log: false });
    assert.equal(first.stdout, second.stdout);
    assert.equal(first.stdout, payload);
  });

  it("собирает длинный кириллический stderr без потери символов", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ralph-exec-"));
    const result = await run(process.execPath, [emitScript(dir, "stderr")], { log: false });
    assert.equal(result.code, 0);
    assert.equal(result.stderr, payload);
    assert.equal(result.stderr.includes("\uFFFD"), false);
  });

  it("пишет streamPath тем же UTF-8 текстом, что и stdout", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ralph-exec-"));
    const streamPath = join(dir, "events.jsonl");
    const result = await run(process.execPath, [emitScript(dir, "stdout")], { log: false, streamPath });
    assert.equal(result.stdout, payload);
    assert.equal(readFileSync(streamPath, "utf8"), payload);
  });
});
