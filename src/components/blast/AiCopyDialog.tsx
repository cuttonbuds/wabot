"use client";

import { useState } from "react";
import { Loader2, Sparkles, X } from "lucide-react";
import { errorMessage, INPUT_CLASS, LABEL_CLASS } from "./ui";

export default function AiCopyDialog({
  open,
  onClose,
  onResult,
}: {
  open: boolean;
  onClose: () => void;
  onResult: (message: string) => void;
}) {
  const [product, setProduct] = useState("");
  const [goal, setGoal] = useState("");
  const [tone, setTone] = useState<"santai" | "profesional" | "semangat">("santai");
  const [includeSpin, setIncludeSpin] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const generate = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/blast/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product, goal, tone, includeSpin }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal membuat pesan");
      onResult(data.message);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-[16px] w-full max-w-lg p-5 space-y-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-[15px] font-semibold text-[#1b1b20] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#0066ff]" /> Buat pesan dengan AI
          </h3>
          <button type="button" onClick={onClose} className="p-1 rounded-[8px] hover:bg-[#f6f6f7]" aria-label="Tutup">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div>
          <label className={LABEL_CLASS}>Produk / promo yang ditawarkan *</label>
          <textarea
            value={product}
            onChange={(e) => setProduct(e.target.value)}
            rows={3}
            maxLength={1000}
            placeholder="Contoh: Program Kuliah Tanpa Tes, diskon 20% sampai 31 Desember"
            className={INPUT_CLASS}
          />
        </div>
        <div>
          <label className={LABEL_CLASS}>Tujuan pesan</label>
          <input
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="Contoh: penerima membalas untuk konsultasi gratis"
            className={INPUT_CLASS}
          />
        </div>
        <div className="grid grid-cols-2 gap-3 items-end">
          <div>
            <label className={LABEL_CLASS}>Gaya bahasa</label>
            <select value={tone} onChange={(e) => setTone(e.target.value as typeof tone)} className={INPUT_CLASS}>
              <option value="santai">Santai</option>
              <option value="profesional">Profesional</option>
              <option value="semangat">Semangat</option>
            </select>
          </div>
          <label className="flex items-center gap-2 text-[13px] text-[#1b1b20] pb-2">
            <input type="checkbox" checked={includeSpin} onChange={(e) => setIncludeSpin(e.target.checked)} />
            Pakai spin text
          </label>
        </div>
        <p className="text-[12px] text-[#666666]">AI memakai isi AI Knowledge Anda sebagai sumber fakta.</p>
        {error && <p className="text-[13px] text-red-600">{error}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-outline !py-2 !px-3 !text-[13px]">Batal</button>
          <button
            type="button"
            onClick={generate}
            disabled={loading || !product.trim()}
            className="btn-primary !py-2 !px-3 !text-[13px]"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {loading ? "Membuat…" : "Buat pesan"}
          </button>
        </div>
      </div>
    </div>
  );
}
