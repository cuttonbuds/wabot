// Spin text `{a|b|c}` (nestable) + the single template variable `{{nama}}`.
// Pure and dependency-free: used by the worker, the API and the browser preview.

const NAME_FALLBACK = "Kak";
const VAR_RE = /\{\{\s*(\w+)\s*\}\}/g;
const KNOWN_VARS = new Set(["nama"]);

export type TemplateVars = { nama?: string | null };

function sanitizeValue(value: string | null | undefined): string {
  const clean = (value ?? "").replace(/[{}|]/g, "").trim();
  return clean || NAME_FALLBACK;
}

export function validateTemplate(tpl: string): { ok: true } | { ok: false; error: string } {
  if (!tpl || !tpl.trim()) return { ok: false, error: "Pesan tidak boleh kosong." };

  for (const match of tpl.matchAll(VAR_RE)) {
    if (!KNOWN_VARS.has(match[1])) {
      return {
        ok: false,
        error: `Variabel {{${match[1]}}} tidak dikenal. Yang tersedia hanya {{nama}}.`,
      };
    }
  }

  const stripped = tpl.replace(VAR_RE, "");
  let depth = 0;
  for (const ch of stripped) {
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth < 0) return { ok: false, error: "Ada kurung kurawal } tanpa pasangan {." };
    }
  }
  if (depth !== 0) return { ok: false, error: "Ada kurung kurawal { yang belum ditutup }." };

  return { ok: true };
}

export function renderTemplate(
  tpl: string,
  vars: TemplateVars,
  random: () => number = Math.random
): string {
  let out = tpl.replace(VAR_RE, (_m, name: string) =>
    name === "nama" ? sanitizeValue(vars.nama) : ""
  );

  const innermost = /\{([^{}]*)\}/;
  while (innermost.test(out)) {
    out = out.replace(innermost, (_m, body: string) => {
      const options = body.split("|");
      const idx = Math.min(options.length - 1, Math.floor(random() * options.length));
      return options[idx];
    });
  }
  return out;
}

export function previewVariants(
  tpl: string,
  count: number,
  random: () => number = Math.random
): string[] {
  return Array.from({ length: count }, () => renderTemplate(tpl, { nama: "Budi" }, random));
}
