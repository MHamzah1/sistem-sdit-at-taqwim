"use client";

import React, { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  MessageCircle,
} from "lucide-react";
import { api, ApiError } from "@/src/lib/api";
import { whatsappUrl } from "@/src/lib/formatters";

type Purpose = "ACTIVATION" | "RESET";
type TokenStatus = "VALID" | "EXPIRED" | "USED" | "INVALID";
type Phase = "checking" | "form" | "gone";

const GONE_MESSAGES: Record<Exclude<TokenStatus, "VALID">, string> = {
  INVALID: "Tautan tidak valid. Hubungi TU untuk meminta tautan baru.",
  USED: "Tautan sudah dipakai. Hubungi TU bila perlu tautan baru.",
  EXPIRED: "Tautan sudah kedaluwarsa. Hubungi TU untuk meminta tautan baru.",
};

function formatWib(value: string) {
  return new Date(value).toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    dateStyle: "long",
    timeStyle: "short",
  });
}

export default function AktivasiPage() {
  const router = useRouter();
  const started = useRef(false);
  const [phase, setPhase] = useState<Phase>("checking");
  const [token, setToken] = useState("");
  const [purpose, setPurpose] = useState<Purpose>("ACTIVATION");
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [goneMessage, setGoneMessage] = useState("");
  const [nis, setNis] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [schoolPhone, setSchoolPhone] = useState("");

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Token ada di fragmen (#) agar tidak terkirim ke server; langsung dihapus dari address bar.
    const fromHash = new URLSearchParams(window.location.hash.slice(1)).get("token") || "";
    window.history.replaceState(null, "", window.location.pathname);

    api<{ phone?: string }>("public/school")
      .then((info) => setSchoolPhone(info?.phone || ""))
      .catch(() => {});

    if (!fromHash) {
      setGoneMessage(GONE_MESSAGES.INVALID);
      setPhase("gone");
      return;
    }
    setToken(fromHash);
    api<{ status: TokenStatus; purpose?: Purpose; expiresAt?: string }>(
      "auth/activation/status",
      "POST",
      { token: fromHash },
    )
      .then((res) => {
        if (res.status === "VALID") {
          setPurpose(res.purpose || "ACTIVATION");
          setExpiresAt(res.expiresAt || null);
          setPhase("form");
        } else {
          setGoneMessage(GONE_MESSAGES[res.status]);
          setPhase("gone");
        }
      })
      .catch((err) => {
        setGoneMessage(err instanceof Error ? err.message : GONE_MESSAGES.INVALID);
        setPhase("gone");
      });
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    if (password !== confirm) {
      setError("Ulangi kata sandi belum sama. Silakan periksa kembali.");
      return;
    }
    setBusy(true);
    try {
      await api("auth/activation", "POST", { token, nis: nis.trim(), password });
      router.replace("/masuk?aktivasi=berhasil");
    } catch (err) {
      if (err instanceof ApiError && err.status === 410) {
        setGoneMessage(err.message);
        setPhase("gone");
      } else {
        setError(err instanceof Error ? err.message : "Permintaan gagal. Coba kembali.");
      }
    } finally {
      setBusy(false);
    }
  };

  const isReset = purpose === "RESET";
  const waTu = schoolPhone
    ? `${whatsappUrl(schoolPhone)}?text=${encodeURIComponent(
        "Assalamu'alaikum Tata Usaha SDIT AT-TAQWIM, tautan Portal Wali Murid saya tidak bisa dipakai. Mohon dikirimkan tautan baru.",
      )}`
    : "";

  return (
    <div className="payoneer-auth-viewport">
      <div className="payoneer-ambient-glow" aria-hidden="true" />
      <main className="aktivasi-card">
        <div className="aktivasi-brand">
          <img src="/attachment-0.png" alt="Logo SDIT AT-TAQWIM" className="payoneer-brand-emblem" />
          <div>
            <span className="payoneer-brand-text">SDIT AT-TAQWIM</span>
            <span className="payoneer-brand-sub">Portal Wali Murid</span>
          </div>
        </div>

        {phase === "checking" && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, color: "#475569", fontSize: 14 }}>
            <Loader2 size={18} className="auth-spin" />
            <span>Memeriksa tautan…</span>
          </div>
        )}

        {phase === "gone" && (
          <>
            <h1 className="payoneer-title">Tautan Tidak Bisa Dipakai</h1>
            <div className="aktivasi-status" role="status">
              {goneMessage}
            </div>
            {waTu && (
              <a
                href={waTu}
                target="_blank"
                rel="noopener noreferrer"
                className="payoneer-submit-btn"
                style={{ textDecoration: "none" }}
              >
                <MessageCircle size={17} />
                <span>Hubungi TU via WhatsApp</span>
              </a>
            )}
            <p style={{ textAlign: "center", marginTop: 16, fontSize: 13 }}>
              <a href="/masuk" style={{ color: "#176442", fontWeight: 600 }}>
                Kembali ke halaman masuk
              </a>
            </p>
          </>
        )}

        {phase === "form" && (
          <>
            <h1 className="payoneer-title">{isReset ? "Atur Ulang Kata Sandi" : "Aktifkan Akun"}</h1>
            <p className="payoneer-subtitle">
              {isReset
                ? "Masukkan NIS salah satu ananda, lalu buat kata sandi baru untuk Portal Wali Murid."
                : "Masukkan NIS salah satu ananda, lalu buat kata sandi untuk masuk ke Portal Wali Murid dengan nomor WhatsApp Anda (awalan 0)."}
            </p>
            {expiresAt && <p className="aktivasi-meta">Tautan berlaku sampai {formatWib(expiresAt)} WIB.</p>}

            {error && (
              <div className="payoneer-error-box" role="alert">
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span style={{ flex: 1 }}>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} noValidate>
              <div className="payoneer-field">
                <label className="aktivasi-label" htmlFor="nis">
                  NIS salah satu ananda
                </label>
                <input
                  id="nis"
                  name="nis"
                  type="text"
                  required
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  className="payoneer-input-pill"
                  placeholder="Contoh: 2026001"
                  value={nis}
                  onChange={(e) => setNis(e.target.value)}
                  disabled={busy}
                />
              </div>

              <div className="payoneer-field">
                <label className="aktivasi-label" htmlFor="password">
                  Kata sandi baru
                </label>
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="new-password"
                  className="payoneer-input-pill with-toggle"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                />
                <button
                  type="button"
                  className="payoneer-eye-btn"
                  style={{ top: "auto", bottom: 13, transform: "none" }}
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>

              <div className="payoneer-field">
                <label className="aktivasi-label" htmlFor="confirm">
                  Ulangi kata sandi baru
                </label>
                <input
                  id="confirm"
                  name="confirm"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="new-password"
                  className="payoneer-input-pill"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  disabled={busy}
                />
              </div>

              <ul className="aktivasi-rules">
                <li>Minimal 8 karakter.</li>
                <li>Bukan nomor WhatsApp Anda atau NIS ananda.</li>
                <li>Hindari sandi umum seperti 12345678, password, atau bismillah.</li>
              </ul>

              <button type="submit" className="payoneer-submit-btn" disabled={busy}>
                {busy ? (
                  <>
                    <Loader2 size={18} className="auth-spin" />
                    <span>Menyimpan…</span>
                  </>
                ) : (
                  <>
                    <KeyRound size={18} />
                    <span>{isReset ? "Simpan Kata Sandi Baru" : "Aktifkan Akun"}</span>
                  </>
                )}
              </button>
            </form>
          </>
        )}
      </main>
    </div>
  );
}
