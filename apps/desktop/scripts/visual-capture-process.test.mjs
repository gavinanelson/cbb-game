import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";

import { waitForChildExit } from "./visual-capture-process.mjs";

test("successful capture exit clears the losing timeout", async () => {
  const child = new EventEmitter();
  child.kill = () => {
    throw new Error("successful child must not be killed");
  };
  const timer = Object.freeze({ id: "capture-timeout" });
  const cleared = [];
  const resultPromise = waitForChildExit(child, 120_000, {
    clearTimer: (value) => {
      cleared.push(value);
    },
    setTimer: () => timer
  });

  child.emit("exit", 0, null);

  assert.deepEqual(await resultPromise, {
    code: 0,
    signal: null,
    timedOut: false
  });
  assert.deepEqual(cleared, [timer]);
});

test("failed capture spawn also clears the losing timeout", async () => {
  const child = new EventEmitter();
  child.kill = () => {};
  const timer = Object.freeze({ id: "capture-timeout" });
  const cleared = [];
  const resultPromise = waitForChildExit(child, 120_000, {
    clearTimer: (value) => {
      cleared.push(value);
    },
    setTimer: () => timer
  });

  child.emit("error", new Error("spawn failed"));

  await assert.rejects(resultPromise, /spawn failed/);
  assert.deepEqual(cleared, [timer]);
});
