import {
  Eye,
  EyeOff,
  ExternalLink,
  KeyRound,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { browser } from "wxt/browser";
import {
  DEFAULT_FORMATTING_SETTINGS,
  formattingSettingsKey,
  type FormattingSettings,
  type FormattingTone,
} from "../../src/formatting/settings";
import type {
  GroqConfigurationResponse,
  GroqStatus,
} from "../../src/providers/types";
import {
  cacheStats,
  clearTranscriptCache,
} from "../../src/storage/transcripts";
import {
  getFormattingSettings,
  saveFormattingSettings,
} from "../../src/storage/formattingSettings";
import appIcon from "../../assets/icon.png";

type Health = "checking" | "ready" | "unavailable" | "unconfigured";

const iconSm = { "aria-hidden": true, size: 14, strokeWidth: 1.75 } as const;

const CHROME_WEB_STORE_URL =
  "https://chromewebstore.google.com/detail/transcri%C3%A7%C3%A3o-de-%C3%A1udios-do/dnfdcckllipjhijlddogocihdabnbblp";
const GITHUB_URL =
  "https://github.com/juanjesuselektra/whatsapp-audio-transcriber";

export function App() {
  const [health, setHealth] = useState<Health>("checking");
  const [loaded, setLoaded] = useState(false);
  const [detail, setDetail] = useState("Comprobando la conexión con Groq…");
  const [editing, setEditing] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [count, setCount] = useState(0);
  const [bytes, setBytes] = useState(0);
  const [formatting, setFormatting] = useState<FormattingSettings>(
    DEFAULT_FORMATTING_SETTINGS,
  );
  const [formattingLoaded, setFormattingLoaded] = useState(false);
  const [operationError, setOperationError] = useState("");

  const applyStatus = (status: GroqStatus) => {
    setLoaded(true);
    setDetail(status.message);
    setHealth(
      status.healthy
        ? "ready"
        : status.configured
          ? "unavailable"
          : "unconfigured",
    );
    if (!status.configured) setEditing(true);
  };

  const refresh = useCallback(async () => {
    setHealth("checking");
    setOperationError("");
    const [statusResult, statsResult, formattingResult] =
      await Promise.allSettled([
        browser.runtime.sendMessage<{ type: "wat.groq.status" }, GroqStatus>({
          type: "wat.groq.status",
        }),
        cacheStats(),
        getFormattingSettings(),
      ]);
    if (statsResult.status === "fulfilled") {
      setCount(statsResult.value.count);
      setBytes(statsResult.value.bytes);
    }
    if (formattingResult.status === "fulfilled") {
      setFormatting(formattingResult.value);
    }
    setFormattingLoaded(true);
    if (statusResult.status === "fulfilled") {
      applyStatus(statusResult.value);
    } else {
      setLoaded(true);
      setHealth("unavailable");
      setDetail(
        "No se ha podido consultar el proceso en segundo plano de la extensión.",
      );
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const saveKey = async (event: React.FormEvent) => {
    event.preventDefault();
    if (apiKey.trim().length < 20) {
      setFormError("Introduce una API key válida de Groq.");
      return;
    }
    setSaving(true);
    setFormError("");
    try {
      const response = await browser.runtime.sendMessage<
        { type: "wat.groq.save-key"; apiKey: string },
        GroqConfigurationResponse
      >({
        type: "wat.groq.save-key",
        apiKey: apiKey.trim(),
      });
      if (!response.saved) {
        setFormError(response.message);
        return;
      }
      setApiKey("");
      setEditing(false);
      applyStatus(response);
    } catch {
      setFormError("No se ha podido guardar la clave. Inténtalo de nuevo.");
    } finally {
      setSaving(false);
    }
  };

  const removeKey = async () => {
    if (
      !window.confirm(
        "¿Quieres eliminar la API key guardada en esta extensión?",
      )
    )
      return;
    setOperationError("");
    try {
      const response = await browser.runtime.sendMessage<
        { type: "wat.groq.remove-key" },
        GroqStatus
      >({ type: "wat.groq.remove-key" });
      setApiKey("");
      setEditing(true);
      applyStatus(response);
    } catch {
      setOperationError("No se ha podido eliminar la API key.");
    }
  };

  const clearCache = async () => {
    if (!window.confirm("¿Quieres borrar todas las transcripciones guardadas?"))
      return;
    setOperationError("");
    try {
      await clearTranscriptCache();
      setCount(0);
      setBytes(0);
    } catch {
      setOperationError(
        "No se han podido borrar las transcripciones guardadas.",
      );
    }
  };

  const updateFormatting = (change: Partial<FormattingSettings>) => {
    const next = { ...formatting, ...change };
    setFormatting(next);
    setOperationError("");
    void saveFormattingSettings(next).catch(() => {
      setFormatting((current) =>
        formattingSettingsKey(current) === formattingSettingsKey(next)
          ? formatting
          : current,
      );
      setOperationError("No se han podido guardar las opciones de formato.");
    });
  };

  return (
    <main>
      <div className="atmosphere" aria-hidden="true" />

      <header
        className="reveal"
        style={{ "--d": "0ms" } as React.CSSProperties}
      >
        <img className="mark" src={appIcon} alt="" width={40} height={40} />
        <div className="brand">
          <p className="eyebrow">WhatsApp</p>
          <h1>Transcritor</h1>
        </div>
      </header>

      <section
        className={`status-card reveal ${health}`}
        style={{ "--d": "60ms" } as React.CSSProperties}
      >
        <div className={`status-dot ${health}`} />
        <div className="status-copy">
          <strong>{healthTitle(health)}</strong>
          {health !== "ready" && <span>{detail}</span>}
        </div>
        <button
          type="button"
          className="icon-action"
          onClick={() => void refresh()}
          aria-label="Comprobar de nuevo"
          title="Comprobar de nuevo"
        >
          <RefreshCw
            {...iconSm}
            className={health === "checking" ? "spin" : undefined}
          />
        </button>
      </section>

      <section
        className="pipeline reveal"
        aria-label="Flujo de transcripción"
        style={{ "--d": "110ms" } as React.CSSProperties}
      >
        <div className="pipeline-step">
          <span className="step-index">1</span>
          <div>
            <strong>Transcribir</strong>
            <small>Whisper Large v3 Turbo</small>
          </div>
        </div>
        <div className="pipeline-rail" aria-hidden="true" />
        <div className="pipeline-step">
          <span className="step-index">2</span>
          <div>
            <strong>Aplicar formato</strong>
            <small>GPT-OSS 20B</small>
          </div>
        </div>
      </section>

      <section
        className="formatting-card reveal"
        aria-labelledby="formatting-title"
        style={{ "--d": "150ms" } as React.CSSProperties}
      >
        <div className="formatting-heading">
          <h2 id="formatting-title">Formato</h2>
        </div>

        {!formattingLoaded ? (
          <div className="formatting-loading" aria-label="Cargando opciones">
            <span />
            <span />
            <span />
          </div>
        ) : (
          <>
            <div className="tone-block">
              <div className="setting-label">
                <strong>Tono</strong>
                <span>{toneDescription(formatting.tone)}</span>
              </div>
              <div
                className="tone-selector"
                role="radiogroup"
                aria-label="Tono"
              >
                {(["colloquial", "natural", "formal"] as const).map((tone) => (
                  <button
                    key={tone}
                    type="button"
                    role="radio"
                    aria-checked={formatting.tone === tone}
                    className={
                      formatting.tone === tone ? "selected" : undefined
                    }
                    onClick={() => updateFormatting({ tone })}
                  >
                    {toneLabel(tone)}
                  </button>
                ))}
              </div>
            </div>

            <div className="formatting-options">
              <FormattingToggle
                label="Párrafos"
                detail="Separa las ideas en bloques breves"
                checked={formatting.addParagraphs}
                onChange={(addParagraphs) =>
                  updateFormatting({ addParagraphs })
                }
              />
              <FormattingToggle
                label="Fechas"
                detail="Da formato DD/MM"
                checked={formatting.formatDates}
                onChange={(formatDates) => updateFormatting({ formatDates })}
              />
              <FormattingToggle
                label="Horas"
                detail="Da formato HH:MM"
                checked={formatting.formatTimes}
                onChange={(formatTimes) => updateFormatting({ formatTimes })}
              />
              <FormattingToggle
                label="Listas"
                detail="Crea viñetas al enumerar elementos"
                checked={formatting.formatLists}
                onChange={(formatLists) => updateFormatting({ formatLists })}
              />
            </div>
          </>
        )}
      </section>

      <section
        className="reveal"
        style={{ "--d": "210ms" } as React.CSSProperties}
      >
        {!loaded ? (
          <div className="key-loading" aria-label="Cargando configuración">
            <span />
            <span />
          </div>
        ) : editing ? (
          <form className="key-form" onSubmit={(event) => void saveKey(event)}>
            <div className="form-heading">
              <div className="form-title">
                <KeyRound {...iconSm} />
                <div>
                  <strong>API key de Groq</strong>
                  <span>
                    Guardada solo en el almacenamiento de la extensión.
                  </span>
                </div>
              </div>
              <a
                href="https://console.groq.com/keys"
                target="_blank"
                rel="noreferrer"
                className="text-link"
              >
                Crear
                <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />
              </a>
            </div>
            <label>
              <span className="sr-only">API key de Groq</span>
              <input
                type={showKey ? "text" : "password"}
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder="gsk_…"
                spellCheck={false}
                autoComplete="off"
                autoFocus
              />
              <button
                type="button"
                className="icon-action inset"
                onClick={() => setShowKey((value) => !value)}
                aria-label={showKey ? "Ocultar API key" : "Mostrar API key"}
                title={showKey ? "Ocultar" : "Mostrar"}
              >
                {showKey ? <EyeOff {...iconSm} /> : <Eye {...iconSm} />}
              </button>
            </label>
            {formError && <p className="form-error">{formError}</p>}
            <div className="form-actions">
              {health !== "unconfigured" && (
                <button
                  className="ghost"
                  type="button"
                  onClick={() => setEditing(false)}
                >
                  Cancelar
                </button>
              )}
              <button className="primary" type="submit" disabled={saving}>
                {saving ? "Probando…" : "Guardar y probar"}
              </button>
            </div>
          </form>
        ) : (
          <div className="key-row">
            <div className="key-meta">
              <KeyRound {...iconSm} />
              <span>Clave configurada</span>
            </div>
            <div className="row-actions">
              <button
                type="button"
                className="text-action"
                onClick={() => setEditing(true)}
              >
                Cambiar
              </button>
              <button
                type="button"
                className="icon-action danger"
                onClick={() => void removeKey()}
                aria-label="Eliminar clave"
                title="Eliminar"
              >
                <Trash2 {...iconSm} />
              </button>
            </div>
          </div>
        )}
      </section>

      <section
        className="cache-row reveal"
        style={{ "--d": "250ms" } as React.CSSProperties}
      >
        <div className="cache-meta">
          <span>Transcripciones guardadas</span>
          <div className="cache-stats">
            <strong>{count}</strong>
            <small>{formatBytes(bytes)}</small>
          </div>
        </div>
        <button
          type="button"
          className="icon-action"
          onClick={() => void clearCache()}
          disabled={!count}
          aria-label="Eliminar transcripciones"
          title="Eliminar"
        >
          <Trash2 {...iconSm} />
        </button>
      </section>

      {operationError && (
        <p className="operation-error" role="alert">
          {operationError}
        </p>
      )}

      <footer
        className="reveal"
        style={{ "--d": "300ms" } as React.CSSProperties}
      >
        <nav aria-label="Enlaces del proyecto">
          <a href={CHROME_WEB_STORE_URL} target="_blank" rel="noreferrer">
            Chrome Web Store
          </a>
          <span aria-hidden="true">·</span>
          <a href={GITHUB_URL} target="_blank" rel="noreferrer">
            GitHub
          </a>
          <span aria-hidden="true">·</span>
          <a
            href={`${GITHUB_URL}/blob/main/PRIVACY.md`}
            target="_blank"
            rel="noreferrer"
          >
            Privacidad
          </a>
        </nav>
        <span>v{browser.runtime.getManifest().version}</span>
      </footer>
    </main>
  );
}

function FormattingToggle({
  label,
  detail,
  checked,
  onChange,
}: {
  label: string;
  detail: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className="formatting-option"
      onClick={() => onChange(!checked)}
    >
      <span className="option-copy">
        <strong>{label}</strong>
        <small>{detail}</small>
      </span>
      <span className="toggle-track" aria-hidden="true">
        <span />
      </span>
    </button>
  );
}

function healthTitle(health: Health) {
  if (health === "ready") return "Listo";
  if (health === "checking") return "Comprobando…";
  if (health === "unconfigured") return "Configura la clave";
  return "No disponible";
}

function toneLabel(tone: FormattingTone) {
  if (tone === "colloquial") return "Coloquial";
  if (tone === "formal") return "Formal";
  return "Natural";
}

function toneDescription(tone: FormattingTone) {
  if (tone === "colloquial")
    return "Conserva las expresiones coloquiales y el tono informal";
  if (tone === "formal") return "Redacta un texto más cuidado";
  return "Elimina muletillas y mantiene un tono cercano";
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
