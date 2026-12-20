// app/lib/same-building-focus.ts — 建物の名前だけ（号室なし）の言及が同じ建物の複数のお部屋に当たった時、今話しているお部屋に絞る（純関数・DB/LLM なし）
//
// 2026-12-10 作業員F（竹内さん 12/10「AIX の申込へで申込確定される部分だったのに判断できていなかった・かなりチャンスの部分・原因見つけて改善」・統括役）:
//   はたけ 54f412ce 17:27「内覧なくて大丈夫ですよ。」。竹内さんの前の文「スプランディッド大阪EAST最短のご入居日について…」は建物の名前だけで、
//   物件ごとの台帳（property-thread.roomsNamedIn）が同じ建物の 902号室（お客様が 12/9 に入居日を聞いた・内覧の記録あり）と 202号室（12/7 に資料を送っただけ）の
//   両方に当てた → 主語の無い発言の ▶ が「決まらない（候補 902・202）・どのお部屋か確かめる」→ ブレインは current_property=null・「お部屋は未確定」→
//   AIX【申込へ】でなく「どのお部屋でお進めされるか」を聞く下書き。竹内さんは申込フォーマットを送り審査中。
//   直し: 同じ建物の複数のお部屋に当たり、文に号室が無い時は、言及の前 14日に「話している出来事」（お客様の質問・持ち込み・内覧・オススメ・見積・確認・結果）が
//   あるお部屋が1つだけならそのお部屋に絞る（資料を送っただけのお部屋は外す）。号室が文にあればその号室。決まらなければ今まで通り全部（推測で1つにしない）。
//   PROPERTY_THREAD_SAME_BUILDING_FOCUS（段の表・既定 off）。決めるのはブレイン（材料の ▶ が1件になるだけ）。

type Ev = { kind: string; at: string; by?: string };
type Room = { ref: { buildingKey: string; room?: string | null }; events: Ev[] };

const LIVE_KINDS: ReadonlySet<string> = new Set(["customer_ask", "customer_shared", "viewing_offered", "viewing_set", "recommended", "estimate",
  "check_available", "check_alternative", "check_vacating", "check_ended", "staff_negotiating", "staff_checking", "staff_result"]);
const ms = (s: string) => Date.parse(s);
const normRoom = (s: string) => s.normalize("NFKC").replace(/^0+/, "");

/** 同じ建物の複数のお部屋に当たった言及を、今話しているお部屋に絞る（絞れなければそのまま） */
export function narrowSameBuilding<T extends Room>(named: readonly T[], text: string, at: string): T[] {
  if (named.length < 2) return [...named];
  const bk = named[0].ref.buildingKey;
  if (!named.every((r) => r.ref.buildingKey === bk)) return [...named];
  // 号室が文にある → その号室（3〜4桁の数字・前後が数字でない）
  const t = String(text ?? "").normalize("NFKC");
  const nums = new Set((t.match(/(?<![0-9])[0-9]{3,4}(?![0-9])/g) ?? []).map(normRoom));
  const byNo = named.filter((r) => r.ref.room && nums.has(normRoom(String(r.ref.room))));
  if (byNo.length === 1) return byNo;
  if (byNo.length > 1) return byNo;
  const t0 = ms(at), from = t0 - 14 * 86_400_000;
  const live = named.filter((r) => r.events.some((e) => LIVE_KINDS.has(e.kind) && e.by !== "inferred" && ms(e.at) < t0 && ms(e.at) >= from));
  return live.length === 1 ? live : [...named];
}
