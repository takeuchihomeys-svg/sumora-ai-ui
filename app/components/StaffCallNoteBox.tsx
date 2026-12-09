"use client";
// app/components/StaffCallNoteBox.tsx — 「📞 電話の内容を入れる」ボタンと入力の箱（AIX のボタンの並びに常に出す）
//   2026-12-10 竹内さんの決定（KB P1「電話の後はスタッフが内容を入れる」）・統括役の頼み（作業員L2代目）:
//     ① ボタン → 箱（何を確かめたか／どの部屋／結果の自由記述）→ 保存（POST /api/staff-call-note・お客様のメモの callnote: の行）
//     ② 確認の札（作業員F の check-tag・開いている確認）がある会話では autoOpenKey を渡す → 箱を最初から開いて目立たせる（同じ札では1回だけ）
//   保存と画面は既定 on（NEXT_PUBLIC_STAFF_CALL_NOTE_UI=off で出さない）。材料に載せるのはサーバーの STAFF_CHECK_NOTE_MATERIAL（既定 off）
// ⚠ サーバー専用ライブラリを import しない（staff-call-note.ts は純関数）
import { useEffect, useRef, useState } from "react";
import {
  CALL_NOTE_OBJECT_CHOICES, CALL_NOTE_OBJECT_CHARS, CALL_NOTE_PROPERTY_CHARS, CALL_NOTE_RESULT_CHARS,
  staffCallNoteUiEnabled, type StaffCallNote,
} from "../lib/staff-call-note";

type Props = {
  conversationId: string;
  authHeader: Record<string, string>;
  /** 確認の札が開いている時の札の id など（値が変わった時に1回だけ箱を開く・null で何もしない） */
  autoOpenKey?: string | null;
  /** 札の中身（「〇〇の募集状況を確認」等・箱の上に出す） */
  openHint?: string | null;
  /** 何を確かめるかの初めの値（札から） */
  defaultObject?: string | null;
  /** どの部屋の初めの値（札から） */
  defaultProperty?: string | null;
};

const JST = 9 * 3600_000;
const mdHm = (iso: string) => { const t = Date.parse(iso); if (!Number.isFinite(t)) return ""; const d = new Date(t + JST); return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };

