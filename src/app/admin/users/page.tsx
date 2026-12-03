"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, KeyRound, Ban, CheckCircle2, Trash2, RefreshCw, X } from "lucide-react";
import { STATUS_STYLE } from "@/components/wa-status";
import {
  CARD_CLASS,
  Feedback,
  INPUT_CLASS,
  LABEL_CLASS,
  PRIMARY_BTN,
  SECONDARY_BTN,
  readError,
} from "@/components/admin/ui";

interface UserRow {
  id: string;
  email: string;
  businessName: string;
  isActive: boolean;
  waStatus: string | null;
  createdAt: string;
}

type Notice = { success: boolean; text: string } | null;

function formatDate(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "-"
    : d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
}

export default function AdminUsersPage() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<Notice>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [addForm, setAddForm] = useState({ email: "", password: "", businessName: "" });
  const [adding, setAdding] = useState(false);

  const [resetTarget, setResetTarget] = useState<UserRow | null>(null);
  const [newPassword, setNewPassword] = useState("");

  const [deleteTarget, setDeleteTarget] = useState<UserRow | null>(null);
  const [confirmEmail, setConfirmEmail] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      if (!res.ok) {
        setNotice({ success: false, text: await readError(res, "Gagal memuat daftar user.") });
        return;
      }
      const data = await res.json();
      setUsers(Array.isArray(data.users) ? data.users : []);
    } catch {
      setNotice({ success: false, text: "Gagal memuat daftar user." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  const refresh = () => {
    setLoading(true);
    load();
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdding(true);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(addForm),
      });
      if (!res.ok) {
        setNotice({ success: false, text: await readError(res, "Gagal menambah user.") });
        return;
      }
      setNotice({ success: true, text: `User ${addForm.email.trim().toLowerCase()} berhasil dibuat.` });
      setAddForm({ email: "", password: "", businessName: "" });
      setShowAdd(false);
      await load();
    } catch {
      setNotice({ success: false, text: "Gagal menambah user." });
    } finally {
      setAdding(false);
    }
  };

  const patchUser = async (
    user: UserRow,
    body: Record<string, unknown>,
    successText: string,
  ): Promise<boolean> => {
    setBusyId(user.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/users/${user.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setNotice({ success: false, text: await readError(res, "Gagal menyimpan perubahan.") });
        return false;
      }
      setNotice({ success: true, text: successText });
      await load();
      return true;
    } catch {
      setNotice({ success: false, text: "Gagal menyimpan perubahan." });
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    const ok = await patchUser(
      resetTarget,
      { password: newPassword },
      `Password ${resetTarget.email} berhasil direset.`,
    );
    if (ok) {
      setResetTarget(null);
      setNewPassword("");
    }
  };

  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/users/${deleteTarget.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmEmail }),
      });
      if (!res.ok) {
        setNotice({ success: false, text: await readError(res, "Gagal menghapus user.") });
        return;
      }
      setNotice({ success: true, text: `User ${deleteTarget.email} berhasil dihapus.` });
      setDeleteTarget(null);
      setConfirmEmail("");
      await load();
    } catch {
      setNotice({ success: false, text: "Gagal menghapus user." });
    } finally {
      setBusyId(null);
    }
  };

  const deleteReady = !!deleteTarget && confirmEmail === deleteTarget.email;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-[13px] text-[#666666]">{users.length} akun bisnis terdaftar</p>
        <div className="flex gap-2">
          <button type="button" onClick={refresh} disabled={loading} className={SECONDARY_BTN}>
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Muat Ulang
          </button>
          <button type="button" onClick={() => setShowAdd((v) => !v)} className={PRIMARY_BTN}>
            <Plus className="w-4 h-4" />
            Tambah User
          </button>
        </div>
      </div>

      {notice && <Feedback success={notice.success} text={notice.text} />}

      {showAdd && (
        <form onSubmit={handleAdd} className={`${CARD_CLASS} space-y-3`}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={LABEL_CLASS} htmlFor="add-email">Email</label>
              <input
                id="add-email"
                type="email"
                required
                value={addForm.email}
                onChange={(e) => setAddForm({ ...addForm, email: e.target.value })}
                className={INPUT_CLASS}
                autoComplete="off"
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="add-password">Password awal</label>
              <input
                id="add-password"
                type="password"
                required
                minLength={8}
                value={addForm.password}
                onChange={(e) => setAddForm({ ...addForm, password: e.target.value })}
                className={INPUT_CLASS}
                autoComplete="new-password"
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="add-business">Nama bisnis</label>
              <input
                id="add-business"
                type="text"
                required
                value={addForm.businessName}
                onChange={(e) => setAddForm({ ...addForm, businessName: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
          </div>
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => setShowAdd(false)} className={SECONDARY_BTN}>
              Batal
            </button>
            <button type="submit" disabled={adding} className={PRIMARY_BTN}>
              {adding ? "Menyimpan…" : "Buat User"}
            </button>
          </div>
        </form>
      )}

      {resetTarget && (
        <form onSubmit={handleReset} className={`${CARD_CLASS} space-y-3`}>
          <div className="flex items-start justify-between gap-2">
            <div className="text-[13px] font-semibold">Reset password: {resetTarget.email}</div>
            <button
              type="button"
              onClick={() => {
                setResetTarget(null);
                setNewPassword("");
              }}
              aria-label="Tutup"
              className="p-1 rounded-[8px] text-[#666666] hover:bg-[#f6f6f7]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="reset-password">Password baru (minimal 8 karakter)</label>
            <input
              id="reset-password"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className={INPUT_CLASS}
              autoComplete="new-password"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busyId === resetTarget.id || newPassword.length < 8}
              className={PRIMARY_BTN}
            >
              Simpan Password
            </button>
          </div>
        </form>
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-[60] bg-black/30 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Hapus user"
        >
          <form
            onSubmit={handleDelete}
            className="bg-white rounded-[12px] border border-[#e8e8eb] w-full max-w-md p-5 space-y-3"
          >
            <div className="text-[14px] font-semibold text-[#1b1b20]">Hapus user</div>
            <p className="text-[12.5px] text-[#666666]">
              Semua data milik <b>{deleteTarget.email}</b> akan dihapus permanen dan tidak bisa
              dikembalikan. Ketik ulang email tersebut untuk konfirmasi.
            </p>
            <input
              type="text"
              value={confirmEmail}
              onChange={(e) => setConfirmEmail(e.target.value)}
              placeholder={deleteTarget.email}
              className={INPUT_CLASS}
              autoComplete="off"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDeleteTarget(null);
                  setConfirmEmail("");
                }}
                className={SECONDARY_BTN}
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={!deleteReady || busyId === deleteTarget.id}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-semibold text-white bg-rose-600 rounded-[10px] hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Trash2 className="w-4 h-4" />
                Hapus Permanen
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="bg-white border border-[#e8e8eb] rounded-[12px] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] min-w-[860px]">
            <thead>
              <tr className="text-left text-[11.5px] text-[#666666] bg-[#f6f6f7] border-b border-[#e8e8eb]">
                <th className="px-4 py-2.5 font-medium">Nama Bisnis</th>
                <th className="px-4 py-2.5 font-medium">Email</th>
                <th className="px-4 py-2.5 font-medium">Status Akun</th>
                <th className="px-4 py-2.5 font-medium">Status WA</th>
                <th className="px-4 py-2.5 font-medium">Dibuat</th>
                <th className="px-4 py-2.5 font-medium text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading && users.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#999999]">
                    Memuat…
                  </td>
                </tr>
              )}
              {!loading && users.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#999999]">
                    Belum ada user.
                  </td>
                </tr>
              )}
              {users.map((u) => {
                const wa = u.waStatus ? STATUS_STYLE[u.waStatus] : null;
                const busy = busyId === u.id;
                return (
                  <tr key={u.id} className="border-b border-[#e8e8eb] last:border-0">
                    <td className="px-4 py-3 font-medium">{u.businessName}</td>
                    <td className="px-4 py-3 text-[#666666]">{u.email}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[11.5px] font-medium ${
                          u.isActive ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                        }`}
                      >
                        {u.isActive ? "Aktif" : "Nonaktif"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1.5 text-[12px] text-[#666666]">
                        <span className={`w-2 h-2 rounded-full ${wa ? wa.dot : "bg-[#d4d4d8]"}`} />
                        {wa ? wa.label : "Belum ada sesi"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[#666666]">{formatDate(u.createdAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setResetTarget(u);
                            setNewPassword("");
                          }}
                          className={`${SECONDARY_BTN} !px-2.5 !py-1.5 !text-[12px]`}
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          Reset Password
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            patchUser(
                              u,
                              { isActive: !u.isActive },
                              u.isActive ? `${u.email} dinonaktifkan.` : `${u.email} diaktifkan kembali.`,
                            )
                          }
                          className={`${SECONDARY_BTN} !px-2.5 !py-1.5 !text-[12px]`}
                        >
                          {u.isActive ? (
                            <Ban className="w-3.5 h-3.5" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          {u.isActive ? "Nonaktifkan" : "Aktifkan"}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setDeleteTarget(u);
                            setConfirmEmail("");
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px] font-medium text-rose-600 bg-white border border-rose-200 rounded-[10px] hover:bg-rose-50 disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Hapus
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
