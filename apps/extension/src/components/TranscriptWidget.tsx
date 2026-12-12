import type {
  ProgressStage,
  TranscriptionEvent,
  TranscriptionResult,
} from "@wat/protocol";
import {
  AlignLeft,
  BotMessageSquare,
  Check,
  Copy,
  ExternalLink,
  Info,
  KeyRound,
  RefreshCw,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type TransitionEvent,
} from "react";
import { createPortal } from "react-dom";
import { browser } from "wxt/browser";
import type { VoiceMessageDescriptor } from "../adapters/whatsapp/voiceMessages";
import { captureVoiceAudio } from "../messaging/pageBridge";
import { transcriptionClient } from "../messaging/transcriptionClient";
import { FORMATTING_SETTINGS_STORAGE_KEY } from "../storage/formattingSettings";
import {
  getGroqSettings,
  GROQ_SETTINGS_STORAGE_KEY,
} from "../storage/groqSettings";
import {
  getTranscript,
  hashMessageKey,
  hasSeenCaptureNotice,
  markCaptureNoticeSeen,
  putTranscript,
  type TranscriptRecord,
} from "../storage/transcripts";

type Phase =
  | "loading"
  | "idle"
  | "setup"
  | "notice"
  | "capturing"
  | "queued"
  | "working"
  | "success"
  | "error";

type PanelView = "setup" | "notice" | "status" | "error" | "transcript";

const iconProps = {
  absoluteStrokeWidth: false,
  "aria-hidden": true,
  size: 15,
  strokeWidth: 1.75,
} as const;

const triggerIconProps = {
  ...iconProps,
  size: 13,
} as const;

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function AnimatedPanelShell({
  open,
  contentKey,
  onClosed,
  children,
}: {
  open: boolean;
  contentKey: string;
  onClosed: () => void;
  children: ReactNode;
}) {
  const shellRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const openRef = useRef(open);
  const firstLayoutRef = useRef(true);
  const onClosedRef = useRef(onClosed);
  onClosedRef.current = onClosed;

  useLayoutEffect(() => {
    const shell = shellRef.current;
    const inner = innerRef.current;
    if (!shell || !inner) return;

    const reduce = prefersReducedMotion();

    if (firstLayoutRef.current) {
      firstLayoutRef.current = false;
      if (open) {
        shell.style.height = "0px";
        shell.style.opacity = "0";
        shell.style.transform = "translateY(-6px)";
        if (reduce) {
          shell.style.height = "auto";
          shell.style.opacity = "1";
          shell.style.transform = "translateY(0)";
          openRef.current = true;
          return;
        }
        void shell.offsetHeight;
        const id = window.requestAnimationFrame(() => {
          shell.style.height = `${inner.scrollHeight}px`;
          shell.style.opacity = "1";
          shell.style.transform = "translateY(0)";
        });
        openRef.current = true;
        return () => window.cancelAnimationFrame(id);
      }
      shell.style.height = "0px";
      shell.style.opacity = "0";
      shell.style.transform = "translateY(-6px)";
      openRef.current = false;
      return;
    }

    if (open === openRef.current) {
      if (!open) return;
      const current =
        shell.style.height === "auto"
          ? shell.getBoundingClientRect().height
          : Number.parseFloat(shell.style.height || "0") ||
            shell.getBoundingClientRect().height;
      shell.style.height = `${current}px`;
      void shell.offsetHeight;
      if (reduce) {
        shell.style.height = "auto";
        return;
      }
      shell.style.height = `${inner.scrollHeight}px`;
      const settle = (event: Event) => {
        const transition = event as unknown as TransitionEvent<HTMLDivElement>;
        if (transition.propertyName !== "height") return;
        if (openRef.current) shell.style.height = "auto";
      };
      shell.addEventListener("transitionend", settle);
      return () => shell.removeEventListener("transitionend", settle);
    }

    openRef.current = open;

    if (open) {
      shell.style.height = "0px";
      shell.style.opacity = "0";
      shell.style.transform = "translateY(-6px)";
      void shell.offsetHeight;
      if (reduce) {
        shell.style.height = "auto";
        shell.style.opacity = "1";
        shell.style.transform = "translateY(0)";
        return;
      }
      shell.style.height = `${inner.scrollHeight}px`;
      shell.style.opacity = "1";
      shell.style.transform = "translateY(0)";
      return;
    }

    const current =
      shell.style.height === "auto"
        ? inner.scrollHeight
        : shell.getBoundingClientRect().height;
    shell.style.height = `${current}px`;
    void shell.offsetHeight;
    if (reduce) {
      shell.style.height = "0px";
      shell.style.opacity = "0";
      shell.style.transform = "translateY(-6px)";
      onClosedRef.current();
      return;
    }
    shell.style.height = "0px";
    shell.style.opacity = "0";
    shell.style.transform = "translateY(-6px)";
  }, [open, contentKey]);

  const handleTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.propertyName !== "height") return;
    const shell = shellRef.current;
    if (!shell) return;
    if (open) {
      shell.style.height = "auto";
      return;
    }
    onClosedRef.current();
  };

  return (
    <div
      ref={shellRef}
      className="panel-shell"
      data-open={open ? "1" : "0"}
      onTransitionEnd={handleTransitionEnd}
    >
      <div ref={innerRef} className="panel-shell-inner">
        {children}
      </div>
    </div>
  );
}

