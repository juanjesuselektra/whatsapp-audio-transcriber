import { PAGE_BRIDGE_CHANNEL } from "../src/messaging/constants";

type ActiveCapture = {
  requestId: string;
  expiresAt: number;
};

const MAX_CAPTURE_BYTES = 25 * 1024 * 1024;

export default defineContentScript({
  matches: ["https://web.whatsapp.com/*"],
  runAt: "document_start",
  world: "MAIN",
  main() {
    const stateKey = "__watPageBridgeInstalled";
    const pageWindow = window as typeof window & Record<string, unknown>;
    if (pageWindow[stateKey]) return;
    pageWindow[stateKey] = true;

    let activeCapture: ActiveCapture | null = null;
    // The method stays unbound so the intercepted media element can be its `this`.
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const originalPlay = HTMLMediaElement.prototype.play;

    HTMLMediaElement.prototype.play = function (...args) {
      const capture = activeCapture;
      if (!capture || capture.expiresAt < Date.now()) {
        activeCapture = null;
        return originalPlay.apply(this, args);
      }

      activeCapture = null;
      const source = this.currentSrc || this.src;
      if (!isWhatsAppBlobSource(source)) {
        post("error", capture.requestId, {
          message: "No se ha podido acceder al audio del mensaje.",
        });
        return Promise.resolve();
      }

      void fetch(source)
        .then((response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return response.blob();
        })
        .then(async (blob) => {
          if (!blob.size) throw new Error("El audio recibido está vacío.");
          if (blob.size > MAX_CAPTURE_BYTES) {
            throw new Error("El audio supera el límite de 25 MB.");
          }
          // Transfer bytes instead of exposing a page-owned Blob across Firefox's Xray boundary.
          const audio = await blob.arrayBuffer();
          post("capture", capture.requestId, { audio }, [audio]);
        })
        .catch((error: unknown) => {
          post("error", capture.requestId, {
            message:
              error instanceof Error
                ? error.message
                : "No se ha podido leer el audio de WhatsApp.",
          });
        });

      return Promise.resolve();
    };

    window.addEventListener("message", (event: MessageEvent<unknown>) => {
      const data = event.data;
      if (
        (event.source !== null && event.source !== window) ||
        event.origin !== window.location.origin ||
        !data ||
        typeof data !== "object" ||
        !("channel" in data) ||
        data.channel !== PAGE_BRIDGE_CHANNEL ||
        !("kind" in data) ||
        data.kind !== "command" ||
        !("requestId" in data) ||
        typeof data.requestId !== "string"
      ) {
        return;
      }

      if ("action" in data && data.action === "arm") {
        const timeoutMs = Math.min(
          Math.max(
            Number("timeoutMs" in data ? data.timeoutMs : undefined) || 10_000,
            500,
          ),
          15_000,
        );
        activeCapture = {
          requestId: data.requestId,
          expiresAt: Date.now() + timeoutMs,
        };
        post("response", data.requestId, { action: "arm" });
      }

      if (
        "action" in data &&
        data.action === "disarm" &&
        activeCapture?.requestId === data.requestId
      ) {
        activeCapture = null;
        post("response", data.requestId, { action: "disarm" });
      }
    });

    function post(
      kind: "response" | "capture" | "error",
      requestId: string,
      payload: Record<string, unknown> = {},
      transfer: Transferable[] = [],
    ) {
      window.postMessage(
        {
          channel: PAGE_BRIDGE_CHANNEL,
          kind,
          requestId,
          ...payload,
        },
        window.location.origin,
        transfer,
      );
    }

    function isWhatsAppBlobSource(source: string): boolean {
      try {
        const url = new URL(source);
        return (
          url.protocol === "blob:" && url.origin === window.location.origin
        );
      } catch {
        return false;
      }
    }
  },
});
