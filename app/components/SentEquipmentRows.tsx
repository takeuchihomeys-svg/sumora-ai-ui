"use client";
// app/components/SentEquipmentRows.tsx
// 2026-12-08 作業員L2（竹内さん 12/08 20:30・KB 379f3ca0）AIX【物件について】→「設備について」:
//   この会話で送った物件（物件ピックアップした の中）を並べ、物件ごとに設備が あり／なし／資料に無い をスタッフが資料で選ぶ。
//   候補は SentPropertyPicker と同じ材料（GET /api/estimate-handoff・読むだけ・LLM なし）。こちらが送った物件を先に、お客様が送った物件は後に並べる。
//   選ばなかった物件は文にも記録にも入れない。⚠ サーバー専用ライブラリを import しない（型と純関数だけ）
import { useEffect, useRef, useState } from "react";
import type { EstimateHandoff } from "../lib/estimate-handoff";
import { viewingCandidatesFromChoice, type ViewingPropertyCandidate } from "../lib/viewing-property-candidates";
import { SENT_EQUIPMENT_ANSWER_LABEL, type SentEquipmentAnswer } from "../lib/aix-sent-equipment";

const INTERNAL_AUTH_HEADER = { Authorization: `Bearer ${process.env.NEXT_PUBLIC_INTERNAL_API_SECRET ?? ""}` };
const OURS = new Set(["our_send", "our_rec", "staff_pickup", "focus", "candidate"]);
const ANSWERS: ReadonlyArray<{ key: SentEquipmentAnswer; color: string }> = [
  { key: "has", color: "#2E7D32" },
  { key: "none", color: "#C62828" },
  { key: "unknown", color: "#6D4C41" },
];

export default function SentEquipmentRows(props: {
  conversationId: string | null | undefined;
  /** 物件の鍵（候補の key）→ 選んだ答え */
  answers: Readonly<Record<string, { name: string; answer: SentEquipmentAnswer }>>;
  onChange: (key: string, v: { name: string; answer: SentEquipmentAnswer } | null) => void;
}) {
  const { conversationId, answers, onChange } = props;
  const [cands, setCands] = useState<ViewingPropertyCandidate[] | null>(null);
  const [error, setError] = useState("");
  const loadedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!conversationId || loadedRef.current === conversationId) return;
    loadedRef.current = conversationId;
    let cancelled = false;
    void (async () => {
      try {
        const r = await fetch(`/api/estimate-handoff?conversation_id=${encodeURIComponent(conversationId)}`, { headers: INTERNAL_AUTH_HEADER, cache: "no-store" });
        const d = await r.json() as { ok: boolean; handoff?: EstimateHandoff };
        if (cancelled) return;
        const list = d.ok && d.handoff ? viewingCandidatesFromChoice(d.handoff.choice) : [];
        // こちらが送った物件を先に（並びはそれぞれの中で今のまま）
        setCands([...list.filter((c) => OURS.has(c.source)), ...list.filter((c) => !OURS.has(c.source))]);
      } catch {
        if (!cancelled) { setCands([]); setError("送った物件を読み込めませんでした"); }
      }
    })();
    return () => { cancelled = true; };
  }, [conversationId]);

  if (!conversationId) return null;
  return (
    <div>
      <p className="mb-1 text-xs font-bold text-[#54656f]">送った物件ごとに設備の有無 <span className="text-red-400 ml-1">*</span></p>
      {cands === null ? (
        <p className="text-[11px] text-[#8696a0]">⏳ 送った物件を読み込み中...</p>
      ) : cands.length === 0 ? (
        <p className="text-[11px] text-[#8696a0]">{error || "この会話で送った物件の記録がありません"}</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {cands.map((c) => {
            const cur = answers[c.key]?.answer ?? null;
            return (
              <div key={c.key} className="flex items-center gap-1.5 rounded-lg border border-[#e5e7eb] px-1.5 py-1">
                {c.imageUrl ? (
                  <img src={c.imageUrl} alt="" className="h-7 w-7 shrink-0 rounded object-cover" />
                ) : (
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[#f0f2f5] text-[10px] text-[#8696a0]">資料</span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11px] font-bold text-[#3b4a54]">{c.label}</span>
                  <span className="block truncate text-[10px] text-[#8696a0]">{c.sourceLabel}</span>
                </span>
                {ANSWERS.map(({ key, color }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onChange(c.key, cur === key ? null : { name: c.label, answer: key })}
                    className="shrink-0 rounded-md border px-1.5 py-1 text-[10px] font-bold transition"
                    style={cur === key ? { border: `2px solid ${color}`, background: color + "14", color } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}
                  >{SENT_EQUIPMENT_ANSWER_LABEL[key]}</button>
                ))}
              </div>
            );
          })}
        </div>
      )}
      <p className="mt-1 text-[10px] text-[#8696a0]">資料で確かめた物件だけ選んでください（選ばなかった物件は文に入りません）。「資料に無い」の物件は文に入れず、送った後に 確認した→設備について へ案内します</p>
    </div>
  );
}
