"use client";
// app/components/SendbackRoomsBar.tsx — AIX ツール（売上サポ＝PickupReview）の上に「💌 お客様が送り返した部屋」をまとめ、部屋ごとに 🧾 見積書作成 を並べる
//   2026-12-10 作業員L2（竹内さん 19:40・aix_feature_suggestions 96dcbb67「見積書作成のところでAIXツールから選ぶのときに ４部屋分かりやすく色で囲むなど、
//   AIXツールで見積書作成するのも作成しやすくする」・はるか effba46a）。読みは GET /api/sendback-rooms（当て方は app/lib/sendback-rooms.ts）。
//   スイッチ AIX_CHOICE_SENDBACK_MARK（段・既定 off・画面は client-stages.ts の名簿で段を読む）。off の時は何も出さず読みもしない。
//   onIds: 当たった売上サポの行の id（親が物件の札をピンクの枠で囲む）
import { useEffect, useRef, useState } from "react";
import PickupEstimateButton from "@/app/components/PickupEstimateButton";
import { useClientStagesVersion } from "@/app/components/WantChips";
import { sendbackMarkOn, sendbackLabel, type SendbackRoom } from "@/app/lib/sendback-rooms";

const INTERNAL_AUTH_HEADER = { Authorization: `Bearer ${process.env.NEXT_PUBLIC_INTERNAL_API_SECRET ?? ""}` };

export default function SendbackRoomsBar({ conversationId, onIds, onGo }: {
  conversationId: string | null | undefined;
  onIds: (ids: ReadonlySet<number>) => void;
  onGo: (href: string) => void;
}) {
  const stagesV = useClientStagesVersion();
  const on = stagesV >= 0 && sendbackMarkOn();
  const [rooms, setRooms] = useState<SendbackRoom[]>([]);
  const loadedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!on || !conversationId || loadedRef.current === conversationId) return;
    loadedRef.current = conversationId;
    let cancelled = false;
    void fetch(`/api/sendback-rooms?conversation_id=${encodeURIComponent(conversationId)}`, { headers: INTERNAL_AUTH_HEADER, cache: "no-store" })
      .then((r) => r.json() as Promise<{ ok: boolean; rooms?: SendbackRoom[] }>)
      .then((d) => {
        if (cancelled) return;
        const rs = d.ok ? d.rooms ?? [] : [];
        setRooms(rs);
        onIds(new Set(rs.flatMap((r) => r.pickupIds)));
      })
      .catch(() => { if (!cancelled) { setRooms([]); onIds(new Set()); } });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, conversationId]);
  if (!on || !rooms.length) return null;
  return (
    <div className="mx-3 mt-2 shrink-0 rounded-xl px-2.5 py-2" style={{ border: "2px solid #e91e63", background: "#fce4ec" }} data-sendback-rooms={rooms.length}>
      <div className="mb-1 text-[11px] font-bold" style={{ color: "#ad1457" }}>💌 お客様が送り返した部屋 {rooms.length}件（下の札もピンクの枠で囲んでいます）</div>
      <div className="flex flex-col gap-1">
        {rooms.map((r) => (
          <div key={r.key} className="flex items-center gap-2 rounded-lg bg-white px-2 py-1" style={{ border: "1px solid #f48fb1" }}>
            <span className="min-w-0 flex-1 truncate text-[12px] font-bold text-[#263238]">{r.name}{r.room ? ` ${r.room}` : ""}</span>
            <span className="shrink-0 text-[9px] font-bold" style={{ color: "#ad1457" }}>{sendbackLabel(r.at).replace("💌 ", "")}</span>
            {r.pickupIds.length > 0
              ? <PickupEstimateButton conversationId={conversationId ?? null} pickupId={r.pickupIds[0]} onGo={onGo} />
              : <span className="shrink-0 text-[9px] text-[#90a4ae]">売上サポの行なし</span>}
          </div>
        ))}
      </div>
    </div>
  );
}
