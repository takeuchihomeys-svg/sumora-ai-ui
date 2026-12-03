// app/lib/current-property-name-repair.ts — 今の番の物件名の読み違いを、同じ会話の台帳（送った物件・AIX の物件名）の名前に寄せる（純関数・LLM/DB なし）
//   2026-12-02 作業員A（統括役の頼み・C の estimate-mixup-1202.md の B 型）: 見積書の「取り違え」9件のうち3件は同じ物件の名前の読み違いだった
//     24c92d53（画像の読み取り「西橘田」↔ 押した「西梅田」）・13f37ce2（資料の読み取り「南泉」↔「南巽」）・d88bc551（「イースト」↔「EAST」）。
//   寄せ方は物件ごとの記録の読み取りの寄せ（property-thread の PROPERTY_THREAD_OCR_REPAIR）と同じ線: 号室（3桁以上）が同じ・建物の名前の近さ 0.65 以上
//     （括弧の読み仮名を外して測る）・シリーズの番号（Ⅱ・Ⅲ）が同じ、の台帳の物件が1つだけの時に、その表記にする。カナと英字（イースト⇔EAST 等）はそろえてから測る。
//   当たる物が2つ以上・号室が無い・もう台帳の名前と同じ、は変えない（推測しない）。スイッチ CURRENT_PROPERTY_NAME_REPAIR（既定 off・段階で読む）・印 current_property_name_repair
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { splitPropertyName, buildingKeyOf } from "./customer-state";
import { seriesTokens } from "./own-property-match";
import { similarity } from "./property-name-match";

type Env = Record<string, string | undefined>;
export const currentPropertyNameRepairOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("CURRENT_PROPERTY_NAME_REPAIR", env, STAGE_OFF);

/** カナと英字の言い換え（物件名に多い語だけ・決まった表） */
const KANA_LATIN: ReadonlyArray<[RegExp, string]> = [
  [/イースト/g, "east"], [/ウエスト|ウェスト/g, "west"], [/ノース/g, "north"], [/サウス/g, "south"], [/タワー/g, "tower"],
  [/レジデンス/g, "residence"], [/コート/g, "court"], [/ハイツ/g, "heights"], [/テラス/g, "terrace"], [/ガーデン/g, "garden"],
  [/プレイス/g, "place"], [/スクエア/g, "square"], [/グラン(?!ド)/g, "gran"], [/ステージ/g, "stage"], [/パーク/g, "park"], [/シティ/g, "city"],
];
const canon = (b: string) => { let s = String(b ?? "").normalize("NFKC").replace(/[（(][^）)]*[）)]/g, "").toLowerCase(); for (const [re, to] of KANA_LATIN) s = s.replace(re, to); return s; };
const keyOf = (b: string) => buildingKeyOf(canon(b));

export type NameRepair = { value: string; repaired: boolean; from?: string };
export function repairNameToLedger(name: string | null | undefined, ledger: ReadonlyArray<string | null | undefined>): NameRepair | null {
  if (!name || !name.trim()) return null;
  const ref = splitPropertyName(name);
  if (!ref || !ref.room || ref.room.replace(/\D/g, "").length < 3) return { value: name, repaired: false };
  const refs = ledger.map((n) => (n ? splitPropertyName(n) : null)).filter((x): x is NonNullable<typeof x> => !!x);
  // 台帳と同じ建物（鍵が同じ）: 書き方まで同じなら変えない。カナと英字だけ違う（イースト⇔EAST）なら台帳の書き方にする
  const raw = (b: string) => String(b ?? "").normalize("NFKC").replace(/\s+/g, "").toLowerCase();
  const same = refs.find((r) => r.room === ref.room && keyOf(r.building) === keyOf(ref.building));
  if (same) return raw(same.building) === raw(ref.building) ? { value: name, repaired: false } : { value: same.display, repaired: true, from: name };
  const sr = seriesTokens(canon(ref.building));
  const cands = new Map<string, string>();
  for (const r of refs) {
    if (r.room !== ref.room) continue;
    if (seriesTokens(canon(r.building)) !== sr) continue;
    if (similarity(keyOf(ref.building), keyOf(r.building)) < 0.65) continue;
    cands.set(keyOf(r.building), r.display);
  }
  if (cands.size !== 1) return { value: name, repaired: false };
  const to = [...cands.values()][0];
  return { value: to, repaired: true, from: name };
}

/** brain-core から呼ぶ1つの口（2026-12-02: brain-core の大きな関数の上限）。off・寄せない時は v のまま。寄せた時は印 current_property_name_repair */
export function repairCurrentPropertyFor(v: string | null, ledger: ReadonlyArray<string | null | undefined>, marks: Record<string, number> | ((k: string, n: number) => void), conversationId?: string | null, env?: Env): string | null {
  try {
    if (!v || !currentPropertyNameRepairOn(env)) return v;
    const r = repairNameToLedger(v, ledger);
    if (!r?.repaired) return v;
    const put = typeof marks === "function" ? marks : (k: string, n: number) => { marks[k] = n; };
    put("current_property_name_repair", 1);
    console.log(JSON.stringify({ tag: "brain:current_property_name_repair", conversationId: conversationId ?? null }));
    return r.value;
  } catch { return v; }
}
