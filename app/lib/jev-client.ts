// app/lib/jev-client.ts
// Jev（TypeSafe AI の System One モデル）を呼ぶ最小のクライアント。
//
// 2026-09-23 竹内「AIXでどのピッカーを選択するかの部分は Jev で強化できるかな」「ここに Jev をつかう。
//   ピッカーどれ選ぶかの判断は状況によって変わるけど、Jev がブレインの一部にいてそこから選択するのが一番質上がる気がする」
//
// Jev は文章を書かず、状態（state）と質問（questions）を渡すと**型の決まった答え**（選択肢・点数・yes/no の確率）を返す。
//   ・choice: 選択肢から1つ（probabilities と confidence 付き）
//   ・score : 段階の点数
//   ・noul  : 「この命題は真か」の確率（0〜1）
//   応答は 70〜500ms、入力 $0.042/100万トークン、出力は無料（2026-09 時点の公開情報）。
//
// 使い方の原則:
//   ・AIX の要否・種類・ピッカーは**ブレインだけ**が決める（feedback_brain_owns_aix）。Jev はブレインの中の判定部品。
//   ・最初は**影の運用**（答えを記録するだけで挙動は変えない）。aix_usage_logs（スタッフが実際に押した AIX・ピッカー）を正解に
//     正答率を測ってから、上回った判定だけ本番の判断に使う（scripts/eval-jev-aix.ts）。
//   ・個人情報は別クラウドと同じ扱い: 呼び出し側が pii-pseudonym で仮名化してから state に入れる。申込以降の会話は渡さない。
//   ・鍵は環境変数（TYPESAFE_API_KEY）。無ければ何もしない（null）＝今までどおり。
//   ・失敗しても本来の処理を止めない（fail-open・null を返す）。使用量は llm_usage_logs に1行残す（recordAltUsage）。
import { recordAltUsage } from "./llm-usage-recorder";
import { testConversationRefusal, noteTestBlocked } from "./llm-test-mode";

export type JevQuestion =
  | { type: "noul"; instructions: string; criteria?: { true: string; false: string } }
  | { type: "choice"; instructions: string; criteria: Record<string, string> }
  | { type: "score"; instructions: string; criteria: string[] };

export type JevAnswer =
  | { type: "noul"; noul: number }
  | { type: "choice"; choice: string; probabilities?: Record<string, number>; confidence?: number }
  | { type: "score"; score: number; probabilities?: Record<string, number>; confidence?: number };

export type JevResult = {
  model: string;
  answers: Record<string, JevAnswer>;
  usage: { input_tokens: number; output_tokens: number };
  ms: number;
};

export type JevConfig = { apiKey: string; model: string; endpoint: string };

const DEFAULT_ENDPOINT = "https://api.typesafe.ai/v1/systemone";
const DEFAULT_MODEL = "jev-latest";

/** 環境変数から設定を読む。鍵が無ければ null（＝Jev は使わない） */
export function readJevConfig(env: Record<string, string | undefined> = process.env): JevConfig | null {
  const apiKey = (env.TYPESAFE_API_KEY ?? env.JEV_API_KEY ?? "").trim();
  if (!apiKey) return null;
  return {
    apiKey,
    model: (env.JEV_MODEL ?? "").trim() || DEFAULT_MODEL,
    endpoint: (env.JEV_ENDPOINT ?? "").trim() || DEFAULT_ENDPOINT,
  };
}

export function isJevEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return readJevConfig(env) !== null;
}

/**
 * 1回の評価。state（文字列か JSON）と questions を渡し、answers を返す。
 * 鍵が無い・失敗・タイムアウトは null（呼び出し側は「Jev の答え無し」として今までどおり進む）。
 */
