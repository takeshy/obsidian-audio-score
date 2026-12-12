/** Wait for a specific worker reply, including runtime and deserialization failures. */
export function workerRequest<Reply extends { msg: string; error?: string }>(
  worker: Worker,
  data: object,
  transfer: Transferable[],
  waitFor: string,
  signal?: AbortSignal,
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    function abort() {
      cleanup();
      reject(signal?.reason instanceof Error ? signal.reason : new DOMException("Cancelled", "AbortError"));
    }
    function cleanup() {
      signal?.removeEventListener("abort", abort);
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
      worker.removeEventListener("messageerror", onError);
    }
    function onError(event: Event) {
      cleanup();
      reject(new Error(event instanceof ErrorEvent ? event.message : "Invalid worker message"));
    }
    function onMessage(event: MessageEvent<Reply>) {
      const reply = event.data;
      if (reply.msg !== waitFor && reply.msg !== "ERROR") return;
      cleanup();
      if (reply.msg === "ERROR") reject(new Error(reply.error));
      else resolve(reply);
    }
    if (signal?.aborted) return abort();
    signal?.addEventListener("abort", abort);
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    worker.addEventListener("messageerror", onError);
    try {
      worker.postMessage(data, transfer);
    } catch (error) {
      cleanup();
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}
