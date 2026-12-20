"use client";
// app/components/AixPropertyChoicePicker.tsx
// AIX【物件確認した】【見積書送る】の「この会話の AIX ツールの物件」から選ぶ一覧（2026-12-06 作業員A・竹内さん「AIX ツールの物件から選択できるようにする。そうすればより簡単に送れる」）。
//   値は GET /api/aix-property-choices（読むだけ）。まとめ方・札は app/lib/aix-property-choices.ts。押した後に何を入れるかは親（AixModal）が決める。
//   スイッチ NEXT_PUBLIC_AIX_PROPERTY_CHOICE（既定 off）は親が見る。⚠ サーバー専用ライブラリを import しない（型だけ）
import { useEffect, useRef, useState } from "react";
import type { AixPropertyChoice } from "../lib/aix-property-choices";
import { sendbackMarkOn, sendbackPreselectOn, sendbackPreselectKeys, sendbackLabel, type SendbackRoom } from "../lib/sendback-rooms";
import { useClientStagesVersion } from "./WantChips";

const INTERNAL_AUTH_HEADER = { Authorization: `Bearer ${process.env.NEXT_PUBLIC_INTERNAL_API_SECRET ?? ""}` };
const VISIBLE = 6;

export default function AixPropertyChoicePicker(props: {
  conversationId: string | null | undefined;
  /** 選ばれている物件の key（印に使う） */
  selectedKeys: ReadonlyArray<string>;
  onPick: (c: AixPropertyChoice, select: boolean) => void;
  title: string;
  note?: string;
  /** 物件ごとの右の小さな操作（見積書ツールで作る 等） */
  extra?: (c: AixPropertyChoice) => React.ReactNode;
  /**
   * 2026-12-10 作業員L2（竹内さん 19:40・aix_feature_suggestions 96dcbb67・AIX_CHOICE_SENDBACK_MARK 既定 off）: お客様が資料を送り返してきた部屋を色の枠で囲み上にまとめる（見積書の選ぶ所）。
   *   preselectMax: 先に選ぶ枠の数（AIX_CHOICE_SENDBACK_PRESELECT・一番新しい送り返しが全部当たり、件数が枠以内の時だけ。1件の時だけ渡す＝複数の枠は親の状態が1回ずつしか進まない）
   */
  sendback?: { preselectMax?: number };
}) {
  const { conversationId, selectedKeys, onPick } = props;
  const [list, setList] = useState<AixPropertyChoice[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const loadedRef = useRef<string | null>(null);
  const stagesV = useClientStagesVersion();
  const markOn = !!props.sendback && stagesV >= 0 && sendbackMarkOn();
  const [sb, setSb] = useState<{ rooms: SendbackRoom[]; latestItems: number } | null>(null);
  const sbLoadedRef = useRef<string | null>(null);
  const preselectedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!markOn || !conversationId || sbLoadedRef.current === conversationId) return;
    sbLoadedRef.current = conversationId;
    let cancelled = false;
    void fetch(`/api/sendback-rooms?conversation_id=${encodeURIComponent(conversationId)}`, { headers: INTERNAL_AUTH_HEADER, cache: "no-store" })
      .then((r) => r.json() as Promise<{ ok: boolean; rooms?: SendbackRoom[]; latestItems?: number }>)
      .then((d) => { if (!cancelled) setSb({ rooms: d.ok ? d.rooms ?? [] : [], latestItems: d.latestItems ?? 0 }); })
      .catch(() => { if (!cancelled) setSb({ rooms: [], latestItems: 0 }); });
    return () => { cancelled = true; };
  }, [markOn, conversationId]);
  const roomOf = (c: AixPropertyChoice): SendbackRoom | null =>
    (markOn && sb ? sb.rooms.find((r) => r.keys.includes(c.key) || (c.pickupId != null && r.pickupIds.includes(c.pickupId))) ?? null : null);
  // 先に選ぶ（確かな時だけ・会話ごとに1回・何も選ばれていない時）
  useEffect(() => {
    const max = props.sendback?.preselectMax ?? 0;
    if (!markOn || !sb || !list || !conversationId || max <= 0 || preselectedRef.current === conversationId || selectedKeys.length > 0 || !sendbackPreselectOn()) return;
    preselectedRef.current = conversationId;
    const keys = sendbackPreselectKeys(sb.rooms, sb.latestItems, max);
    const picks = list.filter((c) => { const r = sb.rooms.find((x) => x.keys.includes(c.key) || (c.pickupId != null && x.pickupIds.includes(c.pickupId))); return !!r && keys.includes(r.key); });
    const seen = new Set<string>();
    for (const c of picks) { const r = roomOf(c)!; if (seen.has(r.key)) continue; seen.add(r.key); onPick(c, true); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markOn, sb, list, conversationId]);

  useEffect(() => {
    if (!conversationId || loadedRef.current === conversationId) return;
    loadedRef.current = conversationId;
    let cancelled = false;
    void (async () => {
      try {
        const r = await fetch(`/api/aix-property-choices?conversation_id=${encodeURIComponent(conversationId)}`, { headers: INTERNAL_AUTH_HEADER, cache: "no-store" });
        const d = await r.json() as { ok: boolean; choices?: AixPropertyChoice[] };
        if (!cancelled) setList(d.ok ? d.choices ?? [] : []);
      } catch {
        if (!cancelled) { setList([]); setError("AIX ツールの物件を読み込めませんでした"); }
      }
    })();
    return () => { cancelled = true; };
  }, [conversationId]);

  if (!conversationId) return null;
  if (list === null) return <p className="mb-2 text-[10px] text-[#8696a0]">🏠 AIX ツールの物件を読み込み中…</p>;
  if (!list.length) return error ? <p className="mb-2 text-[10px] text-red-500">{error}</p> : null;
  // 送り返しの部屋を上にまとめる（並びはその中で今まで通り）
  const ordered = markOn && sb?.rooms.length ? [...list.filter((c) => roomOf(c)), ...list.filter((c) => !roomOf(c))] : list;
  const sbCount = markOn && sb ? new Set(list.map((c) => roomOf(c)?.key).filter(Boolean)).size : 0;
  const shown = open ? ordered : ordered.slice(0, Math.max(VISIBLE, sbCount));
  return (
    <div className="mb-2 rounded-xl border border-teal-200 bg-teal-50/60 p-2">
      <p className="mb-1 text-[11px] font-bold text-teal-800">{props.title}</p>
      {props.note && <p className="mb-1.5 text-[10px] text-teal-700">{props.note}</p>}
      {sbCount > 0 && <p className="mb-1.5 rounded bg-pink-50 px-1.5 py-1 text-[10px] font-bold text-pink-700">💌 お客様が送り返した部屋 {sbCount}件（ピンクの枠・上にまとめています）</p>}
      <div className="flex flex-col gap-1">
        {shown.map((c) => {
          const on = selectedKeys.includes(c.key);
          const sbRoom = roomOf(c);
          return (
            <div key={c.key} className="flex items-stretch gap-1">
              <button
                type="button"
                onClick={() => onPick(c, !on)}
                className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg border px-2 py-1.5 text-left active:opacity-70 ${on ? "border-teal-500 bg-teal-100" : "border-[#d1d7db] bg-white"} ${sbRoom ? "ring-2 ring-pink-500 ring-offset-1" : ""}`}
              >
                {c.imageUrls[0]
                  ? <img src={c.imageUrls[0]} alt="" className="h-9 w-9 shrink-0 rounded object-cover" />
                  : <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-[#eceff1] text-[14px]">🏠</span>}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-bold text-[#263238]">{on ? "✓ " : ""}{c.label}</span>
                  <span className="mt-0.5 flex flex-wrap gap-1">
                    {sbRoom && <span className="rounded bg-pink-100 px-1 text-[9px] font-bold text-pink-700">{sendbackLabel(sbRoom.at)}</span>}
                    {c.badges.map((b) => <span key={b} className="rounded bg-[#eceff1] px-1 text-[9px] text-[#546e7a]">{b}</span>)}
                    {c.pdfUrl && <span className="rounded bg-[#e3f2fd] px-1 text-[9px] text-[#1565c0]">PDF</span>}
                    {c.estimateImageUrl && <span className="rounded bg-[#fff3e0] px-1 text-[9px] text-[#e65100]">見積書あり</span>}
                  </span>
                </span>
              </button>
              {props.extra?.(c)}
            </div>
          );
        })}
      </div>
      {ordered.length > Math.max(VISIBLE, sbCount) && (
        <button type="button" onClick={() => setOpen((v) => !v)} className="mt-1 text-[10px] font-bold text-teal-700">
          {open ? "閉じる" : `他 ${ordered.length - Math.max(VISIBLE, sbCount)} 件を見る`}
        </button>
      )}
    </div>
  );
}
