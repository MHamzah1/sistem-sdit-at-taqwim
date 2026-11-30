"use client";

import React, { useState } from "react";
import {
  ContactRound,
  UserPlus,
  Link as LinkIcon,
  Phone,
  Pencil,
  Trash2,
  Unlink,
  Search,
  KeyRound,
  Send,
  UserX,
  UserCheck,
} from "lucide-react";
import { useApp } from "@/src/lib/context/AppContext";
import { Modal } from "@/src/components/Modal";
import { Badge } from "@/src/components/Badge";
import { DataForm, type Field, type FormSpec } from "@/src/components/DataForm";
import { GuardianAccessModal, type GuardianAccessLink } from "@/src/components/modals";
import { api } from "@/src/lib/api";
import { formatLocalPhone } from "@/src/lib/formatters";
import type { AppState } from "@/server/state";

type Guardian = AppState["guardians"][number];

function formatWib(value: string | Date) {
  return new Date(value).toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function MasterWaliPage() {
  const { state, loading, busy, run, save, refresh, setToast, can, studentName } = useApp();

  const [search, setSearch] = useState("");
  const [formConfig, setFormConfig] = useState<FormSpec | null>(null);
  const [guardianToDelete, setGuardianToDelete] = useState<Guardian | null>(null);
  const [accessLink, setAccessLink] = useState<{
    guardian: Guardian;
    result: GuardianAccessLink;
  } | null>(null);
  const [confirmAccess, setConfirmAccess] = useState<{
    guardian: Guardian;
    kind: "reset" | "disable";
  } | null>(null);

  if (loading || !state) {
    return (
      <div className="st-page-shell">
        <div className="st-table-loading">
          <div className="st-spinner" />
          <p>Memuat data wali murid...</p>
        </div>
      </div>
    );
  }

  const guardians = state.guardians;
  const guardianStudents = state.guardianStudents;

  const filteredGuardians = guardians.filter((g) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    const matchName = g.name.toLowerCase().includes(q);
    const localPhone = formatLocalPhone(g.phone);
    const matchPhone = localPhone.includes(q) || g.phone.includes(q);
    return matchName || matchPhone;
  });

  const guardianFields: Field[] = [
    { key: "name", label: "Nama Lengkap Wali Murid" },
    {
      key: "phone",
      label: "Nomor WhatsApp (awali dengan 0, contoh: 081234567890)",
      type: "tel",
      placeholder: "081234567890",
    },
  ];

  const handleAddGuardian = () => {
    setFormConfig({
      title: "Tambah Wali Murid",
      fields: guardianFields,
      note: "Masukkan nomor diawali 0 (contoh: 081234567890). Akses Portal Wali dibuat terpisah lewat tombol \"Buat Akses Portal\" setelah wali dihubungkan ke siswa.",
      submit: async (values) => {
        await save("guardians", { name: values.name, phone: values.phone });
        setFormConfig(null);
      },
    });
  };

  const handleEditGuardian = (g: Guardian) => {
    setFormConfig({
      title: "Ubah Data Wali Murid",
      fields: guardianFields,
      initial: {
        name: g.name,
        phone: formatLocalPhone(g.phone),
      },
      note: "Nomor WhatsApp disimpan dalam format lokal Indonesia (diawali 0, contoh: 081234567890) dan ikut memperbarui nomor login portal serta kontak keluarga yang sesuai.",
      submit: async (values) => {
        const updated = await api<Guardian>(`guardians/${g.id}`, "PATCH", {
          name: values.name,
          phone: values.phone,
        });
        setFormConfig(null);
        await refresh();
        setToast(`Data ${updated.name} diperbarui (${formatLocalPhone(updated.phone)})`);
      },
    });
  };

  const handleCreateAccess = async (g: Guardian) => {
    let result: GuardianAccessLink | null = null;
    try {
      await run(async () => {
        result = await api<GuardianAccessLink>(`guardians/${g.id}/access`, "POST", {});
      }, `Akses portal untuk ${g.name} dibuat`);
    } catch {
      // Pesan error ditampilkan oleh AppContext
    }
    if (result) setAccessLink({ guardian: g, result });
  };

  // Kirim ulang (belum aktivasi) atau atur ulang sandi (sudah aktif): server memilih tujuannya.
  const handleIssueLink = async (g: Guardian) => {
    let result: GuardianAccessLink | null = null;
    try {
      await run(async () => {
        result = await api<GuardianAccessLink>(`guardians/${g.id}/access/link`, "POST", {});
      }, `Tautan baru untuk ${g.name} dibuat`);
    } catch {
      // Pesan error ditampilkan oleh AppContext
    }
    if (result) setAccessLink({ guardian: g, result });
  };

  const handleSetActive = async (g: Guardian, active: boolean) => {
    try {
      await run(
        () => api(`guardians/${g.id}/access`, "PATCH", { active }),
        active ? `Akses portal ${g.name} diaktifkan kembali` : `Akses portal ${g.name} dinonaktifkan`,
      );
    } catch {
      // Pesan error ditampilkan oleh AppContext
    }
  };

  const handleConfirmAccess = async () => {
    if (!confirmAccess) return;
    const { guardian, kind } = confirmAccess;
    setConfirmAccess(null);
    if (kind === "reset") await handleIssueLink(guardian);
    else await handleSetActive(guardian, false);
  };

  const handleConnect = () => {
    setFormConfig({
      title: "Hubungkan Wali & Siswa",
      fields: [
        {
          key: "guardianId",
          label: "Pilih Wali Murid",
          options: guardians.map((g) => ({
            value: g.id,
            label: `${g.name} (${formatLocalPhone(g.phone)})`,
          })),
        },
        {
          key: "studentId",
          label: "Pilih Siswa",
          options: state.students.map((s) => ({
            value: s.id,
            label: `${s.name} (${s.nis})`,
          })),
        },
      ],
      submit: async (values) => {
        await save("guardian-students", values);
        setFormConfig(null);
      },
    });
  };

  const handleDisconnect = async (guardianId: string, studentId: string) => {
    if (confirm("Lepas akses wali ini dari data siswa?")) {
      try {
        await run(
          () =>
            api("guardian-students", "DELETE", {
              guardianId,
              studentId,
            }),
          "Relasi wali dan siswa dilepas",
        );
      } catch {
        // Pesan error ditampilkan oleh AppContext
      }
    }
  };

  const handleDeleteGuardian = async () => {
    if (!guardianToDelete) return;
    try {
      await run(
        () => api(`guardians/${guardianToDelete.id}`, "DELETE"),
        `Data wali ${guardianToDelete.name} berhasil dihapus`,
      );
    } catch {
      // Pesan error ditampilkan oleh AppContext
    } finally {
      setGuardianToDelete(null);
    }
  };

  return (
    <div className="st-page-shell">
      {/* Top Banner */}
      <div className="st-header-card">
        <div className="st-header-left">
          <div className="st-header-icon-box">
            <ContactRound size={28} />
          </div>
          <div>
            <div className="st-breadcrumb">
              <span>Master Data</span>
              <span>/</span>
              <span>Wali Murid</span>
            </div>
            <h1 className="st-title">Data Wali Murid</h1>
            <p className="st-subtitle">
              Kelola nomor WhatsApp, keterhubungan akun portal wali, serta relasi santri terdaftar.
            </p>
          </div>
        </div>

        {can("master") && (
          <div className="st-header-actions">
            <button
              type="button"
              className="st-btn-secondary"
              onClick={handleConnect}
            >
              <LinkIcon size={16} />
              <span>Hubungkan Siswa</span>
            </button>
            <button
              type="button"
              className="st-btn-primary"
              onClick={handleAddGuardian}
            >
              <UserPlus size={16} />
              <span>Tambah Wali</span>
            </button>
          </div>
        )}
      </div>

      {/* Search Bar */}
      <div className="st-filter-card">
        <div className="st-search-box">
          <Search size={18} className="st-search-icon" />
          <input
            type="text"
            className="st-search-input"
            placeholder="Cari berdasarkan nama wali atau nomor WhatsApp..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button
              type="button"
              className="st-search-clear"
              onClick={() => setSearch("")}
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Main Table */}
      <div className="st-table-card">
        {filteredGuardians.length === 0 ? (
          <div className="st-empty-state">
            <ContactRound size={48} className="st-empty-icon" />
            <h3>Tidak ada data wali murid</h3>
            <p>
              {search
                ? "Tidak ada wali murid yang cocok dengan pencarian Anda."
                : "Belum ada wali murid yang tersimpan."}
            </p>
          </div>
        ) : (
          <div className="st-table-responsive">
            <table className="st-table">
              <thead>
                <tr>
                  <th style={{ width: 50 }}>No</th>
                  <th>Nama Wali Murid</th>
                  <th>Nomor WhatsApp</th>
                  <th>Akses Portal</th>
                  <th>Siswa Terhubung</th>
                  {can("master") && (
                    <th style={{ textAlign: "right", minWidth: 140 }}>Aksi</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {filteredGuardians.map((g, idx) => {
                  const linkedStudents = guardianStudents.filter(
                    (l) => l.guardianId === g.id,
                  );
                  const access = g.access;

                  return (
                    <tr key={g.id} className="st-table-row">
                      <td className="st-col-idx">{idx + 1}</td>
                      <td>
                        <strong className="st-user-name">{g.name}</strong>
                      </td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <Phone size={14} style={{ color: "#16613e" }} />
                          <span style={{ fontFamily: "monospace", fontSize: 13 }}>
                            {formatLocalPhone(g.phone)}
                          </span>
                        </div>
                      </td>
                      <td>
                        {access ? (
                          <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
                            <Badge status={access.status} />
                            {access.linkExpiresAt && (
                              <span style={{ color: "#64748b", fontSize: 11 }}>
                                Tautan {access.linkPurpose === "RESET" ? "atur ulang" : "aktivasi"} berlaku s/d{" "}
                                {formatWib(access.linkExpiresAt)} WIB
                              </span>
                            )}
                            {access.status === "ACCESS_PENDING" && !access.linkExpiresAt && (
                              <span style={{ color: "#b45309", fontSize: 11 }}>
                                Tautan kedaluwarsa — kirim ulang
                              </span>
                            )}
                          </div>
                        ) : (
                          <span style={{ color: "#94a3b8", fontSize: 12 }}>—</span>
                        )}
                      </td>
                      <td>
                        {linkedStudents.length === 0 ? (
                          <span style={{ color: "#94a3b8", fontSize: 12 }}>
                            Belum ada siswa terhubung
                          </span>
                        ) : (
                          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                            {linkedStudents.map((l) => (
                              <div
                                key={l.studentId}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 6,
                                  fontSize: 12,
                                  background: "#f1f5f9",
                                  padding: "2px 8px",
                                  borderRadius: 4,
                                }}
                              >
                                <span>{studentName(l.studentId)}</span>
                                {can("master") && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleDisconnect(g.id, l.studentId)
                                    }
                                    style={{
                                      border: "none",
                                      background: "none",
                                      cursor: "pointer",
                                      color: "#ef4444",
                                      padding: 0,
                                    }}
                                    title="Lepas relasi dengan siswa ini"
                                  >
                                    <Unlink size={12} />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      {can("master") && (
                        <td style={{ textAlign: "right" }}>
                          <div className="st-action-row">
                            {access?.status === "ACCESS_NONE" && (
                              <button
                                type="button"
                                className="st-btn-action edit"
                                disabled={busy || linkedStudents.length === 0}
                                onClick={() => void handleCreateAccess(g)}
                                title={
                                  linkedStudents.length === 0
                                    ? "Hubungkan wali ke siswa terlebih dahulu"
                                    : "Buat akun portal dan tautan aktivasi"
                                }
                              >
                                <KeyRound size={15} />
                                <span>Buat Akses Portal</span>
                              </button>
                            )}
                            {access?.status === "ACCESS_PENDING" && (
                              <button
                                type="button"
                                className="st-btn-action edit"
                                disabled={busy}
                                onClick={() => void handleIssueLink(g)}
                                title="Buat tautan aktivasi baru (tautan lama tidak berlaku)"
                              >
                                <Send size={15} />
                                <span>Kirim Ulang Tautan</span>
                              </button>
                            )}
                            {access?.status === "ACCESS_ACTIVE" && (
                              <button
                                type="button"
                                className="st-btn-action edit"
                                disabled={busy}
                                onClick={() => setConfirmAccess({ guardian: g, kind: "reset" })}
                                title="Buat tautan atur ulang kata sandi"
                              >
                                <KeyRound size={15} />
                                <span>Reset Sandi</span>
                              </button>
                            )}
                            {(access?.status === "ACCESS_PENDING" || access?.status === "ACCESS_ACTIVE") && (
                              <button
                                type="button"
                                className="st-btn-action delete"
                                disabled={busy}
                                onClick={() => setConfirmAccess({ guardian: g, kind: "disable" })}
                                title="Nonaktifkan akses portal wali"
                              >
                                <UserX size={15} />
                                <span>Nonaktifkan</span>
                              </button>
                            )}
                            {access?.status === "ACCESS_DISABLED" && (
                              <button
                                type="button"
                                className="st-btn-action edit"
                                disabled={busy}
                                onClick={() => void handleSetActive(g, true)}
                                title="Aktifkan kembali akses portal wali"
                              >
                                <UserCheck size={15} />
                                <span>Aktifkan</span>
                              </button>
                            )}
                            <button
                              type="button"
                              className="st-btn-action edit"
                              onClick={() => handleEditGuardian(g)}
                              title="Ubah Data Wali"
                            >
                              <Pencil size={15} />
                              <span>Ubah</span>
                            </button>
                            <button
                              type="button"
                              className="st-btn-action delete"
                              onClick={() => setGuardianToDelete(g)}
                              title="Hapus Wali"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Dynamic Form Modal */}
      {formConfig && (
        <DataForm
          spec={formConfig}
          close={() => setFormConfig(null)}
        />
      )}

      {/* Tautan akses portal (ditampilkan sekali) */}
      {accessLink && (
        <GuardianAccessModal
          guardian={{ name: accessLink.guardian.name, phone: accessLink.guardian.phone }}
          result={accessLink.result}
          close={() => setAccessLink(null)}
        />
      )}

      {/* Konfirmasi reset sandi / nonaktifkan akses */}
      {confirmAccess && (
        <Modal
          title={confirmAccess.kind === "reset" ? "Reset Kata Sandi Wali" : "Nonaktifkan Akses Portal"}
          close={() => !busy && setConfirmAccess(null)}
        >
          <div className="st-delete-modal-body">
            {confirmAccess.kind === "reset" ? (
              <p>
                Buat tautan atur ulang kata sandi untuk <strong>{confirmAccess.guardian.name}</strong>?
                Wali akan dikeluarkan dari semua perangkat dan baru bisa masuk lagi setelah membuat
                kata sandi baru lewat tautan. Pastikan permintaan ini datang dari nomor WhatsApp
                wali yang terdaftar ({formatLocalPhone(confirmAccess.guardian.phone)}).
              </p>
            ) : (
              <p>
                Nonaktifkan akses portal <strong>{confirmAccess.guardian.name}</strong>? Wali akan
                langsung dikeluarkan dan tidak bisa masuk sampai akses diaktifkan kembali. Data wali,
                siswa, dan riwayat pembayaran tidak terhapus.
              </p>
            )}
            <div className="st-modal-actions" style={{ marginTop: 20 }}>
              <button type="button" className="outline" disabled={busy} onClick={() => setConfirmAccess(null)}>
                Batal
              </button>
              <button
                type="button"
                className={confirmAccess.kind === "reset" ? "" : "danger"}
                disabled={busy}
                onClick={() => void handleConfirmAccess()}
              >
                {confirmAccess.kind === "reset" ? "Ya, Buat Tautan Reset" : "Ya, Nonaktifkan"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Delete Confirmation Modal */}
      {guardianToDelete && (
        <Modal
          title="Konfirmasi Hapus Wali"
          close={() => !busy && setGuardianToDelete(null)}
        >
          <div className="st-delete-modal-body">
            <p>
              Apakah Anda yakin ingin menghapus wali murid{" "}
              <strong>{guardianToDelete.name}</strong> ({formatLocalPhone(guardianToDelete.phone)})?
            </p>
            <div className="st-modal-actions" style={{ marginTop: 20 }}>
              <button
                type="button"
                className="outline"
                disabled={busy}
                onClick={() => setGuardianToDelete(null)}
              >
                Batal
              </button>
              <button
                type="button"
                className="danger"
                disabled={busy}
                onClick={() => void handleDeleteGuardian()}
              >
                {busy ? "Menghapus..." : "Ya, Hapus Data"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
