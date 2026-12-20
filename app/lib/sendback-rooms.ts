// app/lib/sendback-rooms.ts — こちらが送った物件のうち、お客様が資料を送り返してきた部屋（純関数・画面から import してよい）
//
// 2026-12-10 作業員L2（竹内さん 19:40・aix_feature_suggestions 96dcbb67「このような場合こっちが物件おくっている物件で気に入っているの送り返してきている状態なので
//   見積書作成のところでAIXツールから選ぶのときに ４部屋分かりやすく色で囲むなど、AIXツールで見積書作成するのも作成しやすくする」・はるか effba46a）:
//   送り返しの読みは C の見張り（sendback-watch.ts・SENDBACK_WATCH_MARK）と同じ当て方（資料の読みの【物件の資料】の物件名・号室 → 送った物件名。
//   画像の読みの誤り「難波→雑賀」を許す 2つ組の重なり 0.7・号室が同じなら 0.5）。見張りは数だけを持つので、ここで「どの部屋か」まで返す。
//   同じ建物の別の号室（セレクト 303／クチュール 709）は号室で分ける（号室が両方あって違えば当てない）。
//   スイッチ（段・既定 off・画面で読む＝client-stages.ts の名簿）: AIX_CHOICE_SENDBACK_MARK＝色の枠と上のまとめ／AIX_CHOICE_SENDBACK_PRESELECT＝確かな時に先に選ぶ
import { normSendbackName, stripRoomSuffix, sendbackItemsOf, nameDice } from "./sendback-watch";
import { choiceKey } from "./aix-property-choices";
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const sendbackMarkOn = (env?: Env) => stagedOnGlobal("AIX_CHOICE_SENDBACK_MARK", env);
export const sendbackPreselectOn = (env?: Env) => stagedOnGlobal("AIX_CHOICE_SENDBACK_PRESELECT", env);

export type SendbackSent = { name: string | null; room: string | null; pickupId?: number | null };
export type SendbackCustomerMsg = { text: string | null; at: string };
export type SendbackRoom = {
  /** choiceKey（AIX ツールの物件の一覧の key と同じ） */
  key: string;
  name: string;
  room: string | null;
  /** 送り返した時刻（一番新しい物） */
  at: string;
  /** 同じ部屋の売上サポの行（見積書作成を物件セットで開く・枠を付ける札） */
  pickupIds: number[];
  /** 同じ部屋と見なした行の key（画像の読みの名前の行と売上サポの行が別の key になる時も両方） */
  keys: string[];
  /** 一番新しい送り返しのまとまり（10分以内）に入る＝今の番で気に入った部屋（先に選ぶ候補） */
  latest: boolean;
};

const NAME_MIN = 0.7;
const ROOM_NAME_MIN = 0.5;
const MIN_NAME_LEN = 4;
const BURST_MS = 10 * 60_000;
const roomNorm = (r: string | null | undefined): string | null => {
  const m = String(r ?? "").normalize("NFKC").match(/(\d{2,5})/);
  return m ? String(Number(m[1])) : null;
};

/**
 * sent＝こちらが送った物（当てる相手）／msgs＝お客様の【物件の資料】の発言／rows＝同じ部屋の id を寄せる売上サポの行（まだ送っていない行も・省略時は sent の行）
 * 同じ部屋＝号室が同じで名前の重なりが 0.7 以上（送付の記録の名前が画像の読みの誤り「雑賀」のままでも売上サポの「難波」の行に寄せる）
 */
