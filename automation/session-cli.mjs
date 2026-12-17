import { randomUUID } from "node:crypto";
import { openSync, closeSync, fstatSync, writeSync } from "node:fs";
import { isatty } from "node:tty";
import { watch, receiveImage, SessionError } from "./session.mjs";

const codes = {
  INVALID_INPUT: 2,
  LOCAL_SETUP: 3,
  NOT_CONNECTED: 4,
  OUTCOME_UNKNOWN: 5,
  GAP: 6,
  CANCELLED: 130,
};
const instructions = {
  INVALID_INPUT:
    "Use events watch --jsonl or attachments receive --stdout. Optional flags are --no-progress and --error-json.",
  LOCAL_SETUP:
    "Use a private local profile, a controlling terminal and a pipe for image output. SDK callers can supply onPair.",
  NOT_CONNECTED: "Start pairing in the desktop preview, then check the selected profile.",
  GAP: "Coverage is uncertain. Check the desktop preview before starting a new watch.",
  CANCELLED: "Interrupted. Check for partial output and confirm the task stopped on the desktop.",
  OUTCOME_UNKNOWN: "The image may have been delivered. Check the consumer before pairing again.",
};
function progress(enabled) {
  const tty = process.stderr.isTTY && process.env.TERM !== "dumb";
  const start = performance.now();
  let text = "",
    previous = "",
    active = false,
    last = 0,
    count = 0;
  const seconds = () => Math.floor((performance.now() - start) / 1000);
  function draw() {
    if (!enabled || !text || !tty) return;
    const width = Math.max(1, (process.stderr.columns || 72) - 1);
    const line =
      text +
      "  " +
      seconds() +
      "s" +
      (last ? "  last reply " + Math.floor((performance.now() - last) / 1000) + "s ago" : "");
    process.stderr.write("\r" + line.slice(0, width).padEnd(width));
    active = true;
  }
  const timer = tty && enabled ? setInterval(draw, 500) : undefined;
  timer?.unref();
  function clear() {
    clearInterval(timer);
    if (active) process.stderr.write("\n");
    active = false;
  }
  function update({ stage, processed }) {
    if (!enabled) return;
    if (stage === "batch") return;
    if (stage === "watching") last = performance.now();
    count = processed;
    text =
      {
        connect: "Connecting to the desktop",
        pair: "Check the code in the desktop preview",
        waiting: "Waiting for desktop confirmation",
        receive: "Receiving one image",
        verify: "Checking the image",
        writing: "Writing PNG to the pipe",
        watching: "Watching · " + count + " written",
        reconnecting: "Reconnecting to the same watch",
      }[stage] || "";
    if (!tty && previous !== stage) process.stderr.write(text + "\n");
    previous = stage;
  }
  function finish(summary) {
    clear();
    if (enabled) process.stderr.write(summary + " · " + seconds() + "s\n");
  }
  return { update, finish, clear };
}

export async function sessionCli(args) {
  const image = args[0] === "attachments";
  const errors = args.includes("--error-json");
  const display = progress(!errors && !args.includes("--no-progress"));
  const requestId = randomUUID();
  const controller = new AbortController();
  const cancel = () => controller.abort();
  let tty,
    partial = false,
    pipeFailed = false,
    stage = "setup";
  const failed = () => {
    pipeFailed = true;
    cancel();
  };
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  process.stdout.on("error", failed);
  async function write(data) {
    if (controller.signal.aborted) throw new SessionError("CANCELLED", stage, partial);
    partial = true;
    stage = "writing";
    // The callback and drain must both complete before advancing the cursor.
    await new Promise((resolve, reject) => {
      let flushed = false,
        drained = false;
      const abort = () => done(true);
      const timer = setTimeout(() => done(true), image ? 5000 : 29000);
      function done(error = false) {
        if (!error && !(flushed && drained)) return;
        clearTimeout(timer);
        process.stdout.removeListener("drain", onDrain);
        controller.signal.removeEventListener("abort", abort);
        if (error) {
          if (!controller.signal.aborted) pipeFailed = true;
          process.stdout.destroy();
          reject(new SessionError(image ? "OUTCOME_UNKNOWN" : "GAP", "writing", true));
        } else resolve();
      }
      function onDrain() {
        drained = true;
        done();
      }
      controller.signal.addEventListener("abort", abort, { once: true });
      drained = process.stdout.write(data, (err) => {
        flushed = true;
        done(!!err);
      });
      if (!drained) process.stdout.once("drain", onDrain);
      done();
    });
  }
  try {
    const mode = image ? "--stdout" : "--jsonl";
    const flags = args.slice(2);
    if (
      args[1] !== (image ? "receive" : "watch") ||
      !flags.includes(mode) ||
      new Set(flags).size !== flags.length ||
      flags.some((flag) => ![mode, "--error-json", "--no-progress"].includes(flag))
    )
      throw new SessionError("INVALID_INPUT", stage);
    if (image && !fstatSync(1).isFIFO()) throw new SessionError("LOCAL_SETUP", stage);
    tty = openSync("/dev/tty", "w");
    if (!isatty(tty)) throw new SessionError("LOCAL_SETUP", stage);
    const options = {
      signal: controller.signal,
      onPair: (code) => {
        writeSync(tty, "\nLiney JC · " + code + " · Enter this code only in the desktop preview.\n");
      },
      onProgress: (s) => {
        stage = s.stage;
        display.update(s);
      },
    };
    if (image) {
      const { bytes } = await receiveImage(options);
      try {
        display.update({ stage: "writing", processed: 0 });
        await write(bytes);
        display.finish("Wrote " + bytes.length + " PNG bytes. Check the receiving tool.");
      } finally {
        bytes.fill(0);
      }
    } else {
      const { processed } = await watch({
        ...options,
        onBatch: (events) => write(events.map((e) => JSON.stringify(e) + "\n").join("")),
      });
      display.finish("Watch ended · " + processed + " notifications written");
    }
  } catch (error) {
    display.clear();
    const code = pipeFailed
      ? image
        ? "OUTCOME_UNKNOWN"
        : "GAP"
      : controller.signal.aborted
        ? "CANCELLED"
        : error instanceof SessionError
          ? error.code
          : stage === "setup"
            ? "LOCAL_SETUP"
            : "UNAVAILABLE";
    const result = {
      code,
      stage: pipeFailed ? "writing" : error instanceof SessionError ? error.stage : stage,
      retryable: code === "NOT_CONNECTED" && !partial,
      partial: partial || !!error.partial,
      requestId,
    };
    const advice = instructions[code] || "Check the desktop and cancel any pending task before pairing again.";
    process.stderr.write(
      (errors ? JSON.stringify(result) : code + " · " + result.stage + " · " + advice + "  " + requestId) +
        "\n",
    );
    process.exitCode = codes[code] || 1;
  } finally {
    process.removeListener("SIGINT", cancel);
    process.removeListener("SIGTERM", cancel);
    if (tty !== undefined) closeSync(tty);
  }
}
