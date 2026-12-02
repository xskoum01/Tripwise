"use client";

import { useState } from "react";
import { CheckIcon, CopyIcon } from "@/components/ui/icons";

export function CopyButton({ text, label = "Zkopírovat", copiedLabel = "Zkopírováno", className = "" }: { text: string; label?: string; copiedLabel?: string; className?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2200);
  }

  return (
    <button
      type="button"
      onClick={copy}
      className={`inline-flex items-center gap-2 rounded-xl border border-line-strong bg-white px-3.5 py-2.5 text-sm font-semibold text-ink ${className}`}
    >
      {state === "copied" ? <CheckIcon size={16} className="text-forest" /> : <CopyIcon size={16} />}
      <span aria-live="polite">{state === "copied" ? copiedLabel : state === "failed" ? "Kopírování selhalo — označ text ručně" : label}</span>
    </button>
  );
}