export function TranscriptWidget({
  message,
  panelHost,
  panelTarget,
}: {
  message: VoiceMessageDescriptor;
  panelHost: HTMLElement;
  panelTarget: HTMLElement;
}) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [messageHash, setMessageHash] = useState("");
  const [record, setRecord] = useState<TranscriptRecord | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [stage, setStage] = useState<ProgressStage>("transcribing");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [cacheWarning, setCacheWarning] = useState("");
  const [shellVisible, setShellVisible] = useState(false);
  const [shellOpen, setShellOpen] = useState(false);
  const jobRef = useRef<string | null>(null);
  const captureRef = useRef<AbortController | null>(null);
  const cancelledRef = useRef(false);
  const lastViewRef = useRef<PanelView>("status");

  const panelView = resolvePanelView(phase, expanded, record);
  if (panelView) lastViewRef.current = panelView;
  const renderedView = panelView ?? (shellVisible ? lastViewRef.current : null);
  const wantsOpen = panelView !== null;

  useEffect(() => {
    if (wantsOpen) {
      panelHost.hidden = false;
      panelHost.style.pointerEvents = "auto";
      setShellVisible(true);
      setShellOpen(true);
      return;
    }

    setShellOpen(false);
    panelHost.style.pointerEvents = "none";
    if (prefersReducedMotion()) {
      setShellVisible(false);
      panelHost.hidden = true;
    }
  }, [wantsOpen, panelHost]);

  useEffect(() => {
    let active = true;
    void hashMessageKey(message.id).then(async (hash) => {
      const cached = await getTranscript(hash);
      if (!active) return;
      setMessageHash(hash);
      setRecord(cached);
      setPhase(cached ? "success" : "idle");
    });
    return () => {
      active = false;
      captureRef.current?.abort();
      if (jobRef.current) {
        transcriptionClient.cancel(jobRef.current);
        transcriptionClient.release(jobRef.current);
      }
    };
  }, [message.id]);

  useEffect(() => {
    const onStorageChanged = (
      changes: Record<string, unknown>,
      areaName: string,
    ) => {
      if (areaName !== "local" || jobRef.current) return;
      if (GROQ_SETTINGS_STORAGE_KEY in changes) {
        setPhase((current) => (current === "setup" ? "idle" : current));
      }
      if (!(FORMATTING_SETTINGS_STORAGE_KEY in changes)) return;
      setRecord(null);
      setCacheWarning("");
      setExpanded(false);
      setPhase("idle");
    };
    browser.storage.onChanged.addListener(onStorageChanged);
    return () => browser.storage.onChanged.removeListener(onStorageChanged);
  }, []);

  const finishClose = () => {
    if (wantsOpen) return;
    setShellVisible(false);
    panelHost.hidden = true;
    panelHost.style.pointerEvents = "none";
  };

  const requestTranscription = async () => {
    if (!messageHash) return;
    if (!(await getGroqSettings())) {
      setPhase("setup");
      return;
    }
    if (!(await hasSeenCaptureNotice())) {
      setPhase("notice");
      return;
    }
    await beginTranscription();
  };

  const beginTranscription = async () => {
    captureRef.current?.abort();
    const captureController = new AbortController();
    captureRef.current = captureController;
    cancelledRef.current = false;
    setError("");
    setCacheWarning("");
    setPhase("capturing");
    try {
      const audio = await captureVoiceAudio(
        message.transportButton,
        captureController.signal,
      );
      if (cancelledRef.current || captureController.signal.aborted) return;
      const jobId = transcriptionClient.transcribe(audio, {
        onMessage: handleHostMessage,
      });
      jobRef.current = jobId;
      setPhase("queued");
    } catch (caught) {
      if (captureController.signal.aborted) return;
      setError(
        caught instanceof Error
          ? caught.message
          : "No se ha podido iniciar la transcripción.",
      );
      setPhase("error");
    } finally {
      if (captureRef.current === captureController) captureRef.current = null;
    }
  };

  const handleHostMessage = (hostMessage: TranscriptionEvent) => {
    if (hostMessage.type === "job.queued") setPhase("queued");
    if (hostMessage.type === "job.progress") {
      setStage(hostMessage.stage);
      setPhase("working");
    }
    if (hostMessage.type === "job.complete") {
      setRecord(transientRecord(messageHash, hostMessage.result));
      setExpanded(true);
      setPhase("success");
      void putTranscript(messageHash, hostMessage.result)
        .then((saved) => {
          setRecord(saved);
          setCacheWarning("");
        })
        .catch(() => {
          setCacheWarning(
            "La transcripción está disponible, pero no se ha podido guardar en la caché.",
          );
        });
      finishJob(hostMessage.jobId);
    }
    if (hostMessage.type === "job.error") {
      setError(hostMessage.message);
      setPhase("error");
      finishJob(hostMessage.jobId);
    }
    if (hostMessage.type === "job.cancelled") {
      setPhase(record ? "success" : "idle");
      finishJob(hostMessage.jobId);
    }
  };

  const finishJob = (jobId: string) => {
    transcriptionClient.release(jobId);
    if (jobRef.current === jobId) jobRef.current = null;
  };

  const cancel = () => {
    cancelledRef.current = true;
    captureRef.current?.abort();
    if (jobRef.current) {
      const jobId = jobRef.current;
      transcriptionClient.cancel(jobId);
      finishJob(jobId);
    }
    setExpanded(false);
    setPhase(record ? "success" : "idle");
  };

  const acceptNotice = async () => {
    await markCaptureNoticeSeen();
    await beginTranscription();
  };

  const openSettings = async () => {
    try {
      await browser.runtime.sendMessage({ type: "wat.open-popup" });
    } catch {
      window.open(browser.runtime.getURL("/popup.html"), "_blank", "noopener");
    }
  };

  const copy = async () => {
    if (!record) return;
    await navigator.clipboard.writeText(record.text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1_400);
  };

  if (phase === "loading") return null;

  const showTrigger =
    !shellVisible &&
    (phase === "idle" || (phase === "success" && Boolean(record) && !expanded));

  return (
    <>
      {showTrigger && (
        <button
          className={`trigger icon-only${phase === "success" ? " ready" : ""}`}
          type="button"
          onClick={(event) => {
            if (!isTrustedUserAction(event)) return;
            if (phase === "idle") void requestTranscription();
            else setExpanded(true);
          }}
          aria-label={phase === "idle" ? "Transcribir" : "Ver transcripción"}
          title={phase === "idle" ? "Transcribir" : "Ver transcripción"}
        >
          {phase === "idle" ? (
            <BotMessageSquare {...triggerIconProps} />
          ) : (
            <AlignLeft {...triggerIconProps} />
          )}
        </button>
      )}

      {shellVisible &&
        renderedView &&
        createPortal(
          <AnimatedPanelShell
            open={shellOpen}
            contentKey={renderedView}
            onClosed={finishClose}
          >
            <section
              className={`panel${renderedView === "transcript" ? " transcript-panel" : ""}`}
              aria-live="polite"
            >
              <div className="panel-body" key={renderedView}>
                {renderedView === "setup" && (
                  <>
                    <div className="panel-title">
                      <KeyRound {...iconProps} />
                      Configura Groq para empezar
                    </div>
                    <ol className="setup-steps">
                      <li>
                        <span>1</span>
                        <div>
                          <strong>Crea una API key de Groq</strong>
                          <small>Solo te llevará un minuto.</small>
                        </div>
                      </li>
                      <li>
                        <span>2</span>
                        <div>
                          <strong>Pega la clave en Transcritor</strong>
                          <small>Solo se guarda en esta extensión.</small>
                        </div>
                      </li>
                    </ol>
                    <div className="actions setup-actions">
                      <a
                        className="quiet action-link"
                        href="https://console.groq.com/keys"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Crear clave
                        <ExternalLink
                          size={12}
                          strokeWidth={1.8}
                          aria-hidden="true"
                        />
                      </a>
                      <button
                        className="primary"
                        type="button"
                        onClick={(event) => {
                          if (isTrustedUserAction(event)) void openSettings();
                        }}
                      >
                        Configurar extensión
                      </button>
                    </div>
                  </>
                )}

                {renderedView === "notice" && (
                  <>
                    <div className="panel-title">
                      <Info {...iconProps} />
                      Antes de la primera transcripción
                    </div>
                    <p className="notice-copy">
                      El audio se enviará directamente a Groq. Para acceder a
                      él, la extensión activa el mensaje durante un instante;
                      WhatsApp podría marcarlo como reproducido, pero el sonido
                      se bloquea.
                    </p>
                    <div className="actions">
                      <button
                        className="quiet"
                        type="button"
                        onClick={() => setPhase("idle")}
                      >
                        Ahora no
                      </button>
                      <button
                        className="primary"
                        type="button"
                        onClick={(event) => {
                          if (isTrustedUserAction(event)) void acceptNotice();
                        }}
                      >
                        Continuar
                      </button>
                    </div>
                  </>
                )}

                {renderedView === "status" && (
                  <div className="status-row">
                    <span className="spinner" aria-hidden="true" />
                    <div className="status-copy">
                      <strong>{statusLabel(phase, stage)}</strong>
                    </div>
                    <button
                      className="icon-button"
                      type="button"
                      onClick={cancel}
                      aria-label="Cancelar"
                    >
                      <X {...iconProps} />
                    </button>
                  </div>
                )}

                {renderedView === "error" && (
                  <>
                    <div className="panel-title error-title">
                      <TriangleAlert {...iconProps} />
                      No se ha podido transcribir
                    </div>
                    <p className="error-copy">{error}</p>
                    <div className="actions">
                      <button
                        className="quiet"
                        type="button"
                        onClick={() => setPhase(record ? "success" : "idle")}
                      >
                        Cerrar
                      </button>
                      <button
                        className="primary"
                        type="button"
                        onClick={(event) => {
                          if (isTrustedUserAction(event)) {
                            void beginTranscription();
                          }
                        }}
                      >
                        Volver a intentarlo
                      </button>
                    </div>
                  </>
                )}

                {renderedView === "transcript" && record && (
                  <>
                    <div className="transcript-head">
                      <div className="panel-title">
                        <AlignLeft {...iconProps} />
                        Transcripción
                      </div>
                      <button
                        className="icon-button"
                        type="button"
                        onClick={() => setExpanded(false)}
                        aria-label="Cerrar transcripción"
                      >
                        <X {...iconProps} />
                      </button>
                    </div>
                    <p className="transcript">{record.text}</p>
                    {cacheWarning && (
                      <p className="cache-warning">{cacheWarning}</p>
                    )}
                    <div className="transcript-foot">
                      <div className="inline-actions">
                        <button
                          className="icon-button"
                          type="button"
                          onClick={() => void copy()}
                          aria-label={copied ? "Copiado" : "Copiar"}
                          title={copied ? "Copiado" : "Copiar"}
                        >
                          {copied ? (
                            <Check {...iconProps} />
                          ) : (
                            <Copy {...iconProps} />
                          )}
                        </button>
                        <button
                          className="icon-button"
                          type="button"
                          onClick={(event) => {
                            if (isTrustedUserAction(event)) {
                              void beginTranscription();
                            }
                          }}
                          aria-label="Rehacer"
                          title="Rehacer"
                        >
                          <RefreshCw {...iconProps} />
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </section>
          </AnimatedPanelShell>,
          panelTarget,
        )}
    </>
  );
}

function resolvePanelView(
  phase: Phase,
  expanded: boolean,
  record: TranscriptRecord | null,
): PanelView | null {
  if (phase === "setup") return "setup";
  if (phase === "notice") return "notice";
  if (phase === "capturing" || phase === "queued" || phase === "working") {
    return "status";
  }
  if (phase === "error") return "error";
  if (phase === "success" && record && expanded) return "transcript";
  return null;
}

function statusLabel(phase: Phase, stage: ProgressStage) {
  if (stage === "formatting" && phase === "working")
    return "Aplicando formato…";
  return "Transcribiendo…";
}

export function isTrustedUserAction(event: {
  nativeEvent: Pick<Event, "isTrusted">;
}): boolean {
  return event.nativeEvent.isTrusted;
}

function transientRecord(
  messageKeyHash: string,
  result: TranscriptionResult,
): TranscriptRecord {
  const now = Date.now();
  return {
    ...result,
    schemaVersion: 2,
    messageKeyHash,
    createdAt: now,
    updatedAt: now,
    lastAccessedAt: now,
  };
}