export async function jevSystemOne(input: {
  state: string | Record<string, unknown>;
  questions: Record<string, JevQuestion>;
  /** 記録用（llm_usage_logs.action = "jev:<name>"） */
  action?: string;
  conversationId?: string | null;
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  /** 審査の事情の判定（テスト用に差し替え・既定は screening-sensitive-server） */
  screeningCheck?: (conversationId: string) => Promise<{ category: string } | null>;
}): Promise<JevResult | null> {
  const cfg = readJevConfig(input.env ?? process.env);
  if (!cfg) return null;
  // 2026-10-01 テストの間は YUMA 以外の会話で呼ばない（10/01 に和樹さんの会話の再生で3回呼んでいた）。本番は readTestRun が null＝何もしない
  const refusal = testConversationRefusal(process.env, input.conversationId ?? null, "Jev の呼び出し");
  if (refusal) { noteTestBlocked(refusal); return null; }
  // 2026-10-20 竹内「個人情報が絡む部分はかならずクロードにする」: Jev は別の会社（TypeSafe）で、state に会話の文が入る。
  //   審査の事情（screening-sensitive.ts）が出た会話は呼ばない（Jev の答え無し＝今までどおり進む・影の判定は記録されないだけ）。
  //   読めなければ呼ばない側。戻す SCREENING_PII_CLAUDE_AIX=off
  //   fetchImpl を渡す呼び出し（テストの作り物の通信・外に出ない）は screeningCheck を渡した時だけ見る（本番の呼び出しは fetchImpl を渡さない）
  if (input.conversationId && (!input.fetchImpl || input.screeningCheck)) {
    const { screeningPiiAixEnabled } = await import("./screening-sensitive");
    if (screeningPiiAixEnabled(input.env ?? process.env)) {
      const check = input.screeningCheck ?? (await import("./screening-sensitive-server")).screeningSensitiveForConversation;
      const hit = await check(input.conversationId);
      if (hit) {
        console.log(JSON.stringify({ tag: "screening-sensitive:skip-jev", action: input.action ?? null, conversationId: input.conversationId, category: hit.category }));
        return null;
      }
    }
  }
  const started = Date.now();
  const doFetch = input.fetchImpl ?? fetch;
  try {
    const res = await doFetch(cfg.endpoint, {
      method: "POST",
      // 2026-12-02 作業員L 2代目（統括役の決め③）: 名札（x-sumora-llm-action）を付ける＝試験の録音が jev の呼び出しを名前で見分ける（「名札なし」で止まらない）。
      //   録音の鍵が変わるので一度だけ録り直し（1回 $0.0001）。記録（llm-usage-recorder）は Anthropic 宛てだけを見る＝本番の記録は変わらない
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}`, "x-sumora-llm-action": `jev:${input.action ?? "unknown"}` },
      body: JSON.stringify({ model: cfg.model, state: input.state, questions: input.questions }),
      signal: AbortSignal.timeout(input.timeoutMs ?? 8_000),
    });
    const ms = Date.now() - started;
    if (!res.ok) {
      const body = (await res.text().catch(() => "")).slice(0, 200);
      console.warn("[jev] HTTP", res.status, body);
      recordAltUsage({ model: `jev:${cfg.model}`, action: `jev:${input.action ?? "unknown"}`, conversationId: input.conversationId ?? null,
        usage: {}, status: res.status, errorType: jevErrorTypeOf(res.status, res.headers.get("x-llm-cassette"), body), durationMs: ms, sysHead: null, sysKeyFull: null, maxTokens: null });
      return null;
    }
    const j = await res.json() as { model?: string; answers?: Record<string, JevAnswer>; usage?: { input_tokens?: number; output_tokens?: number } };
    const usage = { input_tokens: Number(j.usage?.input_tokens ?? 0), output_tokens: Number(j.usage?.output_tokens ?? 0) };
    recordAltUsage({ model: `jev:${j.model ?? cfg.model}`, action: `jev:${input.action ?? "unknown"}`, conversationId: input.conversationId ?? null,
      usage, status: 200, errorType: null, durationMs: ms, sysHead: null, sysKeyFull: null, maxTokens: null });
    return { model: j.model ?? cfg.model, answers: j.answers ?? {}, usage, ms };
  } catch (e) {
    const ms = Date.now() - started;
    console.warn("[jev] failed:", e instanceof Error ? e.message : String(e));
    recordAltUsage({ model: `jev:${cfg.model}`, action: `jev:${input.action ?? "unknown"}`, conversationId: input.conversationId ?? null,
      usage: {}, status: 0, errorType: e instanceof Error && e.name === "TimeoutError" ? "timeout" : "fetch_error", durationMs: ms,
      sysHead: null, sysKeyFull: null, maxTokens: null });
    return null;
  }
}

/** 2026-12-02 作業員L 2代目（D の調べ: 12/02 1:37 の jev の http_400 2件）: 試験の録音の下見が「入力が main と違う」で止めた答え（x-llm-cassette: miss・cassette_miss）は
 *  Jev の失敗でなく試験の歯止め＝test_blocked と記録する（本番の健康の物差しに混ぜない）。本番には録音の包みが無い＝本番の記録は変わらない。純関数 */
export function jevErrorTypeOf(status: number, cassetteHeader: string | null | undefined, body: string | null | undefined): string {
  if (cassetteHeader === "miss" || /"cassette_miss"/.test(String(body ?? ""))) return "test_blocked";
  return `http_${status}`;
}
