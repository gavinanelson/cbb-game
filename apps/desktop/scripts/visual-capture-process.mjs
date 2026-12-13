export async function waitForChildExit(
  child,
  timeoutMs,
  { clearTimer = clearTimeout, setTimer = setTimeout } = {}
) {
  let timeout;
  try {
    return await Promise.race([
      new Promise((resolveExit, rejectExit) => {
        child.once("error", rejectExit);
        child.once("exit", (code, signal) => {
          resolveExit({ code, signal, timedOut: false });
        });
      }),
      new Promise((resolveTimeout) => {
        timeout = setTimer(() => {
          child.kill("SIGTERM");
          resolveTimeout({ code: null, signal: "SIGTERM", timedOut: true });
        }, timeoutMs);
      })
    ]);
  } finally {
    if (timeout !== undefined) {
      clearTimer(timeout);
    }
  }
}
