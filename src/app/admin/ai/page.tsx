"use client";

import { useEffect, useState } from "react";
import { Plug, Save } from "lucide-react";
import {
  CARD_CLASS,
  Feedback,
  INPUT_CLASS,
  LABEL_CLASS,
  PRIMARY_BTN,
  SECONDARY_BTN,
  SecretInput,
  readError,
  type PublicSettings,
} from "@/components/admin/ui";

const PRESETS = [
  { name: "OpenAI", url: "https://api.openai.com/v1", defaultModel: "gpt-4o-mini" },
  { name: "Groq Cloud", url: "https://api.groq.com/openai/v1", defaultModel: "llama-3.3-70b-versatile" },
  { name: "OpenRouter", url: "https://openrouter.ai/api/v1", defaultModel: "openai/gpt-4o-mini" },
  { name: "DeepSeek", url: "https://api.deepseek.com/v1", defaultModel: "deepseek-chat" },
  { name: "Ollama (Lokal)", url: "http://localhost:11434/v1", defaultModel: "llama3" },
];

type Notice = { success: boolean; text: string } | null;

export default function AdminAiPage() {
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [temperature, setTemperature] = useState(0.6);
  const [maxTokens, setMaxTokens] = useState("600");
  const [prompt, setPrompt] = useState("");
  const [notice, setNotice] = useState<Notice>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  const apply = (data: PublicSettings) => {
    setSettings(data);
    setBaseUrl(data.aiProviderBaseUrl);
    setModel(data.aiModelName);
    setTemperature(data.aiTemperature);
    setMaxTokens(String(data.aiMaxTokens));
    setPrompt(data.defaultSystemPrompt);
  };

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/admin/settings", { cache: "no-store" });
        if (!res.ok) {
          setNotice({ success: false, text: await readError(res, "Gagal memuat pengaturan.") });
          return;
        }
        apply(await res.json());
      } catch {
        setNotice({ success: false, text: "Gagal memuat pengaturan." });
      }
    })();
  }, []);

  const matchedPreset = PRESETS.find((p) => p.url === baseUrl)?.name ?? "";

  const handlePreset = (name: string) => {
    const preset = PRESETS.find((p) => p.name === name);
    if (!preset) return;
    setBaseUrl(preset.url);
    setModel(preset.defaultModel);
  };

  const handleTest = async () => {
    setTesting(true);
    setNotice(null);
    try {
      const body: Record<string, string> = { aiProviderBaseUrl: baseUrl, aiModelName: model };
      if (apiKey.trim()) body.aiApiKey = apiKey.trim();
      const res = await fetch("/api/admin/ai/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (data?.ok) {
        setNotice({ success: true, text: data.message || "Koneksi berhasil." });
      } else {
        setNotice({ success: false, text: data?.error || "Tes koneksi gagal." });
      }
    } catch {
      setNotice({ success: false, text: "Tes koneksi gagal." });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const body: Record<string, string | number> = {
        aiProviderBaseUrl: baseUrl,
        aiModelName: model,
        aiTemperature: temperature,
        aiMaxTokens: maxTokens,
        defaultSystemPrompt: prompt,
      };
      // Blank secret = keep the stored key; never send the masked placeholder.
      if (apiKey.trim()) body.aiApiKey = apiKey.trim();
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setNotice({ success: false, text: await readError(res, "Gagal menyimpan pengaturan.") });
        return;
      }
      apply(await res.json());
      setApiKey("");
      setNotice({ success: true, text: "Pengaturan AI berhasil disimpan." });
    } catch {
      setNotice({ success: false, text: "Gagal menyimpan pengaturan." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className={`${CARD_CLASS} space-y-3`}>
        <div className="text-[14px] font-semibold">Provider LLM</div>
        <div>
          <label className={LABEL_CLASS} htmlFor="ai-preset">Preset provider</label>
          <select
            id="ai-preset"
            value={matchedPreset}
            onChange={(e) => handlePreset(e.target.value)}
            className={INPUT_CLASS}
          >
            <option value="">Kustom</option>
            {PRESETS.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={LABEL_CLASS} htmlFor="ai-base">Base URL</label>
          <input
            id="ai-base"
            type="url"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            className={INPUT_CLASS}
            placeholder="https://api.openai.com/v1"
          />
          <p className="text-[11.5px] text-[#999999] mt-1">
            Base URL dan model menampilkan nilai yang sedang berlaku. Kosongkan lalu simpan untuk
            kembali ke default (OpenAI, gpt-4o-mini).
          </p>
        </div>
        <div>
          <label className={LABEL_CLASS}>API key</label>
          <SecretInput
            value={apiKey}
            onChange={setApiKey}
            masked={settings?.aiApiKey ?? null}
            hasValue={!!settings?.hasAiApiKey}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLASS} htmlFor="ai-model">Model</label>
            <input
              id="ai-model"
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="ai-tokens">Max tokens (50-4000)</label>
            <input
              id="ai-tokens"
              type="number"
              min={50}
              max={4000}
              value={maxTokens}
              onChange={(e) => setMaxTokens(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
        </div>
        <div>
          <label className={LABEL_CLASS} htmlFor="ai-temp">
            Temperature: {temperature.toFixed(1)}
          </label>
          <input
            id="ai-temp"
            type="range"
            min={0}
            max={2}
            step={0.1}
            value={temperature}
            onChange={(e) => setTemperature(parseFloat(e.target.value))}
            className="w-full accent-[#0066ff]"
          />
        </div>
        <div className="flex justify-end">
          <button type="button" onClick={handleTest} disabled={testing} className={SECONDARY_BTN}>
            <Plug className="w-4 h-4" />
            {testing ? "Menguji…" : "Tes Koneksi"}
          </button>
        </div>
      </div>

      <div className={`${CARD_CLASS} space-y-3`}>
        <div>
          <label className="text-[14px] font-semibold block" htmlFor="ai-prompt">
            Prompt default untuk bisnis baru
          </label>
          <p className="text-[12px] text-[#666666] mt-0.5">
            Dipakai sebagai persona awal saat akun bisnis baru dibuat. Kosongkan lalu simpan untuk
            kembali ke prompt bawaan.
          </p>
        </div>
        <textarea
          id="ai-prompt"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={10}
          className={`${INPUT_CLASS} resize-y`}
        />
      </div>

      {notice && <Feedback success={notice.success} text={notice.text} />}
      <div className="flex justify-end">
        <button type="submit" disabled={saving || !settings} className={PRIMARY_BTN}>
          <Save className="w-4 h-4" />
          {saving ? "Menyimpan…" : "Simpan"}
        </button>
      </div>
    </form>
  );
}
