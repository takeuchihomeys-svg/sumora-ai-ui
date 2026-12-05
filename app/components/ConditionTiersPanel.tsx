"use client";
// app/components/ConditionTiersPanel.tsx — お客様の条件の段（第一希望・第二希望）を出す1つの部品（物件出しツールと LINE の会話の画面の両方で使う）
//   2026-12-05 作業員L 2代目（竹内さん 12/05 未明・統括役の頼み）。形は app/lib/condition-tiers-view.ts（純関数）。
//   GET /api/property-customers?id=<お客様> の condition_tiers を読む（1人の時だけサーバーが作る・PROPERTY_CONDITION_TIERS の段の中）。
//   NEXT_PUBLIC_CONDITION_TIERS_UI=on の時だけ出す（既定 off＝読みもしない）。段が無い・null の時は何も出さない。今の列の表示は変えない（下に足すだけ）
// ⚠ サーバー専用ライブラリを import しない（condition-tiers-view は純関数・型だけ）
import { useEffect, useState } from "react";
import { tiersViewOf, conditionTiersUiOn, type TiersView } from "../lib/condition-tiers-view";

type Props = { pcId: string | null | undefined; refreshKey?: string };

export default function ConditionTiersPanel({ pcId, refreshKey }: Props) {
  const on = conditionTiersUiOn();
  const [view, setView] = useState<TiersView | null>(null);
  useEffect(() => {
    if (!on || !pcId) { setView(null); return; }
    const ac = new AbortController();
    (async () => {
      try {
        const r = await fetch(`/api/property-customers?id=${encodeURIComponent(pcId)}`, { cache: "no-store", signal: ac.signal });
        if (!r.ok) return;
        const rows = (await r.json()) as Array<{ condition_tiers?: unknown }>;
        setView(tiersViewOf((rows?.[0]?.condition_tiers ?? null) as never));
      } catch { /* 出せない時は何も出さない */ }
    })();
    return () => ac.abort();
  }, [on, pcId, refreshKey]);
  if (!on || !view) return null;
  return (
    <div className="mt-2 rounded-xl border border-indigo-100 bg-indigo-50/60 px-3 py-2" onClick={(e) => e.stopPropagation()}>
      <p className="text-[9px] font-bold text-indigo-500 tracking-wide mb-1">条件の段（第一希望・第二希望）</p>
      {view.tiers.map((t) => (
        <div key={t.label} className="text-[11px] text-[#334] leading-relaxed">
          <span className={`font-bold ${t.label === "第一希望" ? "text-indigo-700" : "text-amber-700"}`}>{t.label}　</span>
          {[t.plans, t.size, t.rent].filter(Boolean).join("／") || "（段で変わる条件なし）"}
          {t.areaAdd && <span className="text-[#667]">／エリアに {t.areaAdd} も</span>}
          {t.relax && <span className="text-[#667]">／条件を1つ変えた物も</span>}
          {t.label === "第二希望" && t.changed.length > 0 && <span className="text-[#889]">（第一から替えた: {t.changed.join("・")}）</span>}
        </div>
      ))}
      {(view.areaBase || view.areaAdded.length > 0) && (
        <p className="text-[11px] text-[#334] leading-relaxed">
          <span className="font-semibold text-[#8696a0]">エリア　</span>{view.areaBase ?? "—"}
          {view.areaAdded.length > 0 && <span className="text-[#667]">（足した場所: {view.areaAdded.join("・")}）</span>}
        </p>
      )}
      {view.unsure.length > 0 && (
        <p className="text-[11px] text-rose-700 leading-relaxed"><span className="font-semibold">要確認　</span>{view.unsure.join("・")}</p>
      )}
    </div>
  );
}
