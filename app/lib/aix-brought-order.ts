// app/lib/aix-brought-order.ts — AIX【物件確認した】を開いた時の物件名の先入れの並べ方（純関数・DB に触らない）
//
// 2026-12-25 作業員W1（台帳 #1662・提案タブ d29406b8（承認済み）・0af039d7・竹内さんの決め d2ea9e87「AIXの物件確認したの物件判断する部分かなり弱いので強化する」）
//   #1662 の分け（12/24 夜・本番の記録から開いた時の台帳を作り直して比べた・dry）:
//     先入れ→別の物件に直した 27通 ＝ 確かめ済みが残る 7・古い順 9・今どれか（持ち込みの外）10・その他 1
//     先入れなし→人が入れた 29通（30日）＝ 台帳に無い 21・こちらが送った物件 8（▶ 3）
//     直した先が台帳の ▶（その番の物件）だった通 9（① 6・② 3）＝台帳は今の物件を分かっていたのに、先入れは送ってきた順の1件目を使った
//   直し（統括役 12/24 23時に 1〜3 を承認・どれを入れるかは本番の記録 86通の前後で決める）:
//     1 ▶ が持ち込みの中にあれば先頭へ（turnFirst）。無ければ今の並び（送ってきた順）。一番新しい持ち込みを先頭にする形（newestFirst）は測る用に残す
//     2 確かめ済み（AIX の確認の結果・手打ちの報告の印がある部屋）を外す（dropChecked）
//     3 持ち込みが無い時は ▶ のこちらの物件（送った・オススメした物件）を先入れの候補に（oursWhenEmpty・件数には数えない）
//   画面（AixModal・use client）からは import しない（サーバーの読み aix-brought-prefill-server.ts が使う）。switch-stage と node: は読まない。
//   本番の記録で前後を数えた（12/25 3時・10/01〜の物件確認した 328通・欄の値のある 262通・読むだけ・一時の台本・LLM 0・物件名は出さない）:
//     今（持ち込みの名前のある1件目＋名前の埋め CHECK_NAME_FILL）85/262 に対して
//       3 持ち込みが無い時は ▶ のこちら（埋めの後）: 89（新しく当たる 4・新しく外れる 0・空で送った通に新しく入る 2）
//         ただし画面がこの先入れを使うのは 物件あった／なかった だけ（AixModal の brought の useEffect の型の門）。型で数え直すと
//         新しく当たる 2（物件あった 2・残り 2 は内装写真＝画面が使わない）・空で送った通に新しく入る 0（2通は管理会社の確認の型＝画面が使わない）・新しく外れる 0
//         → AIX_BROUGHT_OURS_EMPTY 既定 on（10/28 の決め「新しく外れる 0 なら既定 on」）。埋めの前に置いても同じ
//       1 ▶ を先頭: 89（+5・−1・6通とも 物件あった／なかった）→ AIX_BROUGHT_TURN_FIRST 既定 off（外れる1通を確かめてから上げる）。1＋3: 93（+9・−1・画面の型では +7・−1）
//       物差しの型（10/01〜の物件確認した 329通・試験の会話を含む）: 物件あった 238・なかった 68・ほかの型 23（内装写真 6・管理会社の確認 12・ほか 5＝この先入れの外）
//       1 の「▶ が無ければ一番新しい持ち込み」: 85（+13・−9）→ 使わない（測る用の newestFirst のまま・スイッチにしない）
//       2 確かめ済みを外す: 持ち込みの後の印だけ（after_share）は差0・全部の印（any）は 80（+6・−7）→ 配線しない（opts の dropChecked は測る用に残す）
import type { PropertyThreadState, PtRoom } from "./property-thread";
import { cleanBroughtName, type BroughtPrefill, type BroughtRoom } from "./aix-brought-prefill";
import { stagedOnGlobal } from "./staged-global";

export type BroughtOrderOpts = {
  /** 1: ▶（その番の物件）が持ち込みの中にあれば先頭へ */
  turnFirst?: boolean;
  /** ▶ が無い時に一番新しい持ち込みを先頭へ（測る用・既定では使わない） */
  newestFirst?: boolean;
  /** 2: 確かめ済みの部屋を外す。any＝確認の印が1つでもあれば・after_share＝持ち込みの後に確認した印がある時だけ */
  dropChecked?: false | "any" | "after_share";
  /** 3: 持ち込みが無い時に ▶ のこちらの物件を候補に */
  oursWhenEmpty?: boolean;
};

export type BroughtOrdered = BroughtPrefill & {
  /** 先頭を決めた訳: turn_target＝▶ が持ち込みの中にあった・newest＝一番新しい持ち込み・as_is＝今まで通り（送ってきた順） */
  via: "turn_target" | "newest" | "as_is";
  /** 外した確かめ済みの部屋の数 */
  dropped: number;
  /** 持ち込みが無い時の ▶ のこちらの物件（無ければ null・件数には入れない） */
  ours: { name: string; key: string } | null;
};

/** 確認の結果を返した印（AIX【物件確認した】の4つ・手打ちの報告） */
const CHECKED_KINDS = new Set(["check_available", "check_vacating", "check_ended", "check_alternative", "staff_result"]);

