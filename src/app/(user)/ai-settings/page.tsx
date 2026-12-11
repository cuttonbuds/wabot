"use client";

import { useState, useEffect, useRef } from "react";
import {
  Save,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Send,
  Upload,
  FileCheck,
  FileUp,
} from "lucide-react";
import HandoffNotifyCard from "@/components/HandoffNotifyCard";

const INPUT_CLASS =
  "w-full px-3 py-2 text-[13px] bg-[#f6f6f7] border border-[#e8e8eb] rounded-[10px] text-[#1b1b20] focus:outline-none focus:border-[#0066ff]";
const LABEL_CLASS = "text-[12px] font-medium text-[#666666] block mb-1";

const CATEGORY_OPTIONS = [
  { value: "Paket_Bimbel", label: "Paket / Produk" },
  { value: "Biaya", label: "Biaya & Nomor Rekening" },
  { value: "FAQ", label: "Tanya Jawab (FAQ)" },
  { value: "Beasiswa", label: "Promo, Diskon & Beasiswa" },
];

function Feedback({
  success,
  title,
  detail,
}: {
  success: boolean;
  title?: string;
  detail?: string;
}) {
  return (
    <div
      className={`p-3 rounded-[12px] border text-[12px] flex items-start gap-2 ${
        success
          ? "bg-emerald-50 text-emerald-800 border-emerald-200"
          : "bg-rose-50 text-rose-800 border-rose-200"
      }`}
    >
      {success ? (
        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
      ) : (
        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
      )}
      <div className="min-w-0">
        <div className="font-medium text-[13px]">{title}</div>
        {detail && <div className="mt-0.5">{detail}</div>}
      </div>
    </div>
  );
}

function CategorySelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={INPUT_CLASS}>
      {CATEGORY_OPTIONS.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function SkeletonBlock({ className = "" }: { className?: string }) {
  return <div className={`rounded-[8px] bg-[#f6f6f7] animate-pulse ${className}`} />;
}

export default function AiSettingsPage() {
  const [systemPrompt, setSystemPrompt] = useState("");
  const [aiReady, setAiReady] = useState(true);

  const [documents, setDocuments] = useState<any[]>([]);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

  // Test Playground State
  const [testQuestion, setTestQuestion] = useState("Berapa harga paket yang tersedia dan apakah ada promo?");
  const [testingAiChat, setTestingAiChat] = useState(false);
  const [testResult, setTestResult] = useState<any>(null);

  // Document Creation & Upload State
  const [docTab, setDocTab] = useState<"upload" | "manual">("upload");
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState("Paket_Bimbel");
  const [newContent, setNewContent] = useState("");
  const [addingDoc, setAddingDoc] = useState(false);

  // File Upload State
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState<{
    success?: boolean;
    message?: string;
    wordCount?: number;
    error?: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchConfig = async () => {
    try {
      const res = await fetch("/api/ai/config");
      if (res.ok) {
        const data = await res.json();
        setSystemPrompt(data.systemPrompt ?? "");
        setAiReady(data.aiReady !== false);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingConfig(false);
    }
  };

  const fetchDocuments = async () => {
    try {
      const res = await fetch("/api/ai/knowledge");
      if (res.ok) {
        const data = await res.json();
        setDocuments(data.documents);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingDocs(false);
    }
  };

  useEffect(() => {
    fetchConfig();
    fetchDocuments();
  }, []);

  // Handle Test AI Response Sandbox
  const handleTestChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testQuestion.trim()) return;

    setTestingAiChat(true);
    setTestResult(null);

    try {
      const res = await fetch("/api/ai/test-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: testQuestion }),
      });

      if (res.ok) {
        const data = await res.json();
        setTestResult(data.result);
      }
    } catch (err: any) {
      console.error(err);
    } finally {
      setTestingAiChat(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await fetch("/api/ai/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ systemPrompt }),
      });
      if (res.ok) {
        setSavedSuccess(true);
        setTimeout(() => setSavedSuccess(false), 3000);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setSavingConfig(false);
    }
  };

  // Handle File Selection
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
      setUploadFeedback(null);
      // If title is empty, prefill with file name
      if (!newTitle.trim()) {
        const cleanName = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, " ");
        setNewTitle(cleanName);
      }
    }
  };

  // Handle File Upload
  const handleUploadFileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;

    setUploadingFile(true);
    setUploadFeedback(null);

    const formData = new FormData();
    formData.append("file", selectedFile);
    formData.append("title", newTitle.trim());
    formData.append("category", newCategory);

    try {
      const res = await fetch("/api/ai/knowledge/upload", {
        method: "POST",
        body: formData,
      });

      const data = await res.json();

      if (res.ok && data.success) {
        setUploadFeedback({
          success: true,
          message: `Dokumen "${data.document.title}" berhasil diekstrak!`,
          wordCount: data.wordCount,
        });
        setSelectedFile(null);
        setNewTitle("");
        if (fileInputRef.current) fileInputRef.current.value = "";
        fetchDocuments();
      } else {
        setUploadFeedback({
          success: false,
          error: data.error || "Gagal mengunggah dan mengekstrak file.",
        });
      }
    } catch (err: any) {
      setUploadFeedback({
        success: false,
        error: err.message || "Terjadi kesalahan jaringan saat mengunggah file.",
      });
    } finally {
      setUploadingFile(false);
    }
  };

  // Handle Manual Document Submission
  const handleAddManualDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) return;

    setAddingDoc(true);
    try {
      const res = await fetch("/api/ai/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle.trim(),
          category: newCategory,
          content: newContent.trim(),
        }),
      });
      if (res.ok) {
        setNewTitle("");
        setNewContent("");
        fetchDocuments();
      }
    } catch (e) {
      console.error(e);
    } finally {
      setAddingDoc(false);
    }
  };

  const handleDeleteDoc = async (id: number) => {
    if (!confirm("Hapus dokumen materi ini?")) return;
    try {
      const res = await fetch(`/api/ai/knowledge?id=${id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        fetchDocuments();
      }
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className="space-y-5">
      {savedSuccess && (
        <div className="p-3 rounded-[12px] bg-emerald-50 border border-emerald-200 text-emerald-800 text-[13px] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Persona bot tersimpan.</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
        {/* Left Col: Persona Bot & Sandbox */}
        <div className="space-y-4 sm:space-y-5">
          <form onSubmit={handleSaveConfig} className="card-rounded p-4 sm:p-5 space-y-4">
            <div className="pb-3 border-b border-[#f0f0f3]">
              <h2 className="text-[15px] font-semibold text-[#1b1b20]">Persona Bot</h2>
              <p className="text-[12px] text-[#666666]">Atur gaya bicara dan peran bot untuk bisnis Anda</p>
            </div>

            {!aiReady && (
              <div className="p-3 rounded-[12px] bg-amber-50 border border-amber-200 text-amber-900 text-[12px] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>AI belum dikonfigurasi admin; bot memakai balasan cadangan.</span>
              </div>
            )}

            {loadingConfig ? (
              <div className="space-y-4">
                <SkeletonBlock className="h-32" />
                <SkeletonBlock className="h-10" />
              </div>
            ) : (
              <>
                <div>
                  <label className={LABEL_CLASS}>System prompt (persona konsultan)</label>
                  <textarea
                    rows={6}
                    value={systemPrompt}
                    onChange={(e) => setSystemPrompt(e.target.value)}
                    className={`${INPUT_CLASS} font-mono !text-[12px] leading-relaxed`}
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingConfig}
                  className="btn-primary w-full !py-2 !text-[13px]"
                >
                  <Save className="w-4 h-4" />
                  <span>{savingConfig ? "Menyimpan…" : "Simpan Persona"}</span>
                </button>
              </>
            )}
          </form>

          <HandoffNotifyCard />

          {/* RAG Sandbox */}
          <section className="card-rounded p-4 sm:p-5 space-y-3">
            <div className="pb-3 border-b border-[#f0f0f3]">
              <h2 className="text-[15px] font-semibold text-[#1b1b20]">Uji Respon AI</h2>
              <p className="text-[12px] text-[#666666]">Simulasikan pertanyaan pelanggan dengan knowledge base aktif</p>
            </div>

            <form onSubmit={handleTestChat} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={testQuestion}
                onChange={(e) => setTestQuestion(e.target.value)}
                placeholder="Contoh: Berapa harga paketnya dan bagaimana cara daftarnya?"
                className={`${INPUT_CLASS} flex-1`}
              />
              <button
                type="submit"
                disabled={testingAiChat || !testQuestion.trim()}
                className="btn-primary !py-2 !px-3 !text-[13px] shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{testingAiChat ? "Menguji…" : "Kirim"}</span>
              </button>
            </form>

            {testingAiChat && (
              <div className="space-y-2">
                <SkeletonBlock className="h-4 w-1/2" />
                <SkeletonBlock className="h-16" />
              </div>
            )}

            {testResult && (
              <div className="p-3 rounded-[12px] bg-[#f6f6f7] border border-[#e8e8eb] space-y-2 text-[13px]">
                <div className="flex items-center justify-between gap-2 text-[12px] pb-2 border-b border-[#e8e8eb]">
                  <span />
                  <span className="badge-pill bg-emerald-50 text-emerald-800 border border-emerald-200 shrink-0">
                    {testResult.structuredOutput?.lead_stage || "CONSULTATION"}
                  </span>
                </div>
                <p className="text-[#1b1b20] whitespace-pre-wrap leading-relaxed">{testResult.replyMessage}</p>
                {testResult.ragSourcesUsed?.length > 0 && (
                  <div className="text-[12px] text-[#666666] pt-1">
                    Sumber RAG: {testResult.ragSourcesUsed.join(", ")}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Right Col: Knowledge Base */}
        <div className="space-y-4 sm:space-y-5">
          <section className="card-rounded p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#f0f0f3]">
              <div>
                <h2 className="text-[15px] font-semibold text-[#1b1b20]">Tambah Materi</h2>
                <p className="text-[12px] text-[#666666]">Unggah PDF/DOCX/TXT atau ketik manual</p>
              </div>

              <div className="flex bg-[#f6f6f7] p-1 rounded-[10px] text-[12px] font-medium shrink-0">
                {(
                  [
                    { key: "upload", label: "Upload File", icon: Upload },
                    { key: "manual", label: "Ketik Manual", icon: Plus },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  const active = docTab === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setDocTab(t.key)}
                      className={`px-3 py-1 rounded-[8px] transition-colors flex items-center gap-1.5 ${
                        active ? "bg-white text-[#0066ff]" : "text-[#666666] hover:text-[#1b1b20]"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {docTab === "upload" ? (
              <form onSubmit={handleUploadFileSubmit} className="space-y-3">
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className={`border border-dashed rounded-[12px] p-6 text-center cursor-pointer transition-colors ${
                    selectedFile
                      ? "border-emerald-400 bg-emerald-50"
                      : "border-[#d4d4d8] bg-[#f6f6f7] hover:border-[#0066ff]"
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.docx,.txt,.md"
                    onChange={handleFileChange}
                    className="hidden"
                  />

                  {selectedFile ? (
                    <div className="space-y-1">
                      <FileCheck className="w-6 h-6 text-emerald-600 mx-auto" />
                      <div className="text-[13px] font-semibold text-[#1b1b20] truncate">{selectedFile.name}</div>
                      <div className="text-[12px] text-[#666666]">
                        {(selectedFile.size / 1024).toFixed(1)} KB · klik untuk mengganti
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <FileUp className="w-6 h-6 text-[#0066ff] mx-auto" />
                      <div className="text-[13px] font-semibold text-[#1b1b20]">Pilih file PDF, DOCX, atau TXT</div>
                      <p className="text-[12px] text-[#666666]">
                        Teks brosur, rincian biaya, atau silabus akan diekstrak ke knowledge base.
                      </p>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={LABEL_CLASS}>Judul dokumen</label>
                    <input
                      type="text"
                      placeholder="Contoh: Brosur Produk 2026"
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>Kategori</label>
                    <CategorySelect value={newCategory} onChange={setNewCategory} />
                  </div>
                </div>

                {uploadFeedback && (
                  <Feedback
                    success={Boolean(uploadFeedback.success)}
                    title={uploadFeedback.success ? uploadFeedback.message : uploadFeedback.error}
                    detail={
                      uploadFeedback.wordCount
                        ? `${uploadFeedback.wordCount} kata dimuat ke knowledge base.`
                        : undefined
                    }
                  />
                )}

                <button
                  type="submit"
                  disabled={uploadingFile || !selectedFile}
                  className="btn-primary w-full !py-2 !text-[13px]"
                >
                  <Upload className="w-4 h-4" />
                  <span>{uploadingFile ? "Mengekstrak dokumen…" : "Ekstrak & Simpan"}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleAddManualDoc} className="space-y-3">
                <div>
                  <label className={LABEL_CLASS}>Judul materi / topik</label>
                  <input
                    type="text"
                    placeholder="Contoh: Paket Premium Gelombang 2"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label className={LABEL_CLASS}>Kategori</label>
                  <CategorySelect value={newCategory} onChange={setNewCategory} />
                </div>

                <div>
                  <label className={LABEL_CLASS}>Rincian konten</label>
                  <textarea
                    rows={4}
                    placeholder="Tuliskan detail fasilitas, harga, jadwal, syarat pendaftaran…"
                    value={newContent}
                    onChange={(e) => setNewContent(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>

                <button
                  type="submit"
                  disabled={addingDoc || !newTitle.trim() || !newContent.trim()}
                  className="btn-primary w-full !py-2 !text-[13px]"
                >
                  <Plus className="w-4 h-4" />
                  <span>{addingDoc ? "Menambahkan…" : "Tambah Dokumen"}</span>
                </button>
              </form>
            )}
          </section>

          {/* Document List */}
          <section className="card-rounded p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#f0f0f3]">
              <h2 className="text-[15px] font-semibold text-[#1b1b20]">Knowledge Base Aktif</h2>
              {!loadingDocs && (
                <span className="text-[12px] text-[#666666] tabular-nums">{documents.length} dokumen</span>
              )}
            </div>

            <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
              {loadingDocs ? (
                [0, 1, 2].map((i) => <SkeletonBlock key={i} className="h-16" />)
              ) : documents.length === 0 ? (
                <p className="text-[13px] text-[#666666] py-6 text-center">Belum ada materi. Tambahkan dokumen di atas.</p>
              ) : (
                documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="p-3 rounded-[12px] border border-[#e8e8eb] flex items-start justify-between gap-3 hover:bg-[#f6f6f7]/60 transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="badge-pill bg-[#ebf3ff] text-[#0066ff] shrink-0">
                          {CATEGORY_OPTIONS.find((o) => o.value === doc.category)?.label ?? doc.category}
                        </span>
                        <h3 className="text-[13px] font-semibold text-[#1b1b20] truncate">{doc.title}</h3>
                      </div>
                      <p className="text-[12px] text-[#666666] line-clamp-2">{doc.content}</p>
                    </div>

                    <button
                      onClick={() => handleDeleteDoc(doc.id)}
                      className="p-1.5 rounded-[8px] text-[#999999] hover:text-rose-600 hover:bg-rose-50 shrink-0 transition-colors"
                      title="Hapus dokumen"
                      aria-label="Hapus dokumen"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
