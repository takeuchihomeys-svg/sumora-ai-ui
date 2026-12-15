"use client";
// app/components/PickupTalkPane.tsx — AIX ツール（ピックアップ・新着物件）の一番左に、そのお客様との LINE のトークを出す（読むだけ）
//
// 2026-12-16 竹内さん（統括役経由・そのまま）「ここ一番左側にそのお客さんとのラインのトークの部分でるようにして　ラインの内容わかるようにする
//   ラインとAIXツールの部分ちゃんとわかるようにできればより送りやすくなるので…今の状態だとAIXツールとラインてらしあわせるひつようがあるので
//   かなりつかいにくい　ここにいれればかなりつかいやすくなる」「最善の使いやすいようにする」
//   - 読むだけ（送る・消すは最初のタブ）。最新が下・開いたら一番下。画像・スタンプ・ファイル・AIX で送った文が分かる形・お客様とスタッフを左右で分ける
//   - 読み方は最初のタブ（app/page.tsx 2540 の messages の読み）と同じ公開キーの窓口。新着は 20秒ごと（見ていない画面では読まない）＋詳細の「更新」で読み直す
//   - トークの中の物件名（この画面の物件・送った物件）に印（app/lib/talk-property-marks.ts）。印を押すとその物件のカードへ（onPickName）。
//     カードの「💬 トークで話題」を押すと、その物件が最後に出た通へ（focus）
//   - 個人情報はログに出さない（失敗の時も件数・理由だけ）
import { useEffect, useMemo, useRef, useState } from "react";
import type React from "react";
import { supabase } from "@/app/lib/supabase";
import { talkPatterns, splitTalkMarks, talkMentions, talkKindOf, type TalkName } from "@/app/lib/talk-property-marks";

type Row = { id: string | number; sender: string; text: string | null; image_url: string | null; file_url: string | null; file_name: string | null; created_at: string; is_aix_generated: boolean | null };
const COLS = "id, sender, text, image_url, file_url, file_name, created_at, is_aix_generated";
const PAGE = 200;
const POLL_MS = 20_000;