/** ▶ の部屋の鍵（引用か名指しの今の番の物件・主語の抜けた番の1件の指し先。推定 inferred は入れない） */
export function turnRoomKeys(s: PropertyThreadState | null | undefined): string[] {
  if (!s) return [];
  const out: string[] = [];
  for (const t of s.turnTargets ?? []) if ((t.by === "quote" || t.by === "named") && t.roomKey && !out.includes(t.roomKey)) out.push(t.roomKey);
  const ref = s.turnReferent;
  if (ref && ref.kind === "one" && ref.roomKey && !out.includes(ref.roomKey)) out.push(ref.roomKey);
  return out;
}

/** この部屋は確かめ済みか（after_share＝持ち込みの時刻より後に確認の印がある時だけ） */
export function roomChecked(r: PtRoom | null | undefined, mode: "any" | "after_share", sharedAt?: string | null): boolean {
  if (!r) return false;
  return r.events.some((e) => CHECKED_KINDS.has(e.kind) && (mode === "any" || !sharedAt || e.at > sharedAt));
}

const moveToFront = <T>(xs: T[], i: number): T[] => (i <= 0 ? xs : [xs[i], ...xs.slice(0, i), ...xs.slice(i + 1)]);

/**
 * 持ち込みの並べ直し（broughtForCheck の結果と同じ台帳から）。鍵（key）の無い持ち込みは並べ直しの対象にしない（今の並びのまま）。
 *   opts を全部 false にすると入れた物と同じ（件数も同じ）。
 */
export function orderBroughtForPrefill(b: BroughtPrefill, s: PropertyThreadState | null | undefined, opts: BroughtOrderOpts = {}): BroughtOrdered {
  let rooms: BroughtRoom[] = [...b.rooms];
  let dropped = 0;
  let via: BroughtOrdered["via"] = "as_is";
  let ours: BroughtOrdered["ours"] = null;
  if (!s) return { ...b, rooms, via, dropped, ours };
  const byKey = new Map(s.rooms.map((r) => [r.key, r] as const));
  if (opts.dropChecked) {
    const mode = opts.dropChecked;
    const keep = rooms.filter((x) => !(x.key && roomChecked(byKey.get(x.key), mode, x.at)));
    dropped = rooms.length - keep.length;
    rooms = keep;
  }
  const tk = turnRoomKeys(s);
  if (opts.turnFirst) {
    for (const k of tk) {
      const i = rooms.findIndex((x) => x.key === k);
      if (i < 0) continue;
      rooms = moveToFront(rooms, i);
      via = "turn_target";
      break;
    }
  }
  if (via === "as_is" && opts.newestFirst && rooms.length >= 2) {
    let i = 0;
    for (let j = 1; j < rooms.length; j++) if (rooms[j].at > rooms[i].at) i = j;
    if (i > 0) { rooms = moveToFront(rooms, i); via = "newest"; }
  }
  if (!rooms.length && opts.oursWhenEmpty) {
    for (const k of tk) {
      const r = byKey.get(k);
      if (!r || !(r.origin === "ours" || r.sentByUs)) continue;
      const name = cleanBroughtName(String(r.ref?.display ?? r.names?.[0] ?? ""));
      if (name) { ours = { name, key: r.key }; break; }
    }
  }
  return { ...b, rooms, count: rooms.length, via, dropped, ours };
}

/**
 * スイッチから並べ直しの opts を作る（サーバーがこの会話の段の中で呼ぶ＝withConversationStage）。
 *   1 ▶ を先頭: AIX_BROUGHT_TURN_FIRST（既定 off）／3 持ち込みが無い時は ▶ のこちら: AIX_BROUGHT_OURS_EMPTY（既定 on・=off で止める）
 */
export function broughtOrderOpts(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): BroughtOrderOpts {
  return {
    turnFirst: stagedOnGlobal("AIX_BROUGHT_TURN_FIRST", env, { kind: "off" }),
    oursWhenEmpty: stagedOnGlobal("AIX_BROUGHT_OURS_EMPTY", env, { kind: "all" }),
  };
}

/**
 * 名前の埋め（check-name-fill・CHECK_NAME_FILL）を並べ直しの後に当てる。名前のある部屋が1つも無い時だけ1件目の名前に入れる（今までと同じ形）。
 *   埋めが入った時は ▶ のこちら（ours）は使わない＝埋めが先（本番の記録で埋めの前でも後でも同じ当たり・今の答えを変えない方を採る）
 */
export function withNameFill(o: BroughtOrdered, filled: { name: string; source: string; at: string } | null): BroughtOrdered {
  if (!filled || !filled.name.trim() || o.rooms.some((r) => (r.name ?? "").trim())) return o;
  const rooms: BroughtRoom[] = o.rooms.length
    ? [{ ...o.rooms[0], name: filled.name, source: filled.source }, ...o.rooms.slice(1)]
    : [{ name: filled.name, at: filled.at, source: filled.source }];
  return { ...o, rooms, count: Math.max(o.count, 1), ours: null };
}
