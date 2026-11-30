"use client";

import React, { useState } from "react";
import { AlertTriangle, Check, Copy, MessageSquare } from "lucide-react";
import { Modal } from "../Modal";
import { Button } from "../ui/button";
import { formatLocalPhone } from "@/src/lib/formatters";

export type GuardianAccessLink = {
  guardianId: string;
  purpose: "ACTIVATION" | "RESET";
  link: string;
  waUrl: string;
  expiresAt: string;
};

function formatWib(value: string) {
  return new Date(value).toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    dateStyle: "long",
    timeStyle: "short",
  });
}

/** Menampilkan tautan aktivasi/atur ulang sekali saja (token tidak disimpan server). */
export function GuardianAccessModal({
  guardian,
  result,
  close,
}: {
  guardian: { name: string; phone: string };
  result: GuardianAccessLink;
  close: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const isActivation = result.purpose === "ACTIVATION";

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(result.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard tidak tersedia: TU masih bisa memakai tombol WhatsApp.
    }
  }

  return (
    <Modal
      title={isActivation ? "Tautan Aktivasi Portal Wali" : "Tautan Atur Ulang Kata Sandi"}
      close={close}
    >
      <div className="space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl border border-border/80 bg-muted/30">
          <div>
            <span className="block text-[11px] font-medium text-muted-foreground">Wali Murid</span>
            <span className="font-semibold text-foreground">{guardian.name}</span>
          </div>
          <div>
            <span className="block text-[11px] font-medium text-muted-foreground">Nomor WhatsApp</span>
            <span className="font-semibold text-foreground font-mono">{formatLocalPhone(guardian.phone)}</span>
          </div>
          <div>
            <span className="block text-[11px] font-medium text-muted-foreground">Tujuan</span>
            <span className="font-semibold text-foreground">
              {isActivation ? "Aktivasi akun baru" : "Atur ulang kata sandi"}
            </span>
          </div>
          <div>
            <span className="block text-[11px] font-medium text-muted-foreground">Berlaku sampai</span>
            <span className="font-semibold text-foreground">{formatWib(result.expiresAt)} WIB</span>
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="block text-[11px] font-medium text-muted-foreground">Tautan</span>
          <div
            className="p-2.5 rounded-lg border border-border bg-background font-mono text-[11px] break-all select-all"
            data-testid="access-link"
          >
            {result.link}
          </div>
        </div>

        <div className="flex gap-2 p-3 rounded-lg border border-amber-200 bg-amber-50 text-amber-800">
          <AlertTriangle className="size-4 shrink-0 mt-0.5" />
          <p>
            Tautan ini hanya ditampilkan sekali dan hanya bisa dipakai satu kali. Setelah jendela
            ini ditutup, tautan tidak bisa dilihat lagi. Bila perlu, gunakan &quot;Kirim Ulang
            Tautan&quot; untuk membuat tautan baru (tautan lama otomatis tidak berlaku).
          </p>
        </div>

        <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-1">
          <Button type="button" variant="outline" onClick={close} className="w-full sm:w-auto">
            Tutup
          </Button>
          <Button type="button" variant="outline" onClick={handleCopy} className="w-full sm:w-auto gap-2">
            {copied ? (
              <>
                <Check className="size-4 text-emerald-600" />
                <span className="text-emerald-700 font-semibold">Tautan tersalin</span>
              </>
            ) : (
              <>
                <Copy className="size-4" />
                <span>Salin Tautan</span>
              </>
            )}
          </Button>
          <a href={result.waUrl} target="_blank" rel="noopener noreferrer" className="w-full sm:w-auto">
            <Button type="button" className="w-full gap-2 bg-[#25D366] hover:bg-[#20ba59] text-white">
              <MessageSquare className="size-4" />
              Kirim via WhatsApp
            </Button>
          </a>
        </div>
      </div>
    </Modal>
  );
}
