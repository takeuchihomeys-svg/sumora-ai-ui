"use client";
// app/components/CheckResultAixOffer.tsx — 管理会社・代表に確認／交渉した結果を AIX【物件確認した】で送る誘い（入力欄の上の1行）
//   2026-12-11 作業員D（竹内さん「交渉の結果とかはAIXから送る部分なぜAIXで送るようになっていないのか 管理会社確認したから」・提案 86f45e86）。
//   当て方は app/lib/check-result-offer.ts。スイッチ（段・既定 off・画面は client-stages.ts の名簿で段を読む）:
//     CHECK_RESULT_AIX_OFFER＝確認の約束が開いている間の「確かめたらこちら」／STAFF_RESULT_TYPED_NUDGE＝返信の欄に結果を打ち始めた時のボタン。
//   どちらも off の時は何も出さない。押すと onOpen(check_pattern) で AIX【物件確認した】を話題のピッカーを選んだ状態で開く（打った文は消さない）。
import { useMemo, useState } from "react";
import { useClientStagesVersion } from "@/app/components/WantChips";
import {
  checkResultAixOfferOn, staffResultTypedNudgeOn, checkResultPickFromResultOn, checkResultOfferOf, staffResultTypedNudgeOf, checkResultOfferLabel, type OfferMsg,
} from "@/app/lib/check-result-offer";

export default function CheckResultAixOffer({ conversationId, messages, replyDraft, draftIsAi, onOpen }: {
  conversationId: string | null | undefined;
  messages: ReadonlyArray<OfferMsg>;
  replyDraft: string;
  draftIsAi: boolean;
  onOpen: (checkPattern: string | null, kind: "offer" | "nudge") => void;
}) {
  const stagesV = useClientStagesVersion();
  const offerOn = stagesV >= 0 && checkResultAixOfferOn(undefined, conversationId);
  const nudgeOn = stagesV >= 0 && staffResultTypedNudgeOn(undefined, conversationId);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const recent = useMemo(() => messages.slice(-12), [messages]);
  // 2026-12-12 作業員R2（CHECK_RESULT_PICK_FROM_RESULT・既定 off）: ピッカーを結果の文から読む
  const fromResult = stagesV >= 0 && checkResultPickFromResultOn(undefined, conversationId);
  const nudge = useMemo(() => (nudgeOn && replyDraft.trim().length >= 8 ? staffResultTypedNudgeOf(recent, replyDraft, draftIsAi, { fromResult }) : null), [nudgeOn, recent, replyDraft, draftIsAi, fromResult]);
  const offer = useMemo(() => (offerOn && !nudge ? checkResultOfferOf(recent, { text: replyDraft, isAi: draftIsAi }) : null), [offerOn, nudge, recent, replyDraft, draftIsAi]);
  const o = nudge ?? offer;
  const key = `${conversationId ?? ""}:${recent.length}:${o?.kind ?? ""}`;
  if (!o || dismissed === key) return null;
  const label = checkResultOfferLabel(o);
  const nudgeTone = o.kind === "nudge";
  return (
    <div className={`mb-1 flex items-center gap-2 rounded-xl border px-2 py-1.5 ${nudgeTone ? "border-orange-300 bg-orange-50" : "border-violet-200 bg-violet-50"}`}
      data-check-result-offer={o.kind} data-check-pattern={o.checkPattern ?? ""}>
      <span className={`min-w-0 flex-1 text-[11px] font-bold leading-tight ${nudgeTone ? "text-orange-800" : "text-violet-800"}`}>
        {nudgeTone ? "管理会社に確認・交渉した結果は AIX で送れます" : `確かめたらこちら${o.topic ? `（${o.topic}）` : ""}`}
      </span>
      <button type="button" onClick={() => onOpen(o.checkPattern, o.kind)}
        className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white active:opacity-80"
        style={{ background: nudgeTone ? "linear-gradient(135deg, #E65100, #FF9800)" : "linear-gradient(135deg, #6D28D9, #8B5CF6)" }}>
        AIX【{label}】{nudgeTone ? "で送る" : ""}
      </button>
      <button type="button" onClick={() => setDismissed(key)} className="shrink-0 text-[11px] font-bold text-[#999]" aria-label="閉じる">✕</button>
    </div>
  );
}