const jst = (iso: string, opt: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", ...opt }).format(new Date(iso));
const dayOf = (iso: string) => jst(iso, { year: "numeric", month: "numeric", day: "numeric", weekday: "short" });
const timeOf = (iso: string) => jst(iso, { hour: "2-digit", minute: "2-digit" });

export default function PickupTalkPane({ conversationId, names, focus, onPickName, onPickBrought, broughtCount = 0, onMentions, refreshKey, header, status }: {
  conversationId: string;
  /** この画面の物件（ピックアップの物件・送った物件）。トークの中の名前に印を付ける */
  names: ReadonlyArray<TalkName>;
  /** その物件が最後に出た通へ動かす（key は talkNameKey・n は押す度に変える） */
  focus?: { key: string; n: number } | null;
  /** トークの印を押した時（物件の鍵） */
  onPickName?: (key: string) => void;
  /** 2026-12-16 W4（KB ad4efacc 案1）: お客様の持ち込み物件（確認の結果まだ）の印を押した時＝AIX【物件確認した】を開く。無ければ印は付けない色だけ */
  onPickBrought?: (key: string | null) => void;
  /** 持ち込み物件（確認の結果まだ）の数。画像で送られて名前がトークに無い時も上の段に出す */
  broughtCount?: number;
  /** トークに出た物件の鍵（カードの「💬 トークで話題」） */
  onMentions?: (keys: ReadonlySet<string>) => void;
  /** 詳細の「更新」で読み直す */
  refreshKey?: number;
  /** 2026-12-16 W4（KB ad4efacc 案2）: 上の段のすぐ下に置く物（いまの状況と次にやること） */
  status?: React.ReactNode;
  /** 上の段の左に置く物（一覧に戻る・閉じる） */
  header?: React.ReactNode;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [hasOlder, setHasOlder] = useState(false);
  const [flashId, setFlashId] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const atBottomRef = useRef(true);
  const convRef = useRef(conversationId);
  useEffect(() => { convRef.current = conversationId; }, [conversationId]);

  const scrollBottom = () => { const el = boxRef.current; if (el) el.scrollTop = el.scrollHeight; };

  // 開いた時・会話が変わった時・「更新」: 新しい方から PAGE 通を読んで並べ直し、一番下へ
  const fetchLatest = (conv: string) => supabase.from("messages").select(COLS).eq("conversation_id", conv).order("created_at", { ascending: false }).limit(PAGE);
  const applyLatest = (conv: string, res: { data: unknown[] | null; error: unknown }, keepScroll: boolean) => {
    if (convRef.current !== conv) return;
    setLoading(false);
    if (res.error) { setErr("トークを読めませんでした"); return; }
    setErr("");
    const list = ((res.data ?? []) as Row[]).slice().reverse();
    setRows(list);
    setHasOlder(list.length >= PAGE);
    if (!keepScroll || atBottomRef.current) requestAnimationFrame(scrollBottom);
  };
  const reload = () => { const conv = conversationId; void fetchLatest(conv).then((res) => applyLatest(conv, res, true)); };

  // 会話が変わる時は呼ぶ側が key={conversationId} で作り直す（前の会話のトークを残さない）
  useEffect(() => {
    const conv = conversationId;
    let cancelled = false;
    void fetchLatest(conv).then((res) => { if (!cancelled) applyLatest(conv, res, false); });
    return () => { cancelled = true; };
  }, [conversationId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!refreshKey) return;
    const conv = conversationId;
    let cancelled = false;
    void fetchLatest(conv).then((res) => { if (!cancelled) applyLatest(conv, res, true); });
    return () => { cancelled = true; };
  }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // 新着: 20秒ごとに一番新しい通より後だけ読む（見ていない画面では読まない）。下にいる時だけ一番下へ
  const lastAtRef = useRef<string | null>(null);
  useEffect(() => { lastAtRef.current = rows.length ? rows[rows.length - 1].created_at : null; }, [rows]);
  useEffect(() => {
    const timer = setInterval(async () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      const conv = convRef.current, since = lastAtRef.current;
      if (!since) return;
      const { data, error } = await supabase.from("messages").select(COLS).eq("conversation_id", conv).gt("created_at", since).order("created_at", { ascending: true }).limit(100);
      if (error || !data?.length || convRef.current !== conv) return;
      setRows((prev) => { const seen = new Set(prev.map((r) => String(r.id))); return [...prev, ...(data as Row[]).filter((r) => !seen.has(String(r.id)))]; });
      if (atBottomRef.current) requestAnimationFrame(scrollBottom);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [conversationId]);

  const loadOlder = async () => {
    if (!rows.length) return;
    const conv = conversationId, el = boxRef.current, before = el ? el.scrollHeight - el.scrollTop : 0;
    const { data, error } = await supabase.from("messages").select(COLS).eq("conversation_id", conv).lt("created_at", rows[0].created_at).order("created_at", { ascending: false }).limit(PAGE);
    if (error || convRef.current !== conv) return;
    const older = ((data ?? []) as Row[]).slice().reverse();
    setHasOlder(older.length >= PAGE);
    setRows((prev) => [...older, ...prev]);
    requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - before; });
  };

  const pats = useMemo(() => talkPatterns(names), [names]);
  const mentions = useMemo(() => talkMentions(rows.map((r) => r.text), pats), [rows, pats]);
  const mentionKey = [...mentions.keys()].sort().join("|");
  useEffect(() => { onMentions?.(new Set(mentions.keys())); }, [mentionKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // カードから「この物件がトークのどこで出たか」: 最後に出た通へ動かして光らせる
  useEffect(() => {
    if (!focus) return;
    const i = mentions.get(focus.key);
    if (i == null || !rows[i]) return;
    const id = String(rows[i].id);
    const el = boxRef.current?.querySelector(`[data-talk-id="${CSS.escape(id)}"]`) as HTMLElement | null;
    if (el) requestAnimationFrame(() => { el.scrollIntoView({ block: "center", behavior: "smooth" }); setFlashId(id); setTimeout(() => setFlashId((x) => (x === id ? null : x)), 1800); });
  }, [focus?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  const named = useMemo(() => pats.filter((p) => mentions.has(p.key)), [pats, mentions]);
  return (
    <div className="flex h-full min-h-0 flex-col bg-[#8cabd9]/15">
      <div className="flex shrink-0 items-center gap-2 border-b border-[#dfe5e7] bg-white px-3 py-2">
        {header}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-bold text-[#111b21]">💬 LINE のトーク</div>
          <div className="text-[10px] text-[#78909c]">読むだけ・送るのは右の AIX から{rows.length ? `・${rows.length}通` : ""}</div>
        </div>
        <button onClick={reload} className="shrink-0 text-xs font-bold text-[#1565C0]">{loading ? "…" : "更新"}</button>
      </div>
      {status}
      {broughtCount > 0 && onPickBrought && (
        <div className="flex shrink-0 items-center gap-2 border-b border-[#ffcc80] bg-[#fff3e0] px-3 py-1.5">
          <span className="min-w-0 flex-1 text-[11px] font-bold text-[#bf360c]">📥 お客様の持ち込み物件 {broughtCount}件（確認の結果まだ）</span>
          <button onClick={() => onPickBrought(null)} className="shrink-0 rounded-full border border-[#ff9800] bg-white px-2 py-0.5 text-[11px] font-bold text-[#e65100]">AIX 物件確認した ›</button>
        </div>
      )}
      {named.length > 0 && (
        <div className="flex shrink-0 flex-wrap gap-1 border-b border-[#e9edef] bg-[#fafbfc] px-2 py-1.5" title="押すとトークの中のその物件の最後の通へ動きます">
          <span className="self-center text-[10px] text-[#78909c]">トークに出た物件:</span>
          {named.map((p) => (
            <button key={p.key} onClick={() => { const i = mentions.get(p.key); const id = i != null ? String(rows[i]?.id) : null; const el = id ? boxRef.current?.querySelector(`[data-talk-id="${CSS.escape(id)}"]`) as HTMLElement | null : null; if (el && id) { el.scrollIntoView({ block: "center", behavior: "smooth" }); setFlashId(id); setTimeout(() => setFlashId((x) => (x === id ? null : x)), 1800); } if (p.brought && onPickBrought) onPickBrought(p.key); else onPickName?.(p.key); }}
              className="max-w-full truncate rounded-full px-2 py-[2px] text-[10px] font-bold" style={p.brought && onPickBrought ? { background: "#fff3e0", color: "#bf360c", border: "1px solid #ffb74d" } : p.sent ? { background: "#e8f5e9", color: "#1b5e20", border: "1px solid #a5d6a7" } : { background: "#e3f2fd", color: "#0d47a1", border: "1px solid #90caf9" }}>
              {p.brought && onPickBrought ? "📥 " : p.sent ? "✓ " : ""}{p.name}
            </button>
          ))}
        </div>
      )}
      <div ref={boxRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 py-3"
        onScroll={(e) => { const el = e.currentTarget; atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
        {hasOlder && <div className="mb-2 text-center"><button onClick={() => void loadOlder()} className="rounded-full border border-[#cfd8dc] bg-white px-3 py-1 text-[11px] font-bold text-[#1565C0]">前の通を読む</button></div>}
        {loading && !rows.length && <div className="py-10 text-center text-xs text-[#90a4ae]">トークを読み込み中…</div>}
        {err && <div className="mx-2 my-3 rounded-lg bg-[#fff3e0] px-3 py-2 text-xs text-[#e65100]">{err}</div>}
        {!loading && !err && !rows.length && <div className="py-10 text-center text-xs text-[#90a4ae]">まだトークがありません</div>}
        <div className="flex flex-col gap-1.5">
          {rows.map((r, idx) => {
            const day = dayOf(r.created_at);
            const showDay = idx === 0 || dayOf(rows[idx - 1].created_at) !== day;
            const mine = r.sender !== "customer";
            const kind = talkKindOf(r.text, r.image_url, r.file_url);
            const id = String(r.id);
            const segs = kind === "text" ? splitTalkMarks(r.text, pats) : [];
            return (
              <div key={id} data-talk-id={id}>
                {showDay && <div className="my-2 text-center"><span className="rounded-full bg-black/10 px-2.5 py-0.5 text-[10px] text-[#455a64]">{day}</span></div>}
                <div className={`flex items-end gap-1 ${mine ? "flex-row-reverse" : ""}`}>
                  <div className={`max-w-[82%] rounded-2xl px-2.5 py-1.5 text-[12.5px] leading-relaxed shadow-sm transition-shadow ${flashId === id ? "ring-2 ring-[#ffb300]" : ""}`}
                    style={mine ? { background: r.is_aix_generated ? "#e8f0fe" : "#d9fdd3", borderTopRightRadius: 4 } : { background: "#fff", borderTopLeftRadius: 4 }}>
                    {mine && r.is_aix_generated && <div className="mb-0.5 text-[9px] font-bold text-[#3949ab]">AIX で送信</div>}
                    {kind === "image" && (r.image_url
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <a href={r.image_url} target="_blank" rel="noreferrer"><img src={r.image_url} alt="画像" loading="lazy" className="max-h-48 max-w-full rounded-lg object-contain" /></a>
                      : <span className="text-[#78909c]">🖼 画像</span>)}
                    {kind === "sticker" && <span className="text-[#78909c]">🙂 スタンプ</span>}
                    {kind === "file" && (r.file_url ? <a href={r.file_url} target="_blank" rel="noreferrer" className="font-bold text-[#1565C0] underline">📎 {r.file_name || "ファイル"}</a> : <span className="text-[#78909c]">📎 {(r.text ?? "").replace(/^\[ファイル\]\s*/, "") || "ファイル"}</span>)}
                    {kind === "other" && <span className="text-[#78909c]">{r.text}</span>}
                    {kind === "text" && (
                      <div className="whitespace-pre-wrap break-words text-[#111b21]">
                        {segs.map((s, i) => s.key
                          ? <button key={i} onClick={() => { if (s.brought && onPickBrought) onPickBrought(s.key!); else onPickName?.(s.key!); }} title={s.brought && onPickBrought ? "お客様の持ち込み物件（確認の結果まだ）→ AIX【物件確認した】を開く" : "この物件のカードへ"} className="rounded px-0.5 font-bold underline decoration-dotted underline-offset-2" style={s.brought && onPickBrought ? { background: "#ffe0b2", color: "#bf360c" } : s.sent ? { background: "#c8e6c9", color: "#1b5e20" } : { background: "#bbdefb", color: "#0d47a1" }}>{s.text}</button>
                          : <span key={i}>{s.text}</span>)}
                      </div>
                    )}
                  </div>
                  <span className="mb-0.5 shrink-0 text-[9px] text-[#667781]">{timeOf(r.created_at)}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="shrink-0 border-t border-[#e9edef] bg-white px-3 py-1 text-[10px] text-[#90a4ae]">
        <span className="mr-2 rounded px-1" style={{ background: "#c8e6c9", color: "#1b5e20" }}>送った物件</span>
        <span className="mr-2 rounded px-1" style={{ background: "#bbdefb", color: "#0d47a1" }}>この画面の物件</span>
        {onPickBrought && broughtCount > 0 && <span className="mr-2 rounded px-1" style={{ background: "#ffe0b2", color: "#bf360c" }}>持ち込み（確認まだ）</span>}
        印を押すとカードへ{onPickBrought && broughtCount > 0 ? "・持ち込みは物件確認へ" : ""}
      </div>
    </div>
  );
}