export function sendbackRoomsOf(sent: ReadonlyArray<SendbackSent>, msgs: ReadonlyArray<SendbackCustomerMsg>, rows?: ReadonlyArray<SendbackSent>): SendbackRoom[] {
  const prep = (list: ReadonlyArray<SendbackSent>) => list
    .filter((s) => s.name)
    .map((s) => {
      const raw = String(s.name);
      const room = s.room ?? raw.match(/(\d{2,5})\s*号室?\s*$/u)?.[1] ?? null;
      return { name: stripRoomSuffix(raw), room: room ? String(room).replace(/号室?$/, "") : null, rn: roomNorm(room), nk: normSendbackName(stripRoomSuffix(raw)), pickupId: s.pickupId ?? null };
    })
    .filter((s) => s.nk.length >= MIN_NAME_LEN);
  const pool = prep(sent);
  const idRows = rows ? prep(rows) : pool;
  const hits = new Map<string, { name: string; room: string | null; at: string; nk: string; rn: string | null }>();
  for (const m of msgs) {
    for (const it of sendbackItemsOf(String(m.text ?? ""))) {
      const nm = normSendbackName(it.name);
      if (nm.length < MIN_NAME_LEN) continue;
      const ir = roomNorm(it.room);
      let best: { s: (typeof pool)[number]; d: number; same: boolean } | null = null;
      for (const s of pool) {
        const same = !!ir && !!s.rn && ir === s.rn;
        if (ir && s.rn && !same) continue; // 同じ建物の別の号室は当てない
        const d = s.nk === nm || s.nk.includes(nm) || nm.includes(s.nk) ? 1 : nameDice(s.nk, nm);
        if (!(d >= NAME_MIN || (same && d >= ROOM_NAME_MIN))) continue;
        if (!best || (same && !best.same) || (same === best.same && d > best.d)) best = { s, d, same };
      }
      if (!best) continue;
      const key = choiceKey(best.s.name, best.s.room);
      if (!key) continue;
      const prev = hits.get(key);
      if (!prev || Date.parse(m.at) > Date.parse(prev.at)) hits.set(key, { name: best.s.name, room: best.s.room, at: m.at, nk: best.s.nk, rn: best.s.rn });
    }
  }
  if (!hits.size) return [];
  const lastAt = Math.max(...[...hits.values()].map((h) => Date.parse(h.at) || 0));
  return [...hits.entries()]
    .map(([key, h]) => {
      const same = idRows.filter((s) => choiceKey(s.name, s.room) === key || (!!h.rn && s.rn === h.rn && (s.nk === h.nk || nameDice(s.nk, h.nk) >= NAME_MIN)));
      const withId = same.filter((s) => s.pickupId != null);
      // 表示の名前は売上サポの行（資料から読んだ正しい名前）を先に
      const head = withId[0] ?? null;
      return {
        key, name: head?.name ?? h.name, room: head?.room ?? h.room, at: h.at,
        pickupIds: [...new Set(withId.map((s) => s.pickupId as number))],
        keys: [...new Set([key, ...same.map((s) => choiceKey(s.name, s.room)).filter((k): k is string => !!k)])],
        latest: lastAt - (Date.parse(h.at) || 0) <= BURST_MS,
      };
    })
    .sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
}

/** 先に選ぶのは「確かな時」だけ: 一番新しいまとまりの部屋が1〜maxSlots 件で、そのまとまりの資料が全部当たった時 */
export function sendbackPreselectKeys(rooms: ReadonlyArray<SendbackRoom>, latestItemCount: number, maxSlots: number): string[] {
  const latest = rooms.filter((r) => r.latest);
  if (!latest.length || latest.length !== latestItemCount || latest.length > maxSlots) return [];
  return latest.map((r) => r.key);
}

/** 一番新しいまとまり（10分以内）の資料の件数（当たらなかった資料も数える＝先に選ぶ「確かな時」の物差し） */
export function latestSendbackItemCount(msgs: ReadonlyArray<SendbackCustomerMsg>): number {
  const withItems = msgs.map((m) => ({ at: Date.parse(m.at) || 0, n: sendbackItemsOf(String(m.text ?? "")).length })).filter((x) => x.n > 0);
  if (!withItems.length) return 0;
  const last = Math.max(...withItems.map((x) => x.at));
  return withItems.filter((x) => last - x.at <= BURST_MS).reduce((s, x) => s + x.n, 0);
}

/** 画面の札の文（「💌 お客様が送り返した 12/10」） */
export function sendbackLabel(at: string): string {
  const t = Date.parse(at);
  if (!Number.isFinite(t)) return "💌 お客様が送り返した";
  const d = new Date(t + 9 * 3600_000);
  return `💌 お客様が送り返した ${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
}