export default function StaffCallNoteBox({ conversationId, authHeader, autoOpenKey = null, openHint = null, defaultObject = null, defaultProperty = null }: Props) {
  const [open, setOpen] = useState(false);
  const [object, setObject] = useState("");
  const [property, setProperty] = useState("");
  const [result, setResult] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [notes, setNotes] = useState<StaffCallNote[]>([]);
  const openedKeyRef = useRef<string | null>(null);
  const highlight = !!autoOpenKey;

  // 会話が変わったら入力を空にする
  useEffect(() => { setObject(""); setProperty(""); setResult(""); setMsg(""); setNotes([]); setOpen(false); }, [conversationId]);

  // ② 札が開いている会話では最初から開く（同じ札では1回だけ）
  useEffect(() => {
    if (!autoOpenKey || openedKeyRef.current === `${conversationId}:${autoOpenKey}`) return;
    openedKeyRef.current = `${conversationId}:${autoOpenKey}`;
    setObject((v) => v || (defaultObject ?? ""));
    setProperty((v) => v || (defaultProperty ?? ""));
    setOpen(true);
  }, [autoOpenKey, conversationId, defaultObject, defaultProperty]);

  // 開いた時に最近の記録を読む
  useEffect(() => {
    if (!open || !conversationId) return;
    const ac = new AbortController();
    fetch(`/api/staff-call-note?conversation_id=${encodeURIComponent(conversationId)}`, { headers: authHeader, cache: "no-store", signal: ac.signal })
      .then((r) => r.json() as Promise<{ ok: boolean; notes?: StaffCallNote[] }>)
      .then((d) => { if (d.ok) setNotes(d.notes ?? []); })
      .catch(() => { /* 読めない時は出さない */ });
    return () => ac.abort();
  }, [open, conversationId, authHeader]);

  if (!staffCallNoteUiEnabled()) return null;

  const save = async () => {
    if (!result.trim() || saving) return;
    setSaving(true); setMsg("");
    try {
      const r = await fetch("/api/staff-call-note", {
        method: "POST", headers: { "Content-Type": "application/json", ...authHeader },
        body: JSON.stringify({ conversation_id: conversationId, object: object.trim() || null, property: property.trim() || null, result: result.trim() }),
      });
      const d = await r.json().catch(() => ({})) as { ok?: boolean; error?: string; at?: string };
      if (!r.ok || !d.ok) { setMsg(d.error === "同じ中身がある" ? "同じ内容はもう保存されています" : `保存できませんでした（${d.error ?? `HTTP ${r.status}`}）`); return; }
      const at = d.at ?? new Date().toISOString();
      const text = [object.trim() ? `${object.trim()}を確認` : "", property.trim() ? `（${property.trim()}）` : ""].join("");
      setNotes((prev) => [{ at, text: text ? `${text}: ${result.trim()}` : result.trim(), object: object.trim() || null, propertyName: property.trim() || null }, ...prev].slice(0, 5));
      setResult(""); setMsg("保存しました（スタッフだけが知る情報として残ります）");
    } catch (e) {
      setMsg(`保存できませんでした（${e instanceof Error ? e.message : String(e)}）`);
    } finally { setSaving(false); }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold shadow-sm active:scale-95 transition-all duration-75 ${
          highlight ? "border-[#1E88E5] bg-[#E3F2FD] text-[#1565C0] ring-2 ring-[#1E88E5] ring-offset-1" : "border-[#d1d7db] bg-white text-[#111b21]"
        }`}
        title="電話で確かめた事を入れる（スタッフだけが知る情報）"
      >
        📞 電話の内容を入れる
      </button>
      {open && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/30" onClick={() => setOpen(false)}>
          <div className={`w-full max-w-lg rounded-t-2xl bg-white p-4 shadow-xl ${highlight ? "border-t-4 border-[#1E88E5]" : ""}`} onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-bold text-[#111b21]">📞 電話の内容を入れる</p>
              <button type="button" onClick={() => setOpen(false)} className="text-xs text-[#54656f]">閉じる</button>
            </div>
            {highlight && openHint && (
              <p className="mb-2 rounded-lg bg-[#E3F2FD] px-2 py-1 text-[11px] text-[#1565C0]">確認の札: {openHint}</p>
            )}
            <p className="mb-1 text-xs font-bold text-[#54656f]">何を確かめたか</p>
            <div className="mb-1.5 flex flex-wrap gap-1">
              {CALL_NOTE_OBJECT_CHOICES.map((c) => (
                <button key={c} type="button" onClick={() => setObject(c)}
                  className={`rounded-full border px-2 py-0.5 text-[11px] ${object === c ? "border-[#4CAF50] bg-[#E8F5E9] text-[#2E7D32]" : "border-[#d1d7db] text-[#54656f]"}`}>{c}</button>
              ))}
            </div>
            <input value={object} onChange={(e) => setObject(e.target.value.slice(0, CALL_NOTE_OBJECT_CHARS))} placeholder="例：募集状況"
              className="mb-2 w-full rounded-xl border border-[#d1d7db] px-3 py-1.5 text-sm outline-none focus:border-[#4CAF50]" />
            <p className="mb-1 text-xs font-bold text-[#54656f]">どの部屋 <span className="font-normal text-[#90a4ae]">（任意）</span></p>
            <input value={property} onChange={(e) => setProperty(e.target.value.slice(0, CALL_NOTE_PROPERTY_CHARS))} placeholder="例：〇〇マンション 302号室"
              className="mb-2 w-full rounded-xl border border-[#d1d7db] px-3 py-1.5 text-sm outline-none focus:border-[#4CAF50]" />
            <p className="mb-1 text-xs font-bold text-[#54656f]">結果</p>
            <textarea value={result} onChange={(e) => setResult(e.target.value.slice(0, CALL_NOTE_RESULT_CHARS))} rows={3}
              placeholder="例：募集中・2月1日から入居可・申込は先着順"
              className="w-full rounded-xl border border-[#d1d7db] px-3 py-2 text-sm outline-none focus:border-[#4CAF50]" />
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-[11px] text-[#54656f]">{msg}</span>
              <button type="button" onClick={save} disabled={!result.trim() || saving}
                className="shrink-0 rounded-full bg-[#4CAF50] px-4 py-1.5 text-xs font-bold text-white disabled:opacity-40">{saving ? "保存中…" : "保存"}</button>
            </div>
            {notes.length > 0 && (
              <div className="mt-3 border-t border-[#e9edef] pt-2">
                <p className="mb-1 text-[11px] font-bold text-[#54656f]">この会話の電話の記録</p>
                {notes.map((n, i) => (
                  <p key={`${n.at}-${i}`} className="text-[11px] text-[#54656f]">{mdHm(n.at)} {n.text}</p>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
