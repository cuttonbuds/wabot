"use client";

import { useEffect, useMemo, useState } from "react";
import { Eye, ImagePlus, Shuffle, Sparkles, X } from "lucide-react";
import { previewVariants, validateTemplate } from "@/lib/blast/spintax";
import AiCopyDialog from "./AiCopyDialog";
import { INPUT_CLASS, LABEL_CLASS } from "./ui";

type Caps = { imageSupported: boolean; reason: string | null };
const MAX_IMAGE = 5 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export default function MessageStep({
  title,
  setTitle,
  message,
  setMessage,
  image,
  setImage,
}: {
  title: string;
  setTitle: (s: string) => void;
  message: string;
  setMessage: (s: string) => void;
  image: File | null;
  setImage: (f: File | null) => void;
}) {
  const [aiOpen, setAiOpen] = useState(false);
  const [previews, setPreviews] = useState<string[] | null>(null);
  const [caps, setCaps] = useState<Caps | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/blast/capabilities")
      .then((r) => r.json())
      .then((d) => setCaps({ imageSupported: Boolean(d.imageSupported), reason: d.reason ?? null }))
      .catch(() => setCaps({ imageSupported: false, reason: "Edisi WAHA tidak terdeteksi" }));
  }, []);

  const imageUrl = useMemo(() => (image ? URL.createObjectURL(image) : null), [image]);
  useEffect(() => () => {
    if (imageUrl) URL.revokeObjectURL(imageUrl);
  }, [imageUrl]);

  const validation = message.trim() ? validateTemplate(message) : null;

  const insertName = () => setMessage(message + (message.endsWith(" ") || !message ? "" : " ") + "{{nama}}");

  const onImage = (file: File | undefined) => {
    setImageError(null);
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) return setImageError("Format gambar harus JPG, PNG, atau WEBP.");
    if (file.size > MAX_IMAGE) return setImageError("Ukuran gambar maksimal 5 MB.");
    setImage(file);
  };

  return (
    <div className="space-y-4">
      <div>
        <label className={LABEL_CLASS}>Nama kampanye</label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Contoh: Promo Desember" className={INPUT_CLASS} />
      </div>

      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
          <label className="text-[12px] font-medium text-[#666666]">Isi pesan</label>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={insertName} className="btn-outline !py-1 !px-2 !text-[12px]">
              + {"{{nama}}"}
            </button>
            <button type="button" onClick={() => setAiOpen(true)} className="btn-outline !py-1 !px-2 !text-[12px]">
              <Sparkles className="w-3.5 h-3.5 text-[#0066ff]" /> Generate dengan AI
            </button>
            <button
              type="button"
              onClick={() => setPreviews(previewVariants(message, 3))}
              disabled={!validation?.ok}
              className="btn-outline !py-1 !px-2 !text-[12px]"
            >
              <Eye className="w-3.5 h-3.5" /> Preview 3 variasi
            </button>
          </div>
        </div>
        <textarea
          value={message}
          onChange={(e) => {
            setMessage(e.target.value);
            setPreviews(null);
          }}
          rows={9}
          placeholder={"{Halo|Hai|Selamat siang} {{nama}} 👋\n{Ada kabar baik|Kami punya promo spesial} untuk Anda..."}
          className={INPUT_CLASS}
        />
        <div className="flex justify-between text-[12px] mt-1">
          <span className={validation && !validation.ok ? "text-red-600" : "text-[#666666]"}>
            {validation && !validation.ok
              ? validation.error
              : "Spin text: {opsi1|opsi2}. Variabel: {{nama}} (kosong → “Kak”)."}
          </span>
          <span className="text-[#999999] tabular-nums">{message.length} karakter</span>
        </div>
      </div>

      {previews && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-[12px] font-medium text-[#666666]">Contoh pesan yang diterima (nama contoh: Budi)</p>
            <button type="button" onClick={() => setPreviews(previewVariants(message, 3))} className="text-[12px] text-[#0066ff] font-semibold flex items-center gap-1">
              <Shuffle className="w-3.5 h-3.5" /> Acak ulang
            </button>
          </div>
          {previews.map((p, i) => (
            <div key={i} className="p-3 rounded-[12px] bg-[#e7fbe6] text-[13px] text-[#1b1b20] whitespace-pre-wrap">
              {p}
            </div>
          ))}
        </div>
      )}

      <div>
        <label className={LABEL_CLASS}>Gambar (opsional)</label>
        {caps === null ? (
          <p className="text-[12px] text-[#999999]">Memeriksa dukungan gambar…</p>
        ) : !caps.imageSupported ? (
          <p className="text-[12px] text-[#666666] p-3 rounded-[10px] bg-[#f6f6f7]">
            {caps.reason || "Kirim gambar butuh WAHA Plus"}. Blast tetap bisa dikirim sebagai teks.
          </p>
        ) : image && imageUrl ? (
          <div className="flex items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imageUrl} alt="Pratinjau gambar" className="w-32 h-32 object-cover rounded-[10px] border border-[#e8e8eb]" />
            <div className="text-[12px] text-[#666666] space-y-1">
              <p className="text-[#1b1b20] font-medium">{image.name}</p>
              <p>{(image.size / 1024).toFixed(0)} KB · pesan dikirim sebagai caption</p>
              <button type="button" onClick={() => setImage(null)} className="text-red-600 font-semibold flex items-center gap-1">
                <X className="w-3.5 h-3.5" /> Hapus gambar
              </button>
            </div>
          </div>
        ) : (
          <label className="flex items-center gap-2 w-fit btn-outline !py-2 !px-3 !text-[13px] cursor-pointer">
            <ImagePlus className="w-4 h-4" /> Pilih gambar (JPG/PNG/WEBP, maks 5 MB)
            <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => onImage(e.target.files?.[0])} />
          </label>
        )}
        {imageError && <p className="text-[12px] text-red-600 mt-1">{imageError}</p>}
      </div>

      <AiCopyDialog open={aiOpen} onClose={() => setAiOpen(false)} onResult={(m) => { setMessage(m); setPreviews(null); }} />
    </div>
  );
}
