import { NextResponse } from "next/server";
import { splitSql } from "@/app/lib/sql-split";
import { runStatementsBatched, sqlFingerprint, shouldSkipUnchanged } from "@/app/lib/migrate-runner";

const SQL = `
-- conversations テーブル（LINEトーク一覧）
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  customer_name TEXT,
  status TEXT DEFAULT 'first_reply',
  line_user_id TEXT,
  last_message TEXT,
  last_sender TEXT,
  profile_image_url TEXT,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversations_line_user_id ON conversations(line_user_id);
CREATE INDEX IF NOT EXISTS idx_conversations_updated_at ON conversations(updated_at DESC);

-- ★ 2026-10-21 RLS（竹内さん OK「RLSおこなう」）: サーバーだけの表（127個・RLS ② の (a)）は RLS を入れたままにする。
--   この毎晩の SQL で "ALTER TABLE <表> DISABLE ROW LEVEL SECURITY;" を流すと RLS が毎晩 OFF に戻るので、(a) の表の DISABLE の行は消した。新しい表にも書かない。
--   サーバーは service_role の鍵（app/lib/supabase-server.ts）＝RLS をすり抜けるので動きは変わらない。
--   まだ DISABLE が残るのは画面（公開キー）が読む・書く・購読する表だけ（conversations, messages, property_customers, ai_reply_examples, line_tasks,
--   aix_usage_logs, viewings, scheduled_messages, calendar_events, sent_properties, conversation_stage_history, brain_decision_logs, aix_action_items,
--   sent_image_properties）。これらは anon の方針を決める RLS ③ で扱う。試験: app/lib/__tests__/migrate-schema-rls.test.ts
-- RLS を無効化: このアプリはサービスロールキーのみで接続するサーバーサイド専用のため、
-- RLS による行単位制御は不要。anon キーによるクライアント直接アクセスは想定しない。
-- セキュリティは API ルートレベルの認証（CRON_SECRET / INTERNAL_API_SECRET）で担保する。
ALTER TABLE conversations DISABLE ROW LEVEL SECURITY;

-- accountカラム（sumora / ieyasu / giga）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS account TEXT DEFAULT 'sumora';

-- line_contacts テーブル（LINEアカウント×ユーザーの連絡先管理）
CREATE TABLE IF NOT EXISTS line_contacts (
  id BIGSERIAL PRIMARY KEY,
  line_user_id TEXT NOT NULL,
  account TEXT NOT NULL,
  line_name TEXT,
  line_profile_image TEXT,
  last_message TEXT,
  last_message_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(line_user_id, account)
);

CREATE INDEX IF NOT EXISTS idx_line_contacts_line_user_id ON line_contacts(line_user_id);


-- 既存conversations.account を line_contacts から正しい値に修正
-- ※line_contacts にデータが溜まり次第、このSQLを再実行すること
UPDATE conversations c
SET account = CASE
  WHEN lc.account = 'イエヤス' THEN 'ieyasu'
  WHEN lc.account = 'ギガ賃貸' THEN 'giga'
  WHEN lc.account = 'スモラ'   THEN 'sumora'
  ELSE c.account
END
FROM line_contacts lc
WHERE c.line_user_id = lc.line_user_id
  AND c.line_user_id IS NOT NULL;

-- line_user_id の NOT NULL 制約を解除（screening-adminから同期する際にnullのケースがあるため）
ALTER TABLE conversations ALTER COLUMN line_user_id DROP NOT NULL;

-- messages テーブル（LINEメッセージ）
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  conversation_id TEXT NOT NULL,
  sender TEXT NOT NULL CHECK (sender IN ('customer', 'staff')),
  text TEXT NOT NULL DEFAULT '',
  image_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_id ON messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_messages_created_at ON messages(created_at ASC);

ALTER TABLE messages DISABLE ROW LEVEL SECURITY;

-- LINE公式のメッセージID（Content API 呼び出し用）
ALTER TABLE messages ADD COLUMN IF NOT EXISTS line_message_id TEXT;
CREATE INDEX IF NOT EXISTS idx_messages_line_message_id ON messages(line_message_id);

-- LINEリプライ（引用）機能: お客様が引用したメッセージのLINE message id
-- （物件カードへの引用リプライ → その物件への興味判定に使う。messages.line_message_id とJOINして引用先を特定）
ALTER TABLE messages ADD COLUMN IF NOT EXISTS quoted_message_id TEXT;
CREATE INDEX IF NOT EXISTS idx_messages_quoted_message_id ON messages(quoted_message_id);

-- AIX生成メッセージフラグ（挨拶判定から除外するため）
ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_aix_generated BOOLEAN DEFAULT FALSE;

-- property_customers テーブル（物件出しツール用）
CREATE TABLE IF NOT EXISTS property_customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_name TEXT NOT NULL,
  line_user_id TEXT,
  phone TEXT,
  status TEXT DEFAULT 'new_inquiry',
  assignee TEXT,
  area TEXT,
  max_rent INTEGER,
  layout TEXT,
  preferences TEXT,
  ng_points TEXT,
  property_memo TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Phase1: 物件出しアナウンス用カラム
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS last_property_sent_at TIMESTAMPTZ;
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS format_received BOOLEAN DEFAULT FALSE;

-- Phase2: LINEフォーマット8項目
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS move_in_time TEXT;
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS rent_min INTEGER;
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS rent_max INTEGER;
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS desired_area TEXT;
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS walk_minutes INTEGER;
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS floor_plan TEXT;
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS initial_cost_limit INTEGER;
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS building_age INTEGER;
-- 2026-12-09 竹内さん許可（統括役 DDL 済み）: 「〇階以上」の下限（2階以上・1階以外 → 2。高層階など数の無い物は入れない）
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS floor_min INTEGER;
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS other_requests TEXT;

-- updated_at 自動更新トリガー
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ language 'plpgsql';

CREATE OR REPLACE TRIGGER update_property_customers_updated_at
  BEFORE UPDATE ON property_customers
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- accountカラム（sumora / ieyasu / giga / hasu）
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS account TEXT;

-- RLS無効化（ログインなしでアクセス可能にする）
ALTER TABLE property_customers DISABLE ROW LEVEL SECURITY;

-- conversations ↔ property_customers 紐付け
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS property_customer_id UUID REFERENCES property_customers(id) ON DELETE SET NULL;

-- 申込以降マーク（申込・審査以降のトークを水色で区別）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS is_post_apply BOOLEAN DEFAULT FALSE;

-- ai_reply_examples テーブル（LINE文案の自己学習用）
-- 実際に送信した返信を蓄積し、次回のAI生成プロンプトに注入する
CREATE TABLE IF NOT EXISTS ai_reply_examples (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_state TEXT NOT NULL DEFAULT 'first_reply',
  customer_message TEXT NOT NULL,
  sent_reply TEXT NOT NULL,
  ai_draft TEXT,
  was_ai_used BOOLEAN DEFAULT FALSE,
  was_ai_modified BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_reply_examples_state ON ai_reply_examples(conversation_state);
CREATE INDEX IF NOT EXISTS idx_ai_reply_examples_created_at ON ai_reply_examples(created_at DESC);

ALTER TABLE ai_reply_examples DISABLE ROW LEVEL SECURITY;

-- is_starred: スタッフが☆でマークした高品質な例（最優先でプロンプト注入）
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS is_starred BOOLEAN DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_ai_reply_examples_starred ON ai_reply_examples(is_starred) WHERE is_starred = TRUE;

-- ai_reply_knowledge テーブル（LINE文案の深層学習用）
-- 例から自動抽出したパターン・口調・フレーズを蓄積し、生成プロンプトに注入する
CREATE TABLE IF NOT EXISTS ai_reply_knowledge (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT NOT NULL CHECK (category IN ('pattern', 'style', 'phrase', 'principle')),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  importance INTEGER DEFAULT 5 CHECK (importance BETWEEN 1 AND 10),
  conversation_state TEXT,
  source_example_id UUID,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_reply_knowledge_category ON ai_reply_knowledge(category);
CREATE INDEX IF NOT EXISTS idx_ai_reply_knowledge_importance ON ai_reply_knowledge(importance DESC);
CREATE INDEX IF NOT EXISTS idx_ai_reply_knowledge_state ON ai_reply_knowledge(conversation_state);


-- phrase_dictionary テーブル（LINE営業フレーズ辞書）
-- カテゴリ別にフレーズを管理。辞書ボタンや文案生成プロンプトに活用
CREATE TABLE IF NOT EXISTS phrase_dictionary (
  id BIGSERIAL PRIMARY KEY,
  category TEXT NOT NULL,
  phrase TEXT NOT NULL,
  priority INTEGER DEFAULT 10,
  role TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_phrase_dictionary_category ON phrase_dictionary(category);
CREATE INDEX IF NOT EXISTS idx_phrase_dictionary_priority ON phrase_dictionary(priority DESC);


-- templates テーブル（LINEテンプレート管理）
CREATE TABLE IF NOT EXISTS templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT NOT NULL DEFAULT '全般',
  label TEXT NOT NULL,
  text TEXT NOT NULL,
  sort_order INTEGER DEFAULT 0,
  requires_image BOOLEAN NOT NULL DEFAULT false,
  structure JSONB DEFAULT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_templates_category ON templates(category);
CREATE INDEX IF NOT EXISTS idx_templates_sort_order ON templates(sort_order);


ALTER TABLE templates ADD COLUMN IF NOT EXISTS second_msg_type TEXT DEFAULT NULL;
ALTER TABLE templates ADD COLUMN IF NOT EXISTS second_msg_delay INTEGER DEFAULT NULL;
ALTER TABLE templates ADD COLUMN IF NOT EXISTS use_count INTEGER DEFAULT 0;
ALTER TABLE templates ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ;
ALTER TABLE templates ADD COLUMN IF NOT EXISTS win_rate NUMERIC DEFAULT 0;

-- estimates テーブル（見積書作成ツール）
CREATE TABLE IF NOT EXISTS estimates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account TEXT NOT NULL DEFAULT 'sumora',
  customer_name TEXT,
  property_name TEXT,
  move_in_date TEXT,
  rent INTEGER NOT NULL DEFAULT 0,
  management_fee INTEGER DEFAULT 0,
  shikikin_months NUMERIC DEFAULT 0,
  reikin_months NUMERIC DEFAULT 0,
  commission_rate NUMERIC DEFAULT 1.1,
  custom_commission INTEGER,
  guarantee INTEGER DEFAULT 0,
  insurance INTEGER DEFAULT 0,
  key_exchange INTEGER DEFAULT 0,
  cleaning INTEGER DEFAULT 0,
  other_items JSONB DEFAULT '[]',
  discount INTEGER DEFAULT 0,
  discount_note TEXT,
  supplementary_notes TEXT,
  items JSONB DEFAULT '[]',
  total INTEGER DEFAULT 0,
  line_text TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_estimates_account ON estimates(account);
CREATE INDEX IF NOT EXISTS idx_estimates_created_at ON estimates(created_at DESC);


-- push_subscriptions テーブル（Web Push通知）
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);


-- 追加条件カラム（LINE追加メッセージを蓄積）
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS additional_conditions TEXT;

-- 元のLINEフォーマット全文を保存
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS raw_format_text TEXT;

-- 売上番長設定テーブル（グループIDなど）
CREATE TABLE IF NOT EXISTS hanbancyo_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 地名自動学習テーブル（AIが解決した地名→市区マッピングを蓄積）
CREATE TABLE IF NOT EXISTS region_map (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token TEXT NOT NULL UNIQUE,
  ward TEXT NOT NULL,
  confidence INT DEFAULT 80,
  source TEXT DEFAULT 'ai',
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_region_map_token ON region_map(token);

-- 駅自動学習テーブル（Web検索で解決した駅→路線+市区マッピングを蓄積）
CREATE TABLE IF NOT EXISTS station_map (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token TEXT NOT NULL UNIQUE,
  ward TEXT,
  realpro_lines JSONB DEFAULT '[]',
  itandi_lines JSONB DEFAULT '[]',
  reins_line TEXT,
  source TEXT DEFAULT 'web_search',
  confidence INT DEFAULT 80,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_station_map_token ON station_map(token);

-- LINE顧客画像のStorageバケット（公開・5MB制限）
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('line-images', 'line-images', true, 5242880, ARRAY['image/jpeg','image/png','image/gif','image/webp'])
ON CONFLICT (id) DO NOTHING;

-- RLSポリシー: 公開読み取り + anon書き込み（LINEアカウントからのアップロード用）
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename='objects' AND policyname='line-images public read'
  ) THEN
    CREATE POLICY "line-images public read" ON storage.objects
      FOR SELECT USING (bucket_id = 'line-images');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename='objects' AND policyname='line-images anon insert'
  ) THEN
    CREATE POLICY "line-images anon insert" ON storage.objects
      FOR INSERT WITH CHECK (bucket_id = 'line-images');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename='objects' AND policyname='line-images anon delete'
  ) THEN
    CREATE POLICY "line-images anon delete" ON storage.objects
      FOR DELETE USING (bucket_id = 'line-images');
  END IF;
END $$;

-- 画像の保存期限（デフォルト30日。超過または会話内100枚超えで自動期限切れ）
ALTER TABLE messages ADD COLUMN IF NOT EXISTS image_expires_at TIMESTAMPTZ;

-- 🔥あついお客さんフラグ（cronアナウンス用）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS is_hot BOOLEAN DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_conversations_is_hot ON conversations(is_hot) WHERE is_hot = TRUE;

-- ！要対応フラグ（LINE一覧での要対応バッジ表示用）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS is_flagged BOOLEAN DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_conversations_is_flagged ON conversations(is_flagged) WHERE is_flagged = TRUE;

-- 部屋の広さ（㎡以上・以下）
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS floor_area_min INTEGER;
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS floor_area_max INTEGER;

-- ペット飼育有無
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS pet BOOLEAN;

-- 物件送信カウント（返信なしで2回送ったら自動ダウングレード用）
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS property_send_count INTEGER DEFAULT 0;

-- 物件確認日時（お客さんが物件を確認した記録）
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS property_viewed_at TIMESTAMPTZ;

-- 🔥あついお客さん: 物件送信なしで「本日確認済み」を記録するカラム
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS hot_confirmed_at TIMESTAMPTZ;

-- messages.line_message_id UNIQUE制約（重複保存をDB側で根絶）
-- 既存の重複行を先に削除（created_at が古い方を残す）
DELETE FROM messages
WHERE id IN (
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (
      PARTITION BY line_message_id
      ORDER BY created_at ASC
    ) AS rn
    FROM messages
    WHERE line_message_id IS NOT NULL
  ) t
  WHERE rn > 1
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_line_message_id_unique
  ON messages(line_message_id)
  WHERE line_message_id IS NOT NULL;

-- conversations.id に DEFAULT を付与（LINE webhookがid未指定でINSERTしても自動生成）
ALTER TABLE conversations ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;

-- 同一ユーザー×アカウントの重複会話を削除（updated_atが新しい方を残す）
DELETE FROM conversations
WHERE id IN (
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (
      PARTITION BY line_user_id, account
      ORDER BY updated_at DESC NULLS LAST
    ) AS rn
    FROM conversations
    WHERE line_user_id IS NOT NULL
  ) t
  WHERE rn > 1
);

-- conversations に UNIQUE(line_user_id, account) 制約を追加（race condition防止）
CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_line_user_id_account_unique
  ON conversations(line_user_id, account)
  WHERE line_user_id IS NOT NULL;

-- AIXボタン設定テーブル（プロンプト・レスポンスルールをDB管理）
CREATE TABLE IF NOT EXISTS aix_settings (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL DEFAULT '',
  value TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- AI要約カラム（お客さん一覧のAI要約機能用）
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS ai_summary TEXT;
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS ai_summary_at TIMESTAMPTZ;
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS ai_summary_json JSONB;

-- pgvector 拡張（類似例検索用）
CREATE EXTENSION IF NOT EXISTS vector;

-- ai_reply_examples: 埋め込みベクトルカラム（OpenAI text-embedding-3-small 1536次元）
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS embedding vector(1536);
-- 2026-11-18 作業員H（竹内さん「LINE が重い」・Disk IO の使い切り）: ivfflat＋probes=100 は毎回索引を全部読んでいた → HNSW に替えた（scripts/sql/rag-index-1118.sql・戻す rag-index-1118-rollback.sql）
CREATE INDEX IF NOT EXISTS ai_reply_examples_embedding_hnsw ON ai_reply_examples USING hnsw (embedding vector_cosine_ops);
DROP INDEX IF EXISTS idx_ai_reply_examples_embedding;
-- 2026-11-20 作業員H: 本番に近い問いで測ると、手本の2つの関数は全体の HNSW を使わず表を全部読んでいた（Seq Scan・1.66万ブロック・2.5〜2.9秒・昼は8秒の打ち切り）。
--   絞り込み（entry_source）と同じ条件の部分の HNSW にすると計画が索引を選ぶ（scripts/sql/rag-index-1120.sql・戻す rag-index-1120-rollback.sql）
CREATE INDEX IF NOT EXISTS ai_reply_examples_aix_hnsw ON ai_reply_examples USING hnsw (embedding vector_cosine_ops) WHERE entry_source IN ('aix_template', 'aix_action', 'aix_property');
CREATE INDEX IF NOT EXISTS ai_reply_examples_line_hnsw ON ai_reply_examples USING hnsw (embedding vector_cosine_ops) WHERE entry_source = 'line_reply';

-- タスク管理テーブル（物件確認・物件出し依頼）
CREATE TABLE IF NOT EXISTS line_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id TEXT NOT NULL,
  task_type TEXT NOT NULL CHECK (task_type IN ('property_check', 'property_send')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'cancelled')),
  customer_name TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);
ALTER TABLE line_tasks DISABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_line_tasks_conversation_status ON line_tasks(conversation_id, status);
-- 2026-10-18: 既に入っていると毎晩 ERROR（already member）→ まとめて流す時にまとまりごと流し直しになるので、無い時だけ足す
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'line_tasks') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE line_tasks;
  END IF;
END $$;
ALTER TABLE line_tasks DROP CONSTRAINT IF EXISTS line_tasks_status_check;
ALTER TABLE line_tasks ADD CONSTRAINT line_tasks_status_check CHECK (status IN ('pending', 'completed', 'cancelled'));

-- 返信ドラフト自動生成用
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS ai_draft TEXT;

-- AI返信プロンプト管理テーブル（UIから確認・編集可能）
CREATE TABLE IF NOT EXISTS ai_prompts (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ai_reply_examples: 4パターン返信の選択角度を記録（パターン学習用）
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS reply_angle TEXT;

-- ai_reply_examples: 差分自動学習の処理済みフラグ
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS diff_analyzed_at TIMESTAMPTZ;

-- ai_reply_knowledge: pgvector類似検索用embeddingカラム
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS embedding vector(1536);

-- ai_reply_knowledge: 使用回数トラッキング
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS used_count INTEGER DEFAULT 0;
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ;
CREATE OR REPLACE FUNCTION increment_knowledge_used_count(p_ids UUID[])
RETURNS void LANGUAGE sql AS $$
  UPDATE ai_reply_knowledge
  SET used_count = COALESCE(used_count, 0) + 1,
      last_used_at = NOW()
  WHERE id = ANY(p_ids);
$$;
-- knowledge_usage: ナレッジの使用回数を小さな表に足し、毎晩1回だけ ai_reply_knowledge に書き戻す（2026-11-20 作業員H・KNOWLEDGE_USAGE_TABLE・既定 off）
--   ai_reply_knowledge は embedding と embedding_h を持つ大きな行・索引9本（HNSW を含む）＝生成のたびの +1 が行と索引を書き直し WAL・checkpoint を重くする
--   （再起動から1時間半で 654回更新）。書き戻しは update-knowledge の cron の最初（used_count=0 の行を消す前）。app/lib/knowledge-usage.ts
CREATE TABLE IF NOT EXISTS knowledge_usage (
  knowledge_id UUID PRIMARY KEY,
  used_delta INTEGER NOT NULL DEFAULT 0,
  last_used_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE knowledge_usage DISABLE ROW LEVEL SECURITY;
-- 同じ id が配列に2回あると ON CONFLICT が同じ行を2回触って落ちる → DISTINCT
CREATE OR REPLACE FUNCTION increment_knowledge_usage(p_ids UUID[])
RETURNS void LANGUAGE sql AS $$
  INSERT INTO knowledge_usage (knowledge_id, used_delta, last_used_at, updated_at)
  SELECT DISTINCT x, 1, now(), now() FROM unnest(p_ids) AS x WHERE x IS NOT NULL
  ON CONFLICT (knowledge_id) DO UPDATE
    SET used_delta = knowledge_usage.used_delta + 1, last_used_at = now(), updated_at = now();
$$;
-- 書き戻し: 足した分を消しながら（同じ1文で）ai_reply_knowledge に足す。消えたナレッジの分は捨てる
-- 2026-12-24 統括役（竹内さんの決め KB b072a32c・owner_questions 5780f8a0「はい」・12/24 22:50 に本番へ入れた）:
--   12/23・12/24 に statement timeout。ai_reply_knowledge の更新は HOT が 9% で毎回 HNSW を含む索引に書く（100行で約5秒）。
--   1回に回す件数（p_limit・既定 100・残りは次の回へ）と FOR UPDATE SKIP LOCKED（ロックで待たない）。返り値はこの回に畳んだ行の数。
--   呼ぶ側（app/lib/knowledge-usage.ts foldKnowledgeUsage）は、返り値が p_limit より小さくなるまで、回数と時間の中で繰り返す。
--   引数なしの古い版は消す（同じ名前が2つあると引数なしの呼び出しが「どちらか決まらない」で落ちる）。
--   2026-11-22 作業員N2（台帳 #593）: WHERE の無い DELETE は Supabase の safeupdate で止まる → USING と WHERE で消す
DROP FUNCTION IF EXISTS fold_knowledge_usage();
CREATE OR REPLACE FUNCTION fold_knowledge_usage(p_limit integer DEFAULT 100)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  WITH pick AS (
    SELECT knowledge_id FROM knowledge_usage
    ORDER BY last_used_at
    LIMIT GREATEST(COALESCE(p_limit, 100), 1)
    FOR UPDATE SKIP LOCKED
  ),
  d AS (
    DELETE FROM knowledge_usage ku USING pick WHERE ku.knowledge_id = pick.knowledge_id
    RETURNING ku.knowledge_id, ku.used_delta, ku.last_used_at
  ),
  u AS (
    UPDATE ai_reply_knowledge k
    SET used_count = COALESCE(k.used_count, 0) + d.used_delta,
        last_used_at = GREATEST(COALESCE(k.last_used_at, d.last_used_at), d.last_used_at)
    FROM d WHERE k.id = d.knowledge_id AND d.used_delta > 0
    RETURNING k.id
  )
  SELECT count(*) INTO n FROM d;
  RETURN n;
END $$;

-- テンプレート使用回数アトミックインクリメント（RMW競合を排除）
CREATE OR REPLACE FUNCTION increment_template_use_count(p_id UUID)
RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
  UPDATE templates
  SET use_count = COALESCE(use_count, 0) + 1,
      last_used_at = NOW()
  WHERE id = p_id;
$$;
-- 2026-11-18 作業員H（竹内さん「LINE が重い」・Disk IO の使い切り）: ivfflat＋probes=100 は毎回索引を全部読んでいた → HNSW に替えた（scripts/sql/rag-index-1118.sql・戻す rag-index-1118-rollback.sql）（knowledge は halfvec の写しに HNSW・ivfflat は並びの式のせいで一度も使われていなかった）
DROP INDEX IF EXISTS ai_reply_knowledge_embedding_idx;
-- match_reply_knowledge: 4引数版(boost_state付き)を正本とする。3引数overloadはPGRST203の原因になるため削除（正本と別の関数なので消しても困らない）。
-- ※ 正本は末尾の「RAG の厳密化」節（2026-09-13: 加点方式・source 返却）だけに置く。
--   2026-10-17: ここと⑥にあった古い版（戻り値が違う）の DROP→CREATE を外した。毎晩「古い版に戻す→正本に戻す」を繰り返し、
--   300秒の時間切れで間に止まると関数が消える／古い版のまま残るため（同じ事故: match_design_thinking_exact が消えた）。
--   決まり: 関数は CREATE OR REPLACE だけ。戻り値を変える時だけ「-- @atomic-begin」〜「-- @atomic-end」で DROP と CREATE を1回の呼び出し（1つのトランザクション）にまとめる
DROP FUNCTION IF EXISTS match_reply_knowledge(vector, integer, integer);

-- トリガーアクションルールテーブル（キーワード→AIXアクション マッピング）
CREATE TABLE IF NOT EXISTS trigger_action_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action_type TEXT NOT NULL,
  keyword TEXT NOT NULL,
  occurrence_count INTEGER DEFAULT 0,
  total_occurrence INTEGER DEFAULT 0,
  confidence FLOAT DEFAULT 0.0,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(action_type, keyword)
);
CREATE INDEX IF NOT EXISTS idx_trigger_action_rules_action ON trigger_action_rules(action_type);
CREATE INDEX IF NOT EXISTS idx_trigger_action_rules_confidence ON trigger_action_rules(confidence DESC);

-- ── trigger_action_rules.category: 行タイプのDB側一元分類（2026-08-22）──
-- keyword 接頭辞による NOT LIKE 6連チェーン（brain-core / suggest-next-action /
-- aix-shadow-eval / learn-trigger-rules に分散・除外漏れバグあり）を廃止し、
-- BEFORE INSERT/UPDATE トリガーで category を自動分類する。書き込み側コードは無変更でよい。
-- 分類:
--   'chain_rule'         : AFTER:%（チェーンルール。learn-trigger-rules が upsert）
--   'stats'              : 統計5種（SUGGESTION_ACCEPT_RATE% / PREDICTION_ACCURACY% /
--                          SUBMODE_ACCEPT:% / SOURCE_ACCEPT_RATE% / TEMPLATE_HINT_ACCEPT_RATE:%）
--   'boundary_rule'      : BOUNDARY%（線引きルール行。brain-core L812 が読む）
--   'manual_rule_legacy' : MANUAL_RULE:%（旧形式の手動ルール残存行）
--   'keyword_rule'       : 上記以外（通常の n-gram キーワードルール・デフォルト）
ALTER TABLE trigger_action_rules ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'keyword_rule';

-- keyword 接頭辞 → category の単一真実源（トリガーとバックフィルの両方から呼ぶ）
CREATE OR REPLACE FUNCTION trigger_rule_category(p_keyword TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p_keyword LIKE 'AFTER:%' THEN 'chain_rule'
    WHEN p_keyword LIKE 'SUGGESTION_ACCEPT_RATE%'
      OR p_keyword LIKE 'PREDICTION_ACCURACY%'
      OR p_keyword LIKE 'SUBMODE_ACCEPT:%'
      OR p_keyword LIKE 'SOURCE_ACCEPT_RATE%'
      OR p_keyword LIKE 'TEMPLATE_HINT_ACCEPT_RATE:%' THEN 'stats'
    WHEN p_keyword LIKE 'BOUNDARY%' THEN 'boundary_rule'
    WHEN p_keyword LIKE 'MANUAL_RULE:%' THEN 'manual_rule_legacy'
    ELSE 'keyword_rule'
  END;
$$;

-- BEFORE INSERT/UPDATE で category を keyword から自動導出（手動セット値も常に上書き＝分類の一元管理）
CREATE OR REPLACE FUNCTION set_trigger_action_rule_category()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.category := trigger_rule_category(NEW.keyword);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_trigger_action_rules_set_category
BEFORE INSERT OR UPDATE ON trigger_action_rules
FOR EACH ROW EXECUTE FUNCTION set_trigger_action_rule_category();

-- バックフィル（冪等: 分類がズレている行のみ更新）
UPDATE trigger_action_rules
SET category = trigger_rule_category(keyword)
WHERE category IS DISTINCT FROM trigger_rule_category(keyword);

CREATE INDEX IF NOT EXISTS idx_trigger_action_rules_category ON trigger_action_rules(category);
CREATE INDEX IF NOT EXISTS idx_trigger_action_rules_category_conf ON trigger_action_rules(category, confidence DESC);

-- テンプレートフレーズ学習テーブル（送信済みフレーズの蓄積・テンプレ画面でアナウンス用）
CREATE TABLE IF NOT EXISTS template_phrase_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action_type TEXT NOT NULL,
  conversation_status TEXT NOT NULL DEFAULT 'hearing',
  phrase TEXT NOT NULL,
  usage_count INTEGER DEFAULT 1,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(action_type, conversation_status, phrase)
);
CREATE INDEX IF NOT EXISTS idx_template_phrase_logs_action ON template_phrase_logs(action_type, conversation_status);

-- テンプレート選択ログ（どのテンプレを選んだか・AIおすすめと一致したか・修正したか）
CREATE TABLE IF NOT EXISTS template_selection_logs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now(),
  conversation_id TEXT,
  conversation_status TEXT,
  template_id UUID,
  template_category TEXT,
  recommended_rank INTEGER,
  was_recommended BOOLEAN DEFAULT false,
  was_adapted BOOLEAN DEFAULT false,
  was_modified_after_adapt BOOLEAN DEFAULT false,
  original_text TEXT,
  adapted_text TEXT,
  final_sent_text TEXT,
  aix_action_type TEXT
);
CREATE INDEX IF NOT EXISTS idx_tsl_conversation_id ON template_selection_logs(conversation_id);
CREATE INDEX IF NOT EXISTS idx_tsl_template_id ON template_selection_logs(template_id);
CREATE INDEX IF NOT EXISTS idx_tsl_created_at ON template_selection_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tsl_recommended_rank ON template_selection_logs(recommended_rank);
ALTER TABLE template_selection_logs ADD COLUMN IF NOT EXISTS modification_analyzed BOOLEAN DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_tsl_not_analyzed ON template_selection_logs(modification_analyzed) WHERE modification_analyzed = false;
-- AIX→テンプレート全チェーン学習: どのバナー/フローからモーダルを開いたか（post_aix / apply_step1 / aix_flow / direct 等）
ALTER TABLE template_selection_logs ADD COLUMN IF NOT EXISTS open_context TEXT;
-- AIXピッカーのサブモード（check_pattern / app_sub_mode / send_mode / followup submode / pickup type）
ALTER TABLE template_selection_logs ADD COLUMN IF NOT EXISTS picker_mode TEXT;
CREATE INDEX IF NOT EXISTS idx_tsl_aix_chain ON template_selection_logs(aix_action_type, picker_mode) WHERE aix_action_type IS NOT NULL;
-- CHAIN-2: テンプレート連続送信のチェーン学習（同一AIXセッション内の何番目か・直前テンプレ・セッショングルーピングID）
ALTER TABLE template_selection_logs ADD COLUMN IF NOT EXISTS sequence_no INTEGER DEFAULT 1;
ALTER TABLE template_selection_logs ADD COLUMN IF NOT EXISTS prev_template_id UUID;
ALTER TABLE template_selection_logs ADD COLUMN IF NOT EXISTS aix_session_id TEXT;
CREATE INDEX IF NOT EXISTS idx_tsl_aix_session ON template_selection_logs(aix_session_id) WHERE aix_session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tsl_prev_template ON template_selection_logs(prev_template_id) WHERE prev_template_id IS NOT NULL;
-- テンプレ却下学習: brain の template_hint スナップショット（送信時に conversations.suggested_aix_meta がワイプされるため、select フェーズで記録して不一致学習に使う）
ALTER TABLE template_selection_logs ADD COLUMN IF NOT EXISTS brain_template_hint TEXT;
CREATE INDEX IF NOT EXISTS idx_tsl_brain_hint ON template_selection_logs(brain_template_hint) WHERE brain_template_hint IS NOT NULL;

-- AI最適化後修正パターンの学習ルールテーブル（カテゴリ別・自動蓄積）
CREATE TABLE IF NOT EXISTS adaptation_improvement_rules (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now(),
  last_triggered_at TIMESTAMPTZ DEFAULT now(),
  category TEXT NOT NULL,
  rule_text TEXT NOT NULL,
  confidence FLOAT DEFAULT 0.5,
  example_count INTEGER DEFAULT 1,
  is_active BOOLEAN DEFAULT true
);
CREATE INDEX IF NOT EXISTS idx_air_category ON adaptation_improvement_rules(category) WHERE is_active = true;

-- AIXアクションパターン学習テーブル
-- 「このステータスでこのアクションが取られた」を蓄積して次アクション提案に活用
CREATE TABLE IF NOT EXISTS action_pattern_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_status TEXT NOT NULL,
  action_type TEXT NOT NULL,
  customer_msg_summary TEXT,
  source TEXT DEFAULT 'manual',
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_action_pattern_logs_status ON action_pattern_logs(conversation_status);
CREATE INDEX IF NOT EXISTS idx_action_pattern_logs_action ON action_pattern_logs(action_type);
CREATE INDEX IF NOT EXISTS idx_action_pattern_logs_created_at ON action_pattern_logs(created_at DESC);
ALTER TABLE action_pattern_logs ADD COLUMN IF NOT EXISTS previous_action_type TEXT;

-- line_tasks: estimate_sheet を許可
ALTER TABLE line_tasks DROP CONSTRAINT IF EXISTS line_tasks_task_type_check;
ALTER TABLE line_tasks ADD CONSTRAINT line_tasks_task_type_check
  CHECK (task_type IN ('property_check', 'property_send', 'estimate_sheet'));

-- line_tasks: 同一会話×タスクタイプのペンディングは1件のみ（重複🔍確認中防止）
DELETE FROM line_tasks
WHERE id IN (
  SELECT id FROM (
    SELECT id,
           ROW_NUMBER() OVER (
             PARTITION BY conversation_id, task_type
             ORDER BY created_at ASC
           ) AS rn
    FROM line_tasks
    WHERE status = 'pending'
  ) sub
  WHERE rn > 1
);
CREATE UNIQUE INDEX IF NOT EXISTS line_tasks_conv_type_pending_unique
ON line_tasks (conversation_id, task_type)
WHERE status = 'pending';

-- aix_usage_logs: AIXフロー使用ログ（どのAIX+テンプレートが送信されたか）
CREATE TABLE IF NOT EXISTS aix_usage_logs (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  conversation_id text NOT NULL,
  aix_type text NOT NULL,
  template_name text,
  template_category text,
  conversation_status text,
  created_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_aix_usage_logs_conversation_id ON aix_usage_logs(conversation_id);
CREATE INDEX IF NOT EXISTS idx_aix_usage_logs_created_at ON aix_usage_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_aix_usage_logs_aix_type ON aix_usage_logs(aix_type);
CREATE INDEX IF NOT EXISTS idx_aix_usage_logs_conv_created ON aix_usage_logs(conversation_id, created_at DESC);

-- draft_pending_at ADD COLUMN（後続のインデックスより前に必要）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS draft_pending_at TIMESTAMPTZ;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS draft_attempted_at TIMESTAMPTZ;

-- パフォーマンス強化: 毎分Cronが叩くカラムのインデックス
CREATE INDEX IF NOT EXISTS idx_conversations_draft_pending_at ON conversations(draft_pending_at) WHERE draft_pending_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_conversations_draft_attempted_at ON conversations(draft_attempted_at) WHERE draft_attempted_at IS NOT NULL;

-- ai_reply_knowledge の ilike '%差分学習%' / '%修正対比%' 全件スキャン削減
CREATE INDEX IF NOT EXISTS idx_ai_reply_knowledge_title_pattern ON ai_reply_knowledge(title text_pattern_ops);
ALTER TABLE aix_usage_logs DISABLE ROW LEVEL SECURITY;

-- viewings テーブル（内覧予定管理・アナウンス自動化用）
CREATE TABLE IF NOT EXISTS viewings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id TEXT NOT NULL,
  customer_name TEXT,
  viewing_date DATE NOT NULL,
  viewing_time TIME,
  status TEXT DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'done', 'cancelled')),
  pre_announce_sent BOOLEAN DEFAULT FALSE,
  post_announce_sent BOOLEAN DEFAULT FALSE,
  cheer_sent BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE viewings ADD COLUMN IF NOT EXISTS cheer_sent BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_viewings_date ON viewings(viewing_date);
CREATE INDEX IF NOT EXISTS idx_viewings_conversation ON viewings(conversation_id);
ALTER TABLE viewings DISABLE ROW LEVEL SECURITY;

-- match_reply_examples: 正本は「customer_intent × staff_reply_intent ペア学習（2026-08-24）」節だけに置く
--   （2026-10-17: ここにあった古い版＝customer_intent なしの DROP→CREATE を外した。毎晩の作り直しの間に止まると消える・古い版が残るため）

-- ai_reply_examples: 会話紐付け（返信→成果の帰属追跡・ループ学習用）
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_ai_reply_examples_conv_id ON ai_reply_examples(conversation_id);

-- ai_reply_examples: 実際の送信時刻（G-04: page.tsx から sentAt を受け取り保存）
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ;

-- 路線別駅順序テーブル（隣駅展開・広げて検索用）
CREATE TABLE IF NOT EXISTS line_stations (
  line_name TEXT NOT NULL,
  station_name TEXT NOT NULL,
  order_idx INT NOT NULL,
  PRIMARY KEY (line_name, station_name)
);
CREATE INDEX IF NOT EXISTS idx_line_stations_line ON line_stations(line_name);
CREATE INDEX IF NOT EXISTS idx_line_stations_station ON line_stations(station_name);

-- pg_trgm 拡張（表記ゆれ吸収・類似検索）
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS idx_station_map_token_trgm ON station_map USING gin (token gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_region_map_token_trgm ON region_map USING gin (token gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_line_stations_station_trgm ON line_stations USING gin (station_name gin_trgm_ops);

CREATE OR REPLACE FUNCTION find_similar_station(query_text TEXT, threshold FLOAT DEFAULT 0.35)
RETURNS TABLE(token TEXT, ward TEXT, realpro_lines JSONB, itandi_lines JSONB, reins_line TEXT, similarity_score FLOAT)
LANGUAGE sql STABLE AS $$
  SELECT token, ward, realpro_lines, itandi_lines, reins_line,
         similarity(token, query_text) AS similarity_score
  FROM station_map
  WHERE similarity(token, query_text) >= threshold
  ORDER BY similarity_score DESC LIMIT 3;
$$;

CREATE OR REPLACE FUNCTION find_similar_region(query_text TEXT, threshold FLOAT DEFAULT 0.35)
RETURNS TABLE(token TEXT, ward TEXT, similarity_score FLOAT)
LANGUAGE sql STABLE AS $$
  SELECT token, ward, similarity(token, query_text) AS similarity_score
  FROM region_map
  WHERE similarity(token, query_text) >= threshold
  ORDER BY similarity_score DESC LIMIT 3;
$$;

CREATE OR REPLACE FUNCTION find_similar_line_station(query_text TEXT, threshold FLOAT DEFAULT 0.35)
RETURNS TABLE(station_name TEXT, line_name TEXT, token TEXT, ward TEXT, realpro_lines JSONB, itandi_lines JSONB, reins_line TEXT, similarity_score FLOAT)
LANGUAGE sql STABLE AS $$
  SELECT ls.station_name, ls.line_name, sm.token, sm.ward,
         sm.realpro_lines, sm.itandi_lines, sm.reins_line,
         similarity(ls.station_name, query_text) AS similarity_score
  FROM line_stations ls
  LEFT JOIN station_map sm ON sm.token = ls.station_name
  WHERE similarity(ls.station_name, query_text) >= threshold
  ORDER BY similarity_score DESC LIMIT 5;
$$;

-- ai_reply_examples: 自動品質チェック結果フラグ
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS quality_auto_ok BOOLEAN;

-- conversations: 自動送信フラグ（Phase3 auto-send準備用）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS auto_send_enabled BOOLEAN DEFAULT FALSE;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS auto_sent_at TIMESTAMPTZ;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS auto_sent_draft TEXT;
-- 2026-09-18 竹内「自動ボタンに切り替えたお客さんは AIX以外自動で返信される」:
--   いつ自動に切り替えたか（本物のお客様に自動送信する機能なので、切替の時刻を残す）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS auto_send_enabled_at TIMESTAMPTZ;

-- AI テンプレート候補テーブル（AIXボタン送信後に候補として蓄積し、採用でtemplatesに昇格）
CREATE TABLE IF NOT EXISTS ai_template_candidates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action_type TEXT NOT NULL,
  category TEXT NOT NULL,
  suggested_title TEXT NOT NULL,
  template_text TEXT NOT NULL,
  conversation_id TEXT,
  is_adopted BOOLEAN DEFAULT FALSE,
  is_dismissed BOOLEAN DEFAULT FALSE,
  adopted_template_id UUID REFERENCES templates(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_template_candidates_action ON ai_template_candidates(action_type);
CREATE INDEX IF NOT EXISTS idx_ai_template_candidates_pending ON ai_template_candidates(is_adopted, is_dismissed);

-- AIX編集検知カラム（ユーザーがAI生成文を編集して送信した場合にaix_editとして記録）
ALTER TABLE ai_template_candidates ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE ai_template_candidates ADD COLUMN IF NOT EXISTS original_text TEXT NULL;

-- P1: テンプレ候補の根拠・証拠カウント・却下理由（候補品質改善）
-- reason: なぜこの候補が出たか / evidence_count: 同じ編集パターンの観測回数（dedup時にカウントアップ）
-- dismissed_reason: スタッフが却下した理由（P5理由チップ → corpus2skill週次学習の材料）
ALTER TABLE ai_template_candidates ADD COLUMN IF NOT EXISTS reason TEXT;
ALTER TABLE ai_template_candidates ADD COLUMN IF NOT EXISTS evidence_count INTEGER DEFAULT 1;
ALTER TABLE ai_template_candidates ADD COLUMN IF NOT EXISTS dismissed_reason TEXT;

-- LX-4: 予測アクション追跡カラム
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS suggested_action TEXT DEFAULT NULL;

-- P1: AIX経由テンプレのuse_count計測（どのテンプレIDが使われたか記録）
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS template_id UUID DEFAULT NULL;

-- P4: AIX送信メッセージの厳密特定（LINE message id + 送信時刻）
-- auto-template-candidates が ±10分ヒューリスティックではなく sent_at ベースの厳密マッチを行える
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS line_message_id TEXT DEFAULT NULL;
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ DEFAULT NULL;
ALTER TABLE action_pattern_logs ADD COLUMN IF NOT EXISTS predicted_action TEXT DEFAULT NULL;

-- PA-1: previous_action_type の確実な記録（in-memory refのリロード消失対策）
-- aix_usage_logs にも前アクションを持たせ、action_pattern_logs は conversation_id でDB復元・バックフィル可能にする
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS previous_action_type TEXT DEFAULT NULL;
ALTER TABLE action_pattern_logs ADD COLUMN IF NOT EXISTS conversation_id TEXT DEFAULT NULL;

-- 中5: 提案経路の記録（suggest-next-action レスポンスの source: keyword_hardcode / trigger_rule / chain_rule / ai_fallback 等）
-- update-action-confidence cron が action×source 粒度で SOURCE_ACCEPT_RATE:{action}:{source} を集計するのに使う
ALTER TABLE action_pattern_logs ADD COLUMN IF NOT EXISTS suggestion_source TEXT DEFAULT NULL;

-- 案5: AIX提案バナー却下理由の即時キャプチャ（✕タップ→3択チップ）
-- 'timing_early'（タイミング早い）| 'wrong_action'（アクション違う）| 'already_done'（もう対応済み）
-- suggestion_dismissed のログにのみ入る。学習側が「なぜ却下されたか」を区別できるようにする
ALTER TABLE action_pattern_logs ADD COLUMN IF NOT EXISTS dismissed_reason TEXT DEFAULT NULL;

-- SUB-1: AIXピッカー選択のサブパターンを記録（学習精度・成果集計の粒度向上）
-- check_pattern: property_check_result のサブパターン（available/unavailable/alternative/vacate_date等）
-- app_sub_mode: application_push のサブモード（push/confirm/docs_request/format）
-- send_mode: property_send のモード（normal/new_arrival/widen/alternative）
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS check_pattern TEXT DEFAULT NULL;
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS app_sub_mode TEXT DEFAULT NULL;
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS send_mode TEXT DEFAULT NULL;

-- 失注分析済みフラグ（auto-analyze-losers の毎日再課金防止）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS loss_analyzed_at TIMESTAMPTZ;

-- 成功パターン学習の重複実行ガード（notify-viewing の after() 二重起動・リトライ防止）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS success_pattern_at TIMESTAMPTZ;

-- 下書き生成の試行時刻（generate-pending-drafts のorphaned救済リトライ制御。
-- インメモリMapはVercelサーバーレスでインスタンス間共有不可のためDB側フラグで10分スキップを実現）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS draft_attempted_at TIMESTAMPTZ;

-- P5: 成果アトリビューション週次集計（どのAIXアクション・テンプレが内覧/申込/成約に繋がったか）
-- calc-aix-attribution cron（毎週日曜 JST 04:00）が過去7日分を集計して保存
CREATE TABLE IF NOT EXISTS aix_action_attribution (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  action_type TEXT NOT NULL,
  template_id UUID,
  template_label TEXT,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  usage_count INTEGER DEFAULT 0,
  unique_conversations INTEGER DEFAULT 0,
  viewing_reached INTEGER DEFAULT 0,
  application_reached INTEGER DEFAULT 0,
  closed_won INTEGER DEFAULT 0,
  viewing_rate NUMERIC(5,3),
  application_rate NUMERIC(5,3),
  win_rate NUMERIC(5,3),
  calculated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_aix_action_attribution_unique
  ON aix_action_attribution (action_type, COALESCE(template_id::text, 'none'), period_start);
CREATE INDEX IF NOT EXISTS idx_aix_action_attribution_period ON aix_action_attribution(period_start DESC);

-- ⑥ embedding_cache テーブル（OpenAI embedding の永続キャッシュ・再起動後も再利用）
CREATE TABLE IF NOT EXISTS embedding_cache (
  text_key TEXT PRIMARY KEY,
  embedding JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ai_reply_knowledge: 仮説検証ループ（RLHF学習）
-- hypothesis → 確認中 / confirmed → 5回以上・正解率70%以上 / rejected → 5回以上・外れ率70%以上
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS hypothesis_status TEXT DEFAULT 'hypothesis';
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS apply_count INT DEFAULT 0;
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS correct_count INT DEFAULT 0;
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS wrong_count INT DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_ai_reply_knowledge_hypothesis ON ai_reply_knowledge(hypothesis_status);

-- knowledge_apply_log: どのルールをどの会話で適用したか追跡（フィードバックループの橋渡し）
CREATE TABLE IF NOT EXISTS knowledge_apply_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  knowledge_id UUID REFERENCES ai_reply_knowledge(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL,
  example_id UUID REFERENCES ai_reply_examples(id) ON DELETE SET NULL,
  applied_at TIMESTAMPTZ DEFAULT NOW(),
  result TEXT DEFAULT 'pending' CHECK (result IN ('pending', 'correct', 'wrong'))
);
CREATE INDEX IF NOT EXISTS idx_knowledge_apply_log_knowledge ON knowledge_apply_log(knowledge_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_apply_log_conversation ON knowledge_apply_log(conversation_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_apply_log_conv_pending ON knowledge_apply_log(conversation_id, result) WHERE result = 'pending';
-- C05: generate-reply と aix/action が同一 conversation_id に書くため、どちら由来かを区別するカラムを追加
--      confirm_knowledge_feedback を source でスコープすることで誤フィードバック混入を防ぐ
ALTER TABLE knowledge_apply_log ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'generate_reply';
CREATE INDEX IF NOT EXISTS idx_knowledge_apply_log_source ON knowledge_apply_log(source);

-- confirm_knowledge_feedback: 正解/外れを記録し自動昇格/降格する
-- C05: p_source (NULL=全ソース対象 / 'generate_reply' | 'aix_action' = 絞り込み) を追加
-- RLHF-002: 直近24時間のpendingのみ対象（会話全体の巻き込み反転を防止しつつ、翌日返信の学習漏れを防ぐ / 改善②で1時間→24時間に拡大）
CREATE OR REPLACE FUNCTION confirm_knowledge_feedback(
  p_conversation_id TEXT,
  p_result TEXT,
  p_source TEXT DEFAULT NULL
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_knowledge_ids UUID[];
BEGIN
  SELECT ARRAY_AGG(DISTINCT knowledge_id) INTO v_knowledge_ids
  FROM knowledge_apply_log
  WHERE conversation_id = p_conversation_id AND result = 'pending'
    AND (p_source IS NULL OR source = p_source)
    AND applied_at > NOW() - INTERVAL '7 days';
  IF v_knowledge_ids IS NULL OR ARRAY_LENGTH(v_knowledge_ids, 1) = 0 THEN RETURN; END IF;
  UPDATE knowledge_apply_log
  SET result = p_result
  WHERE conversation_id = p_conversation_id AND result = 'pending'
    AND (p_source IS NULL OR source = p_source)
    AND applied_at > NOW() - INTERVAL '7 days';
  UPDATE ai_reply_knowledge
  SET
    apply_count   = COALESCE(apply_count, 0) + 1,
    correct_count = CASE WHEN p_result = 'correct' THEN COALESCE(correct_count, 0) + 1 ELSE COALESCE(correct_count, 0) END,
    wrong_count   = CASE WHEN p_result = 'wrong'   THEN COALESCE(wrong_count, 0)   + 1 ELSE COALESCE(wrong_count, 0) END,
    last_applied_at = NOW()
  WHERE id = ANY(v_knowledge_ids);
  UPDATE ai_reply_knowledge
  SET hypothesis_status = CASE
    WHEN apply_count >= 5 AND correct_count::float / NULLIF(apply_count::float, 0) >= 0.7 THEN 'confirmed'
    WHEN apply_count >= 5 AND wrong_count::float   / NULLIF(apply_count::float, 0) >= 0.7 THEN 'rejected'
    ELSE hypothesis_status
  END
  WHERE id = ANY(v_knowledge_ids) AND apply_count >= 5
    -- 2026-11-20 作業員H: 値が変わる行だけ書く（同じ値の書き直しも行を丸ごと新しく書き、索引9本に足していた・WAL）
    AND hypothesis_status IS DISTINCT FROM (CASE
    WHEN apply_count >= 5 AND correct_count::float / NULLIF(apply_count::float, 0) >= 0.7 THEN 'confirmed'
    WHEN apply_count >= 5 AND wrong_count::float   / NULLIF(apply_count::float, 0) >= 0.7 THEN 'rejected'
    ELSE hypothesis_status
  END);
END;
$$;

-- templates: テンプレート採用率トラッキング（RLHFループ）
-- おすすめとして提示された回数・実際に選ばれた回数を記録し採用率を算出する
ALTER TABLE templates ADD COLUMN IF NOT EXISTS recommend_shown_count INT DEFAULT 0;
ALTER TABLE templates ADD COLUMN IF NOT EXISTS recommend_picked_count INT DEFAULT 0;

-- increment_template_recommend_shown: おすすめ提示時に shown_count を一括 +1
CREATE OR REPLACE FUNCTION increment_template_recommend_shown(p_ids UUID[])
RETURNS void LANGUAGE sql AS $$
  UPDATE templates SET recommend_shown_count = COALESCE(recommend_shown_count,0)+1 WHERE id = ANY(p_ids)
$$;

-- increment_template_recommend_picked: おすすめから選択時に picked_count を +1
CREATE OR REPLACE FUNCTION increment_template_recommend_picked(p_id UUID)
RETURNS void LANGUAGE sql AS $$
  UPDATE templates SET recommend_picked_count = COALESCE(recommend_picked_count,0)+1 WHERE id = p_id
$$;

-- next_action_logs: 次のアクション予測 vs 実際の行動を記録し差分学習するためのテーブル
CREATE TABLE IF NOT EXISTS next_action_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID REFERENCES property_customers(id) ON DELETE CASCADE,
  conversation_id TEXT,
  predicted_action TEXT NOT NULL,
  predicted_at TIMESTAMPTZ DEFAULT NOW(),
  validated BOOLEAN DEFAULT FALSE,
  actual_aix_type TEXT,
  actual_message_preview TEXT,
  was_accurate BOOLEAN,
  gap_analysis TEXT,
  validated_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_next_action_logs_customer ON next_action_logs(customer_id, validated, predicted_at DESC);

-- ai_reply_examples: 物件ピックアップした の構成パーツ別JSON（コンポーネント学習ループ用）
-- intro / pickup / vacating / invite / calendar / closing の各パーツを保存し差分を構成単位で追跡
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS ai_components JSONB;

-- ai_reply_examples: テンプレートIDの紐付け（テンプレート→送信→成果の学習ループ用）
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS template_id UUID DEFAULT NULL;
-- aix_usage_logs: サブパターン詳細列（どのピッカー選択をしたか）
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS check_pattern TEXT DEFAULT NULL;
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS app_sub_mode TEXT DEFAULT NULL;
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS send_mode TEXT DEFAULT NULL;

-- ai_prompt_rules: オペレーター設定ルール（動的プロンプト注入・コード外管理）
-- action_type=NULL → 全アクション・generate-reply にも適用（グローバルルール）
-- condition_key=NULL → 常時適用（条件なし）
-- 冪等性: rule_key UNIQUE + ON CONFLICT DO NOTHING で migration 再実行しても重複しない
CREATE TABLE IF NOT EXISTS ai_prompt_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_key TEXT UNIQUE NOT NULL,
  action_type TEXT,
  condition_key TEXT,
  condition_value TEXT,
  rule_text TEXT NOT NULL,
  reason TEXT,
  priority INT DEFAULT 5,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_prompt_rules_action ON ai_prompt_rules(action_type);
CREATE INDEX IF NOT EXISTS idx_ai_prompt_rules_active ON ai_prompt_rules(is_active) WHERE is_active = TRUE;

-- 初期ルール（ON CONFLICT DO NOTHING で冪等・重複挿入しない）
INSERT INTO ai_prompt_rules (rule_key, action_type, condition_key, condition_value, rule_text, reason, priority) VALUES

('APP-EST-001', 'application_push', 'has_estimate', 'true',
 '物件アピール（①）では「費用」「見積書」「初期費用」への言及は絶対禁止。お客様はすでに見積書を受け取っており、①で再言及するのは信頼低下の原因。②CTAのみ「初期費用面もお気に召されましたら」と一言触れる。',
 '申込誘導で見積書を再言及するバグをユーザーが報告（2026-07-09）。hasEst=true時は①での費用言及を完全禁止にする最重要ルール。',
 10),

('APP-DOCS-001', 'application_push', 'app_sub_mode', 'docs_request',
 '書類依頼リストに「保険証」を絶対に含めないこと（申込時不要）。本人確認書類は「運転免許証」または「マイナンバーカード」の2種のみ明記。「等」を付けて曖昧にしない。',
 '保険証は申込時不要。誤って依頼するとお客様が混乱し信頼を失う。2種類のみ明記が必須。',
 9),

('APP-CONF-001', 'application_push', 'app_sub_mode', 'confirm',
 '申込確認メッセージは2行のみ厳守。①「かしこまりました！！」②「[物件名]お申込みさせて頂きます😊！！」。書類案内・費用・審査説明は一切追加しない。',
 'confirmでは短い確認文が自然。長い返信はお客様を混乱させ次工程への信頼を損なう。',
 8),

('VIEW-MULTI-001', 'viewing_invite', NULL, NULL,
 'カレンダーに複数の案内可能日時がある場合は、全日程を漏れなく提示すること。1日だけ案内して他の日程を省略することは絶対禁止。',
 '1日しか提示しないとお客様の都合が合わず内覧キャンセルになりやすい。全日程提示が成約率に直結する。',
 9),

('PROP-VCC-001', 'property_recommendation', 'vacancy_status', 'scheduled',
 '退去予定物件（現在入居中）を紹介する際は、内覧がまだできないことを必ず明記すること。「現在入居中のため内覧はまだできないお部屋ですが、お申込みで確保可能です」の旨を含める。',
 '内覧できないと知らずに来店するトラブルを防ぐ。透明性がお客様の信頼に繋がる。',
 9),

('GLOB-PREAMBLE-001', NULL, NULL, NULL,
 '「お伝えしたいことがあります」「一点お知らせ」「実は〜なのですが」などの前振り表現は使わない。本題から直接入ること。',
 'LINEでは前振りは回りくどく不自然。直接本題に入ることがスモラのトーンに合う。',
 7),

('GLOB-PUNCT-001', NULL, NULL, NULL,
 '文末を「？」で終わることは禁止。必ず「！！」で締めること。例: 「いかがでしょうか！！」「ご確認いただけますでしょうか！！」',
 'スモラのブランドトーンは「！！」で統一。「？」は消極的な印象を与え成約率が下がる。',
 7),

('GLOB-TIKTOK-001', NULL, NULL, NULL,
 'TikTok・YouTube・SNS・インターネット上の情報への言及は絶対禁止。不動産仲介のプロとして直接的な情報のみを提供する。',
 'SNS言及はプロフェッショナリズムを損なう。スモラはSNS経由の問い合わせもあるため混乱を招く。',
 8)

ON CONFLICT (rule_key) DO NOTHING;

-- ① conversations.draft_pending_at ADD COLUMN 漏れ修正
-- （インデックスは613行目に先行して追加されていたが ADD COLUMN が抜けていた）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS draft_pending_at TIMESTAMPTZ;

-- ② LINE ブロック/フォロー解除ステータス管理
-- line_status: 'active'（通常）| 'blocked'（ブロック済み）| 'unfollowed'（フォロー解除）
-- unfollow イベント受信時に自動更新 → フォロー解除済みお客様への送信を防止
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS line_status TEXT DEFAULT 'active';
ALTER TABLE line_contacts ADD COLUMN IF NOT EXISTS line_status TEXT DEFAULT 'active';
CREATE INDEX IF NOT EXISTS idx_conversations_line_status ON conversations(line_status) WHERE line_status != 'active';
CREATE INDEX IF NOT EXISTS idx_line_contacts_line_status ON line_contacts(line_status) WHERE line_status != 'active';

-- ③ cron実行ログ（14個のcronが動いているが実行記録が全くない問題を解決）
-- cron_name: 'analyze-diffs' | 'calc-aix-attribution' | 'morning-report' 等
-- ok=false + error_message でサイレント失敗を検知可能
CREATE TABLE IF NOT EXISTS cron_run_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cron_name TEXT NOT NULL,
  started_at TIMESTAMPTZ DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  ok BOOLEAN,
  result_json JSONB,
  error_message TEXT
);
CREATE INDEX IF NOT EXISTS idx_cron_run_logs_name_at ON cron_run_logs(cron_name, started_at DESC);

-- ④ AIX生成文案ログ（AIXが生成した文案を保存しAI改善ループを完成させる）
-- generated_text: AIXが生成したが実際に送られたかどうかは line_message_id で照合
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS generated_text TEXT;

-- ⑤ ai_prompt_rules.updated_at（手動編集時刻を追跡）
ALTER TABLE ai_prompt_rules ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

-- ⑦ was_edited: AIXが生成した文をスタッフが編集して送ったか（断線④修正）
-- AixModal側でaiDraftとpreviewを比較して算出し、log-aix-usage経由で記録される
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS was_edited BOOLEAN;

-- ⑥ match_reply_knowledge の古い版の再定義はここから外した（2026-10-17）。正本は末尾の「RAG の厳密化」節（2026-09-13）だけ

-- 自動返信化準備スコアの時系列スナップショット（週次 upsert で最新1件になるのを防ぐ）
CREATE TABLE IF NOT EXISTS aix_readiness_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_date date NOT NULL,
  aix_type text NOT NULL,
  acceptance_rate numeric,
  edit_rate numeric,
  ready boolean NOT NULL DEFAULT false,
  reason text,
  created_at timestamptz DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS aix_readiness_snapshots_date_type_idx
  ON aix_readiness_snapshots (report_date, aix_type);

-- AIXフロー誘導ガイドのバージョン履歴（毎日 upsert で上書きされる aix_flow_guide の変遷を保存）
CREATE TABLE IF NOT EXISTS ai_prompt_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prompt_key text NOT NULL,
  content text NOT NULL,
  created_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_prompt_versions_key_idx ON ai_prompt_versions (prompt_key, created_at DESC);

-- 将来1: シャドーモード評価ログ（aix-shadow-eval cron が毎日記録）
-- 「もし自動送信だったら何を提案したか」vs「スタッフが実際に押したAIX」の一致率を計測する
-- usage_log_id: 評価対象の aix_usage_logs.id（UNIQUE部分インデックスで再実行時の重複評価を防止）
-- source: suggest-next-action がどのルートで予測したか（chain_rule / keyword_hardcode / trigger_rule / status_rule / followup_rule / ai_fallback）
CREATE TABLE IF NOT EXISTS aix_shadow_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usage_log_id UUID,
  conversation_id TEXT NOT NULL,
  predicted_aix_type TEXT,
  actual_aix_type TEXT NOT NULL,
  matched BOOLEAN NOT NULL DEFAULT FALSE,
  source TEXT,
  predicted_at TIMESTAMPTZ,
  evaluated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_aix_shadow_logs_usage_log
  ON aix_shadow_logs(usage_log_id) WHERE usage_log_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_aix_shadow_logs_evaluated_at ON aix_shadow_logs(evaluated_at DESC);

-- 将来3: 顧客反応評価（AIX送信後24時間以内に顧客返信があったか / eval-customer-reaction cron が毎日更新）
-- NULL=未評価 / TRUE=24h以内に顧客返信あり / FALSE=返信なし
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS customer_reacted BOOLEAN;

-- 中1: winning_pattern 成果検証ログ（customer-summary が予測を記録し、
-- eval-winning-pattern cron（毎週月曜 JST 9:00）が conversations.status と突合して答え合わせする）
CREATE TABLE IF NOT EXISTS winning_pattern_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id text NOT NULL,
  customer_id text,
  predicted_pattern text NOT NULL,
  actual_outcome text,
  was_correct boolean,
  created_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_winning_pattern_logs_pending
  ON winning_pattern_logs(created_at DESC) WHERE actual_outcome IS NULL;
CREATE INDEX IF NOT EXISTS idx_winning_pattern_logs_conversation
  ON winning_pattern_logs(conversation_id);

-- 中3: 負のフィードバック用RPC — AI文案に注入されたのにスタッフが消したフレーズ/パターンの importance を減衰
-- （ai_reply_knowledge に priority カラムは存在しないため importance を減衰対象とする。最小1で下げ止め）
CREATE OR REPLACE FUNCTION decay_knowledge_importance(p_ids UUID[])
RETURNS void LANGUAGE sql AS $$
  UPDATE ai_reply_knowledge
  SET importance = GREATEST(1, COALESCE(importance, 5) - 1)
  WHERE id = ANY(p_ids);
$$;

-- 高5: 成約パターン検索の人間性中心化
-- 成約事例の人間性プロファイルを保存（pgvectorの類似検索をproperty条件ではなく人間性で行うため）
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS personality_tags TEXT;

-- winning_pattern_logs: 予測時点の顧客の人間性プロファイルを保存
-- （customer-summary が INSERT 時に付与。was_correct=true になった行を「人間性が似た顧客で当たった一手」として検索する）
ALTER TABLE winning_pattern_logs ADD COLUMN IF NOT EXISTS personality_profile TEXT;

-- winning_patterns: 成約・失注会話から抽出した構造化パターンテーブル（RAG検索対応）
CREATE TABLE IF NOT EXISTS winning_patterns (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  situation             text,
  pattern               text NOT NULL,
  closing_action        text,
  human_type_label      text,
  checkpoint_stage      text,
  outcome_type          text NOT NULL DEFAULT 'closed_won',
  notes                 text,
  win_rate              numeric,
  source_conversation_id text,
  embedding             vector(1536),
  importance            integer DEFAULT 8,
  created_at            timestamptz DEFAULT now(),
  updated_at            timestamptz DEFAULT now()
);
-- 2026-11-18 作業員H: winning_patterns は数十行＝索引は要らない（ivfflat が更新の繰り返しで 68MB に膨らみ、probes=100 で毎回全部読んでいた）
DROP INDEX IF EXISTS winning_patterns_embedding_idx;

-- 成約分析（analyze-closed-conversation）: 申込/成約確定時に Opus 4.8 が
-- 会話全体から抽出した「確定人間性プロファイル」を顧客に保存する
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS personality_profile TEXT;

-- H4: シーン×テンプレの事前分布学習（calc-template-scene-stats cron が週1更新）
-- { "hearing": 12, "proposing": 5 } 形式で conversation_status 別の送信実績を保持し、
-- TemplateModal が現在のステータスに合わせて上位テンプレを昇格表示する
ALTER TABLE templates ADD COLUMN IF NOT EXISTS status_pick_stats JSONB DEFAULT '{}';

-- P4: AIX機能改善提案テーブル（corpus2skill 週次Opusが「新AIX/新ピッカー/新サブモード」提案を保存）
-- TemplateModal の「💡 AIX改善案」タブで採用/却下を管理する
CREATE TABLE IF NOT EXISTS aix_feature_suggestions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  suggestion_type TEXT NOT NULL, -- 'new_aix' | 'new_picker' | 'new_sub_mode'
  action_type TEXT,
  suggested_title TEXT NOT NULL,
  description TEXT,
  reason TEXT,
  evidence_count INTEGER DEFAULT 1,
  example_diffs JSONB,
  status TEXT DEFAULT 'pending', -- 'pending' | 'adopted' | 'dismissed'
  dismissed_reason TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_aix_feature_suggestions_pending
  ON aix_feature_suggestions(created_at DESC) WHERE status = 'pending';

-- AI盲点フィードバック（corpus2skill 週次Opusが「分からない部分・憶測・発見した抜け」を質問として生成 →
-- TemplateModal「❓ AI質問」タブで竹内さんが回答 → /api/ai-feedback がSonnetで知識化して
-- trigger_action_rules（trigger_keywords を通常n-gramルールとして高confidence保存）/
-- ai_prompts（feedback_rule_{id}）+ ai_prompt_rules（FEEDBACK-{id}-{n}）に保存する）
CREATE TABLE IF NOT EXISTS ai_feedback_items (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  question TEXT NOT NULL,
  speculation TEXT,
  category TEXT,  -- 'knowledge_gap'（corpus2skill盲点発見: AIが誤った事実を述べた） | 'prompt_ambiguity'（使用条件の誤解） | 'new_flow' | 'missing_keyword' | 'weak_scene' | 'new_aix_needed' | 'phrase_contamination'（analyze-diffs回帰センチネル起票） | 'general'
  evidence TEXT,
  confidence TEXT DEFAULT 'medium',  -- 'high' | 'medium' | 'low'
  user_answer TEXT,
  status TEXT DEFAULT 'pending',  -- 'pending' | 'answered' | 'applied' | 'dismissed'
  applied_rule TEXT,
  phase TEXT,
  importance INTEGER,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  answered_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_ai_feedback_items_pending
  ON ai_feedback_items(created_at DESC) WHERE status = 'pending';

-- trigger_action_rules.conversation_status（aix/suggest でステータス別フィルタに使用）
-- 本番には既に存在するが migrate-schema 未定義だったため追記
ALTER TABLE trigger_action_rules ADD COLUMN IF NOT EXISTS conversation_status TEXT DEFAULT NULL;

-- scheduled_messages: 予約送信テーブル（screening-admin から sync / send-scheduled-messages cron が送信）
-- 本番には既に存在するが migrate-schema 未定義だったため追記
CREATE TABLE IF NOT EXISTS scheduled_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id TEXT NOT NULL,
  line_user_id TEXT NOT NULL,
  account TEXT,
  text TEXT,
  image_urls JSONB DEFAULT '[]',
  scheduled_at TIMESTAMPTZ NOT NULL,
  status TEXT DEFAULT 'pending',
  error TEXT,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_scheduled_messages_scheduled_at ON scheduled_messages(scheduled_at, status);
ALTER TABLE scheduled_messages DISABLE ROW LEVEL SECURITY;
ALTER TABLE scheduled_messages ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE scheduled_messages ADD COLUMN IF NOT EXISTS is_aix BOOLEAN DEFAULT FALSE;
-- status CHECK制約の更新（2026-07-22）: 旧制約は 'sending'（アトミッククレーム）と 'failed_ack'（UI通知済み）を
-- 許可しておらず、send-scheduled-messages cron が毎分400エラーで全件スキップしていた（本番適用済み・冪等）
ALTER TABLE scheduled_messages DROP CONSTRAINT IF EXISTS scheduled_messages_status_check;
ALTER TABLE scheduled_messages ADD CONSTRAINT scheduled_messages_status_check
  CHECK (status = ANY (ARRAY['pending'::text, 'sending'::text, 'sent'::text, 'failed'::text, 'failed_ack'::text, 'cancelled'::text]));

-- calendar_events: 内覧カレンダー（screening-admin から sync → calendarSlots.ts が参照）
-- 本番には既に存在するが migrate-schema 未定義だったため追記
CREATE TABLE IF NOT EXISTS calendar_events (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  event_type TEXT NOT NULL DEFAULT 'other',
  customer_name TEXT,
  conversation_id TEXT,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ,
  all_day BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_calendar_events_start_at ON calendar_events(start_at);
ALTER TABLE calendar_events DISABLE ROW LEVEL SECURITY;
ALTER TABLE calendar_events ALTER COLUMN conversation_id TYPE TEXT USING conversation_id::TEXT;
ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS is_done BOOLEAN NOT NULL DEFAULT FALSE;
-- 2026-11-23 作業員L（#663）: 済みにした時刻（済み＝今・戻し＝null・app/lib/calendar-done-at.ts）。試験の組み直しがその番の時刻の済み／開いたを読む
ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS done_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_calendar_events_pending ON calendar_events(start_at) WHERE is_done = false;

-- calendar_event_deletions: 自動で消したカレンダーの予定の控え（2026-09-30 竹内: お客様が決まった内覧を取りやめた時に予定を自動で消す）
--   消す前の行の中身（event_row）を残してから消す＝戻す時は event_row を calendar_events に入れ直す。この表に残せない時は消さない
--   （app/lib/viewing-cancel-calendar-server.ts・止める時は VIEWING_CANCEL_AUTO=off）
CREATE TABLE IF NOT EXISTS calendar_event_deletions (
  id BIGSERIAL PRIMARY KEY,
  event_id TEXT NOT NULL,
  conversation_id TEXT,
  reason TEXT NOT NULL,
  trigger_text TEXT,
  trigger_at TIMESTAMPTZ,
  event_row JSONB NOT NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_calendar_event_deletions_conv ON calendar_event_deletions(conversation_id, deleted_at DESC);

-- ── 追加カラム（2026-07-12）──

-- aix_feature_suggestions: 実装メモ用カラム + 実装完了インデックス
ALTER TABLE aix_feature_suggestions ADD COLUMN IF NOT EXISTS implementation_notes TEXT;
ALTER TABLE aix_feature_suggestions ADD COLUMN IF NOT EXISTS proposal_category TEXT DEFAULT 'other';
CREATE INDEX IF NOT EXISTS idx_aix_feature_suggestions_implemented
  ON aix_feature_suggestions(created_at DESC) WHERE status = 'implemented';

-- ai_feedback_items: 却下理由（AI質問の却下パターンを corpus2skill の学習材料に）
ALTER TABLE ai_feedback_items ADD COLUMN IF NOT EXISTS dismissed_reason TEXT;

-- ai_feedback_items: phase / importance（既存テーブル向けの追加。CREATE TABLE 定義にも同カラムあり）
ALTER TABLE ai_feedback_items ADD COLUMN IF NOT EXISTS phase TEXT;
ALTER TABLE ai_feedback_items ADD COLUMN IF NOT EXISTS importance INTEGER;
CREATE INDEX IF NOT EXISTS idx_ai_feedback_items_phase ON ai_feedback_items(phase);

-- ai_reply_knowledge: 出所管理（corpus2skill起票・手動・FEEDBACK回答などを区別）
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'manual';

-- ── RLHF精密化 + aix_generate_log（2026-07-12）──

-- update_knowledge_feedback_by_ids: ナレッジ単位のRLHF精密フィードバック
-- phrase/pattern がsentReplyに残っているか個別判定して呼ぶ。confirm_knowledge_feedback の精密版
CREATE OR REPLACE FUNCTION update_knowledge_feedback_by_ids(
  p_correct_ids UUID[],
  p_wrong_ids UUID[]
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_correct_ids IS NOT NULL AND ARRAY_LENGTH(p_correct_ids, 1) > 0 THEN
    UPDATE knowledge_apply_log SET result = 'correct'
    WHERE knowledge_id = ANY(p_correct_ids) AND result = 'pending';
    UPDATE ai_reply_knowledge
    SET apply_count   = COALESCE(apply_count, 0) + 1,
        correct_count = COALESCE(correct_count, 0) + 1,
        last_applied_at = NOW()
    WHERE id = ANY(p_correct_ids);
  END IF;
  IF p_wrong_ids IS NOT NULL AND ARRAY_LENGTH(p_wrong_ids, 1) > 0 THEN
    UPDATE knowledge_apply_log SET result = 'wrong'
    WHERE knowledge_id = ANY(p_wrong_ids) AND result = 'pending';
    UPDATE ai_reply_knowledge
    SET apply_count = COALESCE(apply_count, 0) + 1,
        wrong_count = COALESCE(wrong_count, 0) + 1,
        last_applied_at = NOW()
    WHERE id = ANY(p_wrong_ids);
  END IF;
  UPDATE ai_reply_knowledge
  SET hypothesis_status = CASE
    WHEN apply_count >= 5 AND correct_count::float / NULLIF(apply_count::float, 0) >= 0.7 THEN 'confirmed'
    WHEN apply_count >= 5 AND wrong_count::float   / NULLIF(apply_count::float, 0) >= 0.7 THEN 'rejected'
    ELSE hypothesis_status
  END
  WHERE id = ANY(ARRAY_CAT(COALESCE(p_correct_ids, ARRAY[]::UUID[]), COALESCE(p_wrong_ids, ARRAY[]::UUID[])))
    AND apply_count >= 5
    -- 2026-11-20 作業員H: 値が変わる行だけ書く（同じ値の書き直しも行を丸ごと新しく書き、索引9本に足していた・WAL）
    AND hypothesis_status IS DISTINCT FROM (CASE
    WHEN apply_count >= 5 AND correct_count::float / NULLIF(apply_count::float, 0) >= 0.7 THEN 'confirmed'
    WHEN apply_count >= 5 AND wrong_count::float   / NULLIF(apply_count::float, 0) >= 0.7 THEN 'rejected'
    ELSE hypothesis_status
  END);
END;
$$;

-- aix_generate_log: AIXアクションが文案を生成したイベントを記録する
-- status: generated（生成済み・送信確認待ち）/ used（送信確認済み）/ discarded（24h経過で破棄）
CREATE TABLE IF NOT EXISTS aix_generate_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action_type TEXT NOT NULL,
  conversation_id TEXT,
  status TEXT NOT NULL DEFAULT 'generated',
  generated_at TIMESTAMPTZ DEFAULT now(),
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_aix_generate_log_conversation ON aix_generate_log(conversation_id, status, generated_at DESC);
CREATE INDEX IF NOT EXISTS idx_aix_generate_log_status ON aix_generate_log(status, generated_at DESC);
-- property_recommendation の物件画像から GPT-5.4-nano で抽出した構造データ
ALTER TABLE aix_generate_log ADD COLUMN IF NOT EXISTS property_details JSONB;

-- ── isFullRewrite tracking + confirmed 再検証 + decay統合（2026-07-12追加）──

-- ai_reply_examples: 完全手書き（AI文案ほぼ不使用）フラグ
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS is_full_rewrite BOOLEAN DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_ai_reply_examples_full_rewrite ON ai_reply_examples(created_at DESC) WHERE is_full_rewrite = true;

-- decay_knowledge_importance: importance が 3以下まで落ちて confirmed の場合は hypothesis に差し戻す
CREATE OR REPLACE FUNCTION decay_knowledge_importance(p_ids UUID[])
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  UPDATE ai_reply_knowledge
  SET
    importance = GREATEST(1, COALESCE(importance, 5) - 1),
    hypothesis_status = CASE
      WHEN GREATEST(1, COALESCE(importance, 5) - 1) <= 3 AND hypothesis_status = 'confirmed' THEN 'hypothesis'
      ELSE hypothesis_status
    END
  WHERE id = ANY(p_ids);
END;
$$;

-- ── ギャップ修正（2026-07-12）──

-- aix_feature_suggestions: updated_at（corpus2skill の dismissedSuggestions/approvedSuggestions クエリが参照）
ALTER TABLE aix_feature_suggestions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

-- aix_generate_log: generated_text（analyzeAixMismatch の mismatch 分析と aix/action finalizeResponse で保存）
ALTER TABLE aix_generate_log ADD COLUMN IF NOT EXISTS generated_text TEXT;

-- aix_generate_log: check_pattern（property_check_result のサブパターン。aix-weekly-learning の
-- 線引き質問を check_pattern 粒度で起票し、BOUNDARY-*-aix を condition_key='check_pattern' で保存するための集計元）
ALTER TABLE aix_generate_log ADD COLUMN IF NOT EXISTS check_pattern TEXT DEFAULT NULL;

-- aix_generate_log: conditions_snapshot（2026-08-29）
-- 生成時に使った顧客条件（customer_conditions先頭1000字）+ PSP（brainMeta.property_search_params）の
-- スナップショット。条件違反の事後検証用（aix/action の全insertパスで保存）
ALTER TABLE aix_generate_log ADD COLUMN IF NOT EXISTS conditions_snapshot JSONB;

-- update_knowledge_feedback_by_ids: apply_count double-counting 修正
-- 同一 knowledge_id が p_correct_ids と p_wrong_ids 両方に含まれる場合、apply_count が +2 になるバグを修正
-- apply_count はユニーク ID の union に対して +1 のみ。correct/wrong_count は独立して加算
CREATE OR REPLACE FUNCTION update_knowledge_feedback_by_ids(
  p_correct_ids UUID[],
  p_wrong_ids UUID[]
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  -- apply_count: 両リストの union（重複排除）に対して +1
  UPDATE ai_reply_knowledge
  SET apply_count = COALESCE(apply_count, 0) + 1,
      last_applied_at = NOW()
  WHERE id = ANY(ARRAY(
    SELECT DISTINCT unnest(
      ARRAY_CAT(
        COALESCE(p_correct_ids, ARRAY[]::UUID[]),
        COALESCE(p_wrong_ids, ARRAY[]::UUID[])
      )
    )
  ));

  IF p_correct_ids IS NOT NULL AND ARRAY_LENGTH(p_correct_ids, 1) > 0 THEN
    UPDATE knowledge_apply_log SET result = 'correct'
    WHERE knowledge_id = ANY(p_correct_ids) AND result = 'pending';
    UPDATE ai_reply_knowledge
    SET correct_count = COALESCE(correct_count, 0) + 1
    WHERE id = ANY(p_correct_ids);
  END IF;

  IF p_wrong_ids IS NOT NULL AND ARRAY_LENGTH(p_wrong_ids, 1) > 0 THEN
    UPDATE knowledge_apply_log SET result = 'wrong'
    WHERE knowledge_id = ANY(p_wrong_ids) AND result = 'pending';
    UPDATE ai_reply_knowledge
    SET wrong_count = COALESCE(wrong_count, 0) + 1
    WHERE id = ANY(p_wrong_ids);
  END IF;

  UPDATE ai_reply_knowledge
  SET hypothesis_status = CASE
    WHEN apply_count >= 5 AND correct_count::float / NULLIF(apply_count::float, 0) >= 0.7 THEN 'confirmed'
    WHEN apply_count >= 5 AND wrong_count::float   / NULLIF(apply_count::float, 0) >= 0.7 THEN 'rejected'
    ELSE hypothesis_status
  END
  WHERE id = ANY(ARRAY_CAT(COALESCE(p_correct_ids, ARRAY[]::UUID[]), COALESCE(p_wrong_ids, ARRAY[]::UUID[])))
    AND apply_count >= 5
    -- 2026-11-20 作業員H: 値が変わる行だけ書く（同じ値の書き直しも行を丸ごと新しく書き、索引9本に足していた・WAL）
    AND hypothesis_status IS DISTINCT FROM (CASE
    WHEN apply_count >= 5 AND correct_count::float / NULLIF(apply_count::float, 0) >= 0.7 THEN 'confirmed'
    WHEN apply_count >= 5 AND wrong_count::float   / NULLIF(apply_count::float, 0) >= 0.7 THEN 'rejected'
    ELSE hypothesis_status
  END);
END;
$$;

-- ── ナレッジ品質改善①〜⑤（2026-07-13）──

-- ③ knowledge_apply_log: result に 'expired' を追加（14日超pendingのTTL用・update-knowledge cronが更新）
ALTER TABLE knowledge_apply_log DROP CONSTRAINT IF EXISTS knowledge_apply_log_result_check;
ALTER TABLE knowledge_apply_log ADD CONSTRAINT knowledge_apply_log_result_check
  CHECK (result IN ('pending', 'correct', 'wrong', 'expired'));

-- ④ knowledge_apply_log: フィードバック経路の分離記録
-- 値: 'text_retention'（送信文への残存判定 = save-reply-example）
--     | 'reaction_72h'（72h顧客反応 = eval-customer-reaction）
--     | 'deal_outcome'（成約/失注 = eval-winning-pattern）| null
ALTER TABLE knowledge_apply_log ADD COLUMN IF NOT EXISTS feedback_source TEXT;

-- ⑤ ai_reply_knowledge: 昇格経路・昇格時刻の記録（promoteToConfirmed が書き込む）
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS promoted_by TEXT;
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS promoted_at TIMESTAMPTZ;

-- ⑥ ai_reply_knowledge: 最終apply時刻（stale decay の基準を created_at → last_applied_at に切替）
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS last_applied_at TIMESTAMPTZ;

-- ① update_knowledge_feedback_by_pairs: (knowledge_id × conversation_id) ペア単位のRLHFフィードバック
-- 旧 update_knowledge_feedback_by_ids は WHERE knowledge_id = ANY(...) AND result='pending' のみで
-- 更新するため、あるナレッジを1会話で correct 判定すると別会話の pending ログまで塗り替える混線バグがあった。
-- 互換性のため旧RPCは残し、呼び出し元は本RPCへ移行済み。
-- p_correct_pairs / p_wrong_pairs: [{"knowledge_id":"...","conversation_id":"..."}] 形式のJSONB配列
-- p_feedback_source: 'text_retention' | 'reaction_72h' | 'deal_outcome'（渡されれば knowledge_apply_log に記録）
CREATE OR REPLACE FUNCTION update_knowledge_feedback_by_pairs(
  p_correct_pairs JSONB DEFAULT NULL,
  p_wrong_pairs JSONB DEFAULT NULL,
  p_feedback_source TEXT DEFAULT NULL
)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_correct_pairs IS NOT NULL AND jsonb_array_length(p_correct_pairs) > 0 THEN
    UPDATE knowledge_apply_log
    SET result = 'correct',
        feedback_source = COALESCE(p_feedback_source, feedback_source)
    WHERE result = 'pending'
      AND (knowledge_id::text, conversation_id) IN (
        SELECT elem->>'knowledge_id', elem->>'conversation_id'
        FROM jsonb_array_elements(p_correct_pairs) AS elem
      );
    -- apply_count / correct_count: そのナレッジが含まれるペア数（=適用会話数）だけ加算
    UPDATE ai_reply_knowledge k
    SET correct_count = COALESCE(k.correct_count, 0) + sub.cnt,
        apply_count   = COALESCE(k.apply_count, 0) + sub.cnt,
        last_applied_at = NOW()
    FROM (
      SELECT (elem->>'knowledge_id')::uuid AS kid, count(*) AS cnt
      FROM jsonb_array_elements(p_correct_pairs) AS elem
      GROUP BY 1
    ) sub
    WHERE k.id = sub.kid;
  END IF;
  IF p_wrong_pairs IS NOT NULL AND jsonb_array_length(p_wrong_pairs) > 0 THEN
    UPDATE knowledge_apply_log
    SET result = 'wrong',
        feedback_source = COALESCE(p_feedback_source, feedback_source)
    WHERE result = 'pending'
      AND (knowledge_id::text, conversation_id) IN (
        SELECT elem->>'knowledge_id', elem->>'conversation_id'
        FROM jsonb_array_elements(p_wrong_pairs) AS elem
      );
    UPDATE ai_reply_knowledge k
    SET wrong_count = COALESCE(k.wrong_count, 0) + sub.cnt,
        apply_count = COALESCE(k.apply_count, 0) + sub.cnt,
        last_applied_at = NOW()
    FROM (
      SELECT (elem->>'knowledge_id')::uuid AS kid, count(*) AS cnt
      FROM jsonb_array_elements(p_wrong_pairs) AS elem
      GROUP BY 1
    ) sub
    WHERE k.id = sub.kid;
  END IF;
  -- 5回以上適用で自動昇格/降格（update_knowledge_feedback_by_ids と同一基準）
  UPDATE ai_reply_knowledge
  SET hypothesis_status = CASE
    WHEN apply_count >= 5 AND correct_count::float / NULLIF(apply_count::float, 0) >= 0.7 THEN 'confirmed'
    WHEN apply_count >= 5 AND wrong_count::float   / NULLIF(apply_count::float, 0) >= 0.7 THEN 'rejected'
    ELSE hypothesis_status
  END
  WHERE id IN (
    SELECT DISTINCT (elem->>'knowledge_id')::uuid
    FROM jsonb_array_elements(
      COALESCE(p_correct_pairs, '[]'::jsonb) || COALESCE(p_wrong_pairs, '[]'::jsonb)
    ) AS elem
  )
    AND apply_count >= 5
    -- 2026-11-20 作業員H: 値が変わる行だけ書く（同じ値の書き直しも行を丸ごと新しく書き、索引9本に足していた・WAL）
    AND hypothesis_status IS DISTINCT FROM (CASE
    WHEN apply_count >= 5 AND correct_count::float / NULLIF(apply_count::float, 0) >= 0.7 THEN 'confirmed'
    WHEN apply_count >= 5 AND wrong_count::float   / NULLIF(apply_count::float, 0) >= 0.7 THEN 'rejected'
    ELSE hypothesis_status
  END);
END;
$$;

-- 誤学習ブロックテーブル（「✗ 間違い」で削除したトークンの再学習を永久に防止）
CREATE TABLE IF NOT EXISTS token_block (
  token TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('station', 'region')),
  blocked_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_token_block_token ON token_block(token);

-- ── Fix-1c: AIX提案キャッシュ（2026-07-13）──
-- webhook受信時にバックグラウンドで先行計算したAIX提案を保持する。
-- deriveSuggestedAix() がこのキャッシュを最初に参照することでネットワーク呼び出しを省略できる。
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS suggested_next_aix TEXT;

-- ── スマートナレッジフロー（2026-07-13）──

-- ai_reply_knowledge: 曖昧フラグ（タイトルが短い・条件記述がない hypothesis を UI でフィルタ表示する）
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS needs_clarification BOOLEAN DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_ai_reply_knowledge_needs_clarification
  ON ai_reply_knowledge(needs_clarification) WHERE needs_clarification = true;

-- ai_reply_knowledge: 矛盾リンク（このナレッジと矛盾する既存ナレッジの id を記録）
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS contradicts_id UUID REFERENCES ai_reply_knowledge(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_ai_reply_knowledge_contradicts ON ai_reply_knowledge(contradicts_id) WHERE contradicts_id IS NOT NULL;

-- aix_feature_suggestions: knowledge_contradiction / knowledge_brushup 型を追加
-- （suggestion_type は TEXT のため ALTER CHECK 不要。既存のインデックスとスキーマはそのまま使用）
-- note: suggestion_type の新しい値は 'knowledge_contradiction' | 'knowledge_brushup'

-- aix_feature_suggestions: alignment_fix 型を追加（2026-07-14）
-- save-reply-example が was_ai_modified=true の送信からズレ（date_mismatch / time_mismatch /
-- number_mismatch / large_rewrite）を自動検出して起票する。新カラムなし（TEXT のため DDL 不要）

-- ── ai_prompt_rules rule_key プレフィックス規約 ──
-- HUMAN-{knowledge_id}  : 竹内さんが直接確認・修正した知識。priority=10（最高優先）・グローバル(action_type=null)・永続。
--                         knowledge-review clarify アクション経由で書き込まれる。削除しない限り常に最上位で注入される。
-- LEARN-{knowledge_id}  : ai_reply_knowledge confirmed昇格時に自動同期。priority=8。conversation_stateに応じてスコープ付き。
-- FEEDBACK-{id}-{n}     : AI盲点フィードバック（ai-feedback POST）で書き込まれる。priority=8。MAX_FEEDBACK_RULES=60件上限。
-- FEEDBACK-{id}-{n}-gr  : 同上のgenerate-replyコピー。priority=7。
-- 優先順位: HUMAN(10) > LEARN(8) = FEEDBACK(8) > FEEDBACK-gr(7)

-- ── importance ブースト冷却（2026-07-14）──
-- ai_reply_knowledge: 最終ブースト時刻（analyze-diffs ポジティブ強化Bの7日クールダウン用）
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS last_boosted_at TIMESTAMPTZ;

-- ── Chrome拡張フィードバックテーブル（2026-07-15）──
-- popup.js から駅エリア不一致・バグ報告などを受け取り蓄積する。
-- category: station_area_mismatch | station_map_request | bug_report | other
-- site: realpro | itandi | reins（フィードバック発生元サイト）
-- resolved: 管理者が対応済みにした場合 true
CREATE TABLE IF NOT EXISTS public.chrome_extension_feedback (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ DEFAULT now(),
  category   TEXT NOT NULL,
  content    TEXT NOT NULL,
  area_raw   TEXT,
  token      TEXT,
  site       TEXT,
  resolved   BOOLEAN DEFAULT false
);
CREATE INDEX IF NOT EXISTS idx_chrome_extension_feedback_category
  ON chrome_extension_feedback(category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chrome_extension_feedback_resolved
  ON chrome_extension_feedback(resolved, created_at DESC);

-- ── find_similar_hypothesis_pairs RPC（2026-07-16）──
-- weekly-learning chunk=4 の重複排除でpg_trgm類似タイトルペアを検出するために使用
CREATE OR REPLACE FUNCTION find_similar_hypothesis_pairs(p_limit INT DEFAULT 200, p_threshold FLOAT DEFAULT 0.6)
RETURNS TABLE(
  id_a UUID,
  id_b UUID,
  title_a TEXT,
  title_b TEXT,
  imp_a INT,
  imp_b INT,
  sim_score FLOAT
) LANGUAGE sql STABLE AS $$
  WITH hypothesis_sample AS (
    SELECT id, title, importance
    FROM ai_reply_knowledge
    WHERE hypothesis_status = 'hypothesis'
      AND dedup_checked_at IS NULL
    ORDER BY importance DESC
    LIMIT p_limit
  )
  SELECT
    a.id    AS id_a,
    b.id    AS id_b,
    a.title AS title_a,
    b.title AS title_b,
    a.importance AS imp_a,
    b.importance AS imp_b,
    similarity(a.title, b.title)::FLOAT AS sim_score
  FROM hypothesis_sample a
  JOIN hypothesis_sample b ON a.id < b.id
  WHERE similarity(a.title, b.title) >= p_threshold
  ORDER BY sim_score DESC
  LIMIT 30;
$$;

-- ── hypothesis 週次レビュー管理カラム（2026-07-16）──
-- contradiction_checked_at: hypothesis × confirmed 矛盾チェック済み時刻（weekly-learning chunk=2 が打つ）
-- dedup_checked_at: hypothesis 重複排除済み時刻（weekly-learning chunk=4 が打つ）
-- rejection_reason: 自動却下・AI却下の理由コード（auto_low_quality_30d / auto_too_short / ai_contradiction / ai_redundant 等）
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS contradiction_checked_at TIMESTAMPTZ;
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS dedup_checked_at TIMESTAMPTZ;
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

-- ── ai_reply_examples: entry_source（AIX生成文とLINE返信案の分離）（2026-07-19）──
-- 'line_reply': page.tsx/generate-reply からの LINE返信保存（差分学習・週次学習の対象）
-- 'aix_action': AixModal からの AIX生成文保存（LINE返信学習から除外・AIXズレ分析のみ対象）
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS entry_source TEXT DEFAULT 'line_reply';
-- 既存AIX由来レコードをバックフィル（conversation_state が LINE返信ステートでないものはAIX由来）
UPDATE ai_reply_examples
SET entry_source = 'aix_action'
WHERE conversation_state NOT IN ('first_reply', 'hearing', 'proposing', 'greeting_viewing')
  AND entry_source = 'line_reply';
-- log-aix-usage が誤って 'aix' を書いていた期間のレコードを正規値に修復（2026-08-14）
UPDATE ai_reply_examples SET entry_source = 'aix_action' WHERE entry_source = 'aix';

-- ── ai_reply_examples: aix_action（AIXアクション種別の記録）（2026-07-31）──
-- AIX由来レコード（entry_source='aix_action'）がどのAIXボタン（property_recommendation /
-- viewing_invite / application_push 等・サブキー付き含む）から生成されたかを保持する。
-- analyze-diffs の反復削除検知が AI質問タイトルに「【AIX: 物件オススメ】」等のラベルを
-- 付けるために使う（質問と文脈の取り違え防止）。AixModal → save-reply-example 経由で保存。
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS aix_action TEXT;
-- バックフィル: AIX由来レコードは conversation_state にアクション名（サブキー含む）が入っている
UPDATE ai_reply_examples SET aix_action = conversation_state
WHERE entry_source = 'aix_action' AND aix_action IS NULL;

-- ── ai_feedback_items: entry_source / aix_action（AI質問の由来の構造化記録）（2026-08-02）──
-- AIX/返信の判定を【AIX: xxx】テキストタグの正規表現マッチから構造化カラムに一元化する。
-- 'line_reply': LINE返信AI由来の質問 / 'aix_action': AIXボタン生成文由来の質問 / NULL: 旧レコード（由来不明・UIで「推定」表示）
-- analyze-diffs の insertAiQuestion が起票時に必ず記録し、TemplateModal のバッジ表示と
-- ai-feedback の回答反映先分類（action_type スコープ）が同じカラムを参照する（単一真実源）。
ALTER TABLE ai_feedback_items ADD COLUMN IF NOT EXISTS entry_source TEXT;
ALTER TABLE ai_feedback_items ADD COLUMN IF NOT EXISTS aix_action TEXT;
-- バックフィル: 【AIX: xxx】タグ付きの旧起票は AIX由来として記録（タグなし旧レコードは NULL のまま）
UPDATE ai_feedback_items SET entry_source = 'aix_action'
WHERE entry_source IS NULL AND question LIKE '%【AIX%';

-- ── HUMAN-*ルール永続化（卒業メカニズム）（2026-07-20）──
-- is_permanent=true のルールはLIMITなしで最優先注入される「永久ルール」。
-- 通常の HUMAN-*(50件上限)とは別枠で常に全件注入されるため、どれほどルールが増えても
-- 永久ルールは絶対に抜け落ちない。fetchPromptRules() が別クエリで先行取得する。
ALTER TABLE ai_prompt_rules ADD COLUMN IF NOT EXISTS is_permanent BOOLEAN DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_ai_prompt_rules_permanent ON ai_prompt_rules(is_permanent) WHERE is_permanent = TRUE;

-- FEEDBACK-* ルールの生成元 ai_feedback_items.id を追跡するカラム（2026-07-20）
-- choice='new' で旧ナレッジに紐づく FEEDBACK-* を無効化する際に、
-- rule_key の UUID 部分（feedback item id）と ai_reply_knowledge.id を誤照合するバグを修正するために追加。
ALTER TABLE ai_prompt_rules ADD COLUMN IF NOT EXISTS source_feedback_item_id UUID;

-- ── draft失敗カウント・エラー記録（2026-07-20）──
-- generate-pending-drafts が下書き生成に失敗した回数とエラー内容を記録する。
-- draft_fail_count: 連続失敗回数（3回超えたらスキップ対象にする等の制御に使う）
-- draft_last_error: 直近失敗時のエラーメッセージ（デバッグ用）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS draft_fail_count INTEGER DEFAULT 0;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS draft_last_error TEXT;

-- ── reply_mode_decision: シャドーモード分類器の判定結果（2026-07-24）──
-- {mode, suggestedAction, matchedRule, confidence, shortDraft?, for_message_id, decided_at} を保持する
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS reply_mode_decision JSONB;
COMMENT ON COLUMN conversations.reply_mode_decision IS 'シャドーモード分類器の判定結果 {mode, suggestedAction, matchedRule, confidence, shortDraft?, for_message_id, decided_at}';

-- ── reply_mode_shadow_logs: 分類器判定の追記ログ（2026-07-24）──
-- 1メッセージ1行・上書きなし。eval cronが actual_mode/matched を後から埋める
CREATE TABLE IF NOT EXISTS reply_mode_shadow_logs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  customer_message_preview TEXT,
  predicted_mode TEXT NOT NULL,
  suggested_action TEXT,
  matched_rule TEXT NOT NULL,
  confidence TEXT NOT NULL,
  short_draft TEXT,
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actual_mode TEXT,
  actual_aix_type TEXT,
  matched BOOLEAN,
  evaluated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_reply_mode_shadow_logs_conversation_id ON reply_mode_shadow_logs(conversation_id);
CREATE INDEX IF NOT EXISTS idx_reply_mode_shadow_logs_decided_at ON reply_mode_shadow_logs(decided_at);
CREATE INDEX IF NOT EXISTS idx_reply_mode_shadow_logs_evaluated_at ON reply_mode_shadow_logs(evaluated_at) WHERE evaluated_at IS NULL;

-- ── ai_similarity + isFullRewrite閾値修正（2026-07-29追加）──

-- ai_reply_examples: AI文案と送信文の類似度生値（方向性OK率を任意閾値で計算するため）
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS ai_similarity float;

-- ── prompt_candidates: プロンプト候補ピッカー（2026-07-30追加）──
-- 週次cron（prompt-candidate-gen）が回答済みAI質問を横断分析して
-- 「固定プロンプトにもルールにも無い欠落」の候補を生成 → 承認待ちキューに投入する
CREATE TABLE IF NOT EXISTS prompt_candidates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  content TEXT NOT NULL,        -- ルール候補文（承認時に ai_prompt_rules.rule_text になる文）
  reason TEXT,                  -- なぜ固定プロンプトで補えていないかの説明
  category TEXT,                -- 'gap' | 'clarification' | 'new_scene' | 'contradiction_fix'
  action_type TEXT,             -- 対象AIXアクション（ai_prompt_rules.action_type に引き継ぐ）
  status TEXT NOT NULL DEFAULT 'pending',  -- 'pending' | 'approved' | 'rejected'
  week_label TEXT,              -- '2026-W31' 形式
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE prompt_candidates ADD COLUMN IF NOT EXISTS action_type TEXT;
CREATE INDEX IF NOT EXISTS idx_prompt_candidates_pending
  ON prompt_candidates(created_at DESC) WHERE status = 'pending';

-- ── suggested_aix_meta: AIX提案の付随メタデータ（2026-08-03追加）──
-- suggested_next_aix（TEXT）に対する構造化メタ情報を保持するJSONBカラム。
-- 提案の根拠・サブモード・信頼度などを格納し、提案バナー表示や学習ループが参照する。
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS suggested_aix_meta JSONB DEFAULT NULL;

-- ── PostgREST スキーマキャッシュ再読込（必ず最後に実行する）──
-- 新カラム追加後に PostgREST のスキーマキャッシュが古いままだと、
-- 以降の INSERT/SELECT が「column does not exist」で全滅する
-- （2026-07: is_full_rewrite カラムで save-reply-example が207回連続失敗した事故の恒久対策）。

-- automation_commands テーブル（物件検索一括自動化コマンドキュー）（2026-08-05）
-- Chrome拡張 / PC自動起動フローが「全顧客分まとめて物件検索してLINEグループ送信」を
-- 非同期で実行するためのコマンドキュー。status: pending→running→done/error の3ステップ遷移。
CREATE TABLE IF NOT EXISTS automation_commands (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at timestamptz DEFAULT now(),
  command_type text NOT NULL DEFAULT 'batch_property_search',
  customer_ids text[],
  sites text[] NOT NULL DEFAULT ARRAY['reins'],
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'error')),
  total_customers int DEFAULT 0,
  processed_customers int DEFAULT 0,
  results jsonb DEFAULT '{}',
  error_message text,
  picked_up_at timestamptz,
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS automation_commands_status_idx ON automation_commands (status, created_at);

-- scrape_and_compare コマンドの顧客情報・条件を格納するペイロードカラム（2026-08-06）
-- customers/page.tsx の handleScrapeCompare が INSERT 時に使用
ALTER TABLE automation_commands ADD COLUMN IF NOT EXISTS payload jsonb;
-- 2026-09-25 既存の不具合: status の CHECK に 'cancelled' が無く、/api/automation/stop（全部止める）と拡張の見送り・ストップ
--   （_updateBatchCommand status:'cancelled'）が本番で1件も書けていなかった（cancelled 0件）→ 足す（/api/automation/update の ALLOWED_STATUS も）
ALTER TABLE automation_commands DROP CONSTRAINT IF EXISTS automation_commands_status_check;
ALTER TABLE automation_commands ADD CONSTRAINT automation_commands_status_check CHECK (status IN ('pending', 'running', 'done', 'error', 'cancelled'));

-- ── 物件検索条件 自動読み取り・インテント分類対応（2026-08-06）──

-- 除外エリア専用カラム（ng_points は汎用NG条件、exclusion_areas はエリア除外専用として分離）
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS exclusion_areas TEXT;

-- unknown_tokens テーブル（未解決地名トークンの学習・DeepSeek解決キャッシュ）（2026-08-06）
-- resolve-search-conditions の3段フォールバック（CONCEPT_AREA_MAP → 本テーブル → DeepSeek）の学習正本。
-- resolved_as: {"type":"station","names":[...]} | {"type":"ward","names":[...]} | NULL（未解決）
-- resolution_type: 'deepseek' | 'manual'（手動登録で次回から自動解決） | 'unresolved' | NULL
-- to_review=TRUE の行は将来AI提案タブ等で人間レビュー対象
CREATE TABLE IF NOT EXISTS unknown_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token TEXT NOT NULL UNIQUE,
  resolution_type TEXT,
  resolved_as JSONB,
  to_review BOOLEAN NOT NULL DEFAULT FALSE,
  attempt_count INT NOT NULL DEFAULT 1,
  last_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_unknown_tokens_token ON unknown_tokens (token);

-- ── 町字絞り込み（リアプロ town_code[] 対応）（2026-08-06）──
-- Chrome拡張の popup-maps.js TOWN_CODE_MAP と連携して顧客の希望町字を保存する。
-- 値: ['安立', '北加賀屋'] 等の町字名配列（TOWN_CODE_MAP でtown_code[]値に変換してリアプロに設定）
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS town_names text[];

-- 隣接駅OK（条件緩和フラグ）（2026-08-06追加）
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS adjacent_ok BOOLEAN DEFAULT FALSE;

-- rp_update_days: アプリから設定する更新日フィルター上書き（1/3/7/14日・NULLは自動計算）（2026-08-08）
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS rp_update_days INTEGER;
-- itandi_update_days: ITANDI の「募集条件更新 N日以内」の手の指定（2026-10-06 v2.5.76 竹内「itandi・リアプロそれぞれの更新日にする」）。
--   NULL は自動（前回物件を出した日から計算）。リアプロの rp_update_days とは別（旧は1つの欄を両方で使い、ITANDI で選んだ値がリアプロにも入った）
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS itandi_update_days INTEGER;
COMMENT ON COLUMN property_customers.itandi_update_days IS 'ITANDI の募集条件更新 N日以内の手の指定（NULL＝自動）。リアプロは rp_update_days';

-- area_mode: 物件検索モード（auto/ward/station/both）をDBに永続化（2026-08-08追加）
-- 'auto'=自動判定 / 'ward'=地域のみ / 'station'=駅のみ / 'both'=両方同時検索。DEFAULT 'auto'
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS area_mode TEXT DEFAULT 'auto';

-- last_judged_at: bulk-judge-knowledge が審査した時刻（重複審査防止・14日フィルター用）（2026-08-11）
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS last_judged_at TIMESTAMPTZ;

-- 通勤先駅・通勤時間（指定ある顧客用。徒歩分とは別バッジで表示）（2026-08-12）
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS commute_station TEXT;
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS commute_minutes INTEGER;
-- 通勤の手段（train/bike/walk/car/motorbike/bus・null＝書いていない）。手段の無い「まで／から N分」は train・同じ文の手段の語で決める（2026-12-11 竹内さん承認・commute-mode-brain.ts・AREA_MODE_DIST）
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS commute_mode TEXT;
-- 家賃の上限が管理費込みか（null＝言い方が無い・今まで通り／true＝管理費込み／false＝家賃だけ）（2026-12-11 竹内さん承認 Q5・KB 8f6b32df・rent-mgmt-flag.ts）
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS rent_max_includes_mgmt BOOLEAN;

-- ── conversation_checkpoints: 会話チェックポイント（15件ごとのAI要約）（2026-08-13）──
-- 15件ごとのメッセージブロックをHaikuが要約・重要事実を抽出して保存する。
-- generate-reply が長期会話でも全履歴を読まずに文脈を把握するための圧縮メモリ。
-- 2026-08-14〜 ローリング累積方式に変更: brain-core.ts maybeCreateCheckpoint が単一writer。
--   checkpoint_index は単純連番・最新indexの summary が現在の確認済み事実の全量（ground truth）。
--   final-check anomaly_scan の正解データとしても使用。旧ブロック方式writer
--   （create-checkpoint / cron/create-checkpoints）は停止済み・併用禁止。
-- key_facts: [{"type":"confirmed_fact"|"aix_sent"|"unresolved","value":"..."}, ...]
-- conversation_stage: hearing/proposing/applying/contract（チェックポイント生成時点のステージ）
CREATE TABLE IF NOT EXISTS conversation_checkpoints (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  checkpoint_index INTEGER NOT NULL,
  message_count_at_creation INTEGER NOT NULL,
  summary TEXT NOT NULL,
  key_facts JSONB DEFAULT '[]',
  conversation_stage TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(conversation_id, checkpoint_index)
);
CREATE INDEX IF NOT EXISTS idx_checkpoints_conversation ON conversation_checkpoints(conversation_id, checkpoint_index DESC);

-- ── closing_strategy_logs: クロージング戦略ログ（2026-08-13）──
-- deriveSuggestedAix が closing_strategy を生成するたびに記録する。
-- outcome: 'contract'（成約）/ 'lost'（失注）/ NULL（未確定）
-- source: 'derive'（generate-reply経由）/ 'brain'（brain/list経由）
CREATE TABLE IF NOT EXISTS closing_strategy_logs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  closing_strategy TEXT NOT NULL,
  conversation_status TEXT,
  proposed_at TIMESTAMPTZ DEFAULT NOW(),
  outcome TEXT,
  outcome_recorded_at TIMESTAMPTZ,
  source TEXT DEFAULT 'derive'
);
CREATE INDEX IF NOT EXISTS idx_closing_logs_conversation
  ON closing_strategy_logs(conversation_id, proposed_at DESC);
CREATE INDEX IF NOT EXISTS idx_closing_logs_outcome
  ON closing_strategy_logs(outcome, proposed_at DESC);

-- 送付物件履歴（2026-08-13追加）
-- AIX物件オススメ送信時に物件名・号室をVision OCRで記録。重複送付防止・送付履歴追跡に使用
CREATE TABLE IF NOT EXISTS sent_properties (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  property_customer_id UUID REFERENCES property_customers(id) ON DELETE CASCADE,
  conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
  property_name TEXT NOT NULL,
  room_no TEXT NOT NULL,
  image_url TEXT,
  source TEXT DEFAULT 'vision',
  sent_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sent_props_customer ON sent_properties(property_customer_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_sent_props_conversation ON sent_properties(conversation_id);
ALTER TABLE sent_properties DISABLE ROW LEVEL SECURITY;

-- ── conversation_stage_history: 会話ステータス変遷履歴（P2: 2026-08-14追加）──
-- conversations.status の変化を時系列で記録する。自動昇格・手動変更・AIXアクションの追跡に使用。
-- trigger: 'customer_message' | 'staff_reply' | 'manual' | 'aix_action' | 'cron'
CREATE TABLE IF NOT EXISTS conversation_stage_history (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  changed_at TIMESTAMPTZ DEFAULT NOW(),
  trigger TEXT DEFAULT 'manual'
);
CREATE INDEX IF NOT EXISTS idx_stage_history_conv ON conversation_stage_history(conversation_id, changed_at DESC);
ALTER TABLE conversation_stage_history DISABLE ROW LEVEL SECURITY;

-- ── brain_analyzed_at: 脳分析の最終試行時刻（2026-08-14追加）──
-- 成功時・失敗時の両方で書き込まれ、brain-sweep の30分リトライバックオフに使用する
-- （旧コメントの「24h TTLキャッシュ」は未実装のまま廃止 — 実設計はイベント駆動 + sweep バックオフ）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS brain_analyzed_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_conversations_brain_analyzed ON conversations(brain_analyzed_at) WHERE brain_analyzed_at IS NOT NULL;

-- ── インクリメンタル分析用フル分析水位（2026-08-19追加）──
-- brain_deep_analyzed_at: 最後にフル分析（full mode）を実行した時刻
-- brain_deep_msg_count: フル分析実行時点の総メッセージ数（30件強制リフレッシュ用）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS brain_deep_analyzed_at TIMESTAMPTZ;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS brain_deep_msg_count INTEGER DEFAULT 0;

-- ── フル脳分析キャッシュ（2026-08-19追加）──
-- brain_full_analyzed_at: 最後にフル脳分析を実行した時刻
-- brain_full_msg_count: フル分析実行時点の総メッセージ数（増分判定用）
-- last_brain_meta: 最後のフル脳分析結果のキャッシュ（JSONB）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS brain_full_analyzed_at TIMESTAMPTZ;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS brain_full_msg_count INTEGER;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS last_brain_meta JSONB;

-- ── reply_engagement_signals: 返信後の顧客反応シグナル（2026-08-14追加）──
-- スタッフ送信時に pending を作成し、顧客の次の返信で resolve する。
-- 時間閾値なし（LINEは返信が遅いのが普通）。返信あり=neutral、成約パターン語（内覧・申込等）検出=positive。
-- signal_type: 'pending' | 'neutral' | 'positive'
CREATE TABLE IF NOT EXISTS reply_engagement_signals (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
  reply_example_id UUID REFERENCES ai_reply_examples(id) ON DELETE SET NULL,
  staff_sent_at TIMESTAMPTZ NOT NULL,
  customer_replied_at TIMESTAMPTZ,
  response_minutes INTEGER,
  customer_reply_text TEXT,
  signal_type TEXT DEFAULT 'pending',
  signal_reason TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_reply_engagement_conv ON reply_engagement_signals(conversation_id, staff_sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_reply_engagement_type ON reply_engagement_signals(signal_type);

-- ── weekly_learning_metrics: 週次学習スコアボード（Fable5 Fix3: 2026-08-14追加）──
-- weekly-learning chunk=1 が毎週 upsert する。「今週の学習は効いたのか？」に答えるボトムラインKPI。
-- unmodified_rate = AI案がそのまま送信された率 / mean_edit_distance = AI案→送信文の平均文字編集距離
CREATE TABLE IF NOT EXISTS weekly_learning_metrics (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  week_start DATE NOT NULL UNIQUE,
  total_replies INTEGER NOT NULL DEFAULT 0,
  ai_draft_replies INTEGER NOT NULL DEFAULT 0,
  handwritten_count INTEGER NOT NULL DEFAULT 0,
  unmodified_count INTEGER NOT NULL DEFAULT 0,
  unmodified_rate NUMERIC,
  mean_edit_distance NUMERIC,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── ai_draft_check: AI返信最終チェック結果（前頭前野モデル・2026-08-14追加）──
-- generate-reply が ai_draft 保存時に併せて保存する CheckResult JSON
-- { ok, issues[], revised_text?, passes_completed[], elapsed_ms, checked_text_hash }
-- 送信時にクライアントが checked_text_hash と textToSend の sha1 を照合し、
-- 一致（未編集）なら再チェックなしで即送信 / 不一致（スタッフ編集）なら /api/check-reply で再チェック
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS ai_draft_check JSONB;

-- ── positive_source: 「未修正=正解」ポジティブ強化の識別子（2026-08-14追加）──
-- analyze-diffs ポジティブ強化D が was_ai_modified=false（AI案そのまま送信=正解シグナル）の例を
-- 自動☆付与＋ナレッジ used_count ブーストした際に 'no_edit_positive' を記録する。
-- 値が入っている = 処理済み（毎日のcronでの重複処理防止フラグを兼ねる）
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS positive_source TEXT;

-- ── 申込到達自動学習（analyze-applying: 2026-08-14追加）──
-- conversations.learned_at: /api/analyze-applying が申込到達会話の学習処理を完了した時刻。
-- NULL = 未学習（処理対象）。学習失敗時は更新されず次回実行で再試行される（フェイルオープン）。
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS learned_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_conversations_learned_at ON conversations(status) WHERE learned_at IS NULL;

-- ai_reply_examples.application_success: 申込到達会話の☆つき例（特に重要な成功例）フラグ
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS application_success BOOLEAN DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_ai_reply_examples_app_success ON ai_reply_examples(application_success) WHERE application_success = TRUE;

-- ai_reply_knowledge.category に 'applying_pattern'（申込到達パターン専用カテゴリ）を追加
-- ※ L174 の CREATE TABLE 時 CHECK は既存テーブルには効かないため、制約を張り替える
ALTER TABLE ai_reply_knowledge DROP CONSTRAINT IF EXISTS ai_reply_knowledge_category_check;
ALTER TABLE ai_reply_knowledge ADD CONSTRAINT ai_reply_knowledge_category_check
  CHECK (category IN ('pattern', 'style', 'phrase', 'principle', 'applying_pattern'));

-- conversation_direction: 会話の方向性・フェーズ情報（JSONB）（2026-08-14追加）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS conversation_direction jsonb DEFAULT NULL;

-- area_normalized: DeepSeekが正規化したエリア希望文字列（2026-08-17追加）
-- desired_area がひらがな・略称・口語表現の場合に正式駅名/市区名に変換した結果を保存する。
-- 例: "なんば" → "難波", "天六" → "天神橋筋六丁目", "北摂あたり" → "豊中市・吹田市・茨木市"
-- Chrome拡張の resolve-area API が判定・書き込む。UI側は desired_area を直接変更しない。
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS area_normalized TEXT;

-- viewing_history テーブル（内覧履歴・複数内覧対応・is_primaryで最新管理）（2026-08-15追加）
-- viewingsテーブルの後継。scheduled_date（予定日）/ actual_date（実際の内覧日）/ is_primary（最新フラグ）を持つ
CREATE TABLE IF NOT EXISTS viewing_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
  customer_name TEXT,
  scheduled_date DATE NOT NULL,
  scheduled_time TEXT,
  actual_date DATE,
  status TEXT DEFAULT 'scheduled',
  is_primary BOOLEAN DEFAULT FALSE,
  pre_announce_sent BOOLEAN DEFAULT FALSE,
  post_announce_sent BOOLEAN DEFAULT FALSE,
  cheer_sent BOOLEAN DEFAULT FALSE,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_viewing_history_conversation ON viewing_history(conversation_id);
CREATE INDEX IF NOT EXISTS idx_viewing_history_scheduled_date ON viewing_history(scheduled_date);
CREATE INDEX IF NOT EXISTS idx_viewing_history_is_primary ON viewing_history(conversation_id) WHERE is_primary = TRUE;

-- ── templates.won_count: テンプレート成約実績（2026-08-15追加）──
-- analyze-applying が closed_won 会話の自発送信（手打ち含む）と templates.text を
-- 突き合わせて自動集計する「成約会話で実際に使われた回数」。
-- brain-core のテンプレート選択で最優先指標として参照する（won_count DESC）。
ALTER TABLE templates ADD COLUMN IF NOT EXISTS won_count INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS templates_won_count_idx ON templates (won_count DESC);

-- ── brain_decision_logs: Brain判断ログ・スタッフ行動成否記録（2026-08-18追加）──
-- Brain（analyzeAndSaveBrainMeta）が会話を分析して出した提案を記録し、
-- スタッフが実際に取った行動（AIX従った・下書き使った・無視した）との突合に使う。
CREATE TABLE IF NOT EXISTS brain_decision_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  suggested_action TEXT,
  suggested_reply_mode TEXT,
  suggested_next_steps JSONB,
  enforcement_level TEXT,
  conversation_status TEXT,
  source TEXT DEFAULT 'brain_core',
  outcome TEXT,
  outcome_recorded_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_brain_decision_logs_conversation_id ON brain_decision_logs(conversation_id);
CREATE INDEX IF NOT EXISTS idx_brain_decision_logs_created_at ON brain_decision_logs(created_at DESC);
ALTER TABLE brain_decision_logs DISABLE ROW LEVEL SECURITY;

-- ── brain_meta_insights: 竹内の改善思考パターン蓄積（2026-08-20追加）──
-- Brainがいずれ自律的に改善提案できるようにするための知識ベース。
-- 竹内が新しい改善パターン・哲学を発見したら都度INSERT。
-- 将来: brain-coreのフル分析プロンプトがこのテーブルを参照し「過去の改善パターンに基づいた提案」を生成。
CREATE TABLE IF NOT EXISTS brain_meta_insights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT NOT NULL CHECK (category IN ('cost_reduction', 'quality_improvement', 'architecture', 'user_philosophy')),
  title TEXT NOT NULL,
  principle TEXT NOT NULL,
  pattern TEXT,
  example TEXT,
  result TEXT,
  impact TEXT CHECK (impact IN ('high', 'medium', 'low')),
  source TEXT DEFAULT 'takeuchi',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_brain_meta_insights_category ON brain_meta_insights(category);

-- design_knowledge テーブル（LP/HP制作ノウハウ蓄積・Claudeが次回から活用）
-- brain_kt.md のデザイン版。案件ごとに学んだ判断軸・失敗パターン・UX軸を蓄積する
CREATE TABLE IF NOT EXISTS design_knowledge (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT NOT NULL CHECK (category IN ('最初にやること', '避けるべきパターン', 'UX軸', 'デザイン軸', 'コピー軸')),
  domain TEXT NOT NULL DEFAULT 'LP' CHECK (domain IN ('LP', 'ツール', 'Chrome拡張', 'その他')),
  rule_title TEXT NOT NULL,
  rule_content TEXT NOT NULL,
  reason TEXT,
  source_project TEXT,
  importance INTEGER DEFAULT 5 CHECK (importance BETWEEN 1 AND 10),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_design_knowledge_category ON design_knowledge(category);
CREATE INDEX IF NOT EXISTS idx_design_knowledge_domain ON design_knowledge(domain);
CREATE INDEX IF NOT EXISTS idx_design_knowledge_importance ON design_knowledge(importance DESC);

-- 初期データ（brain_kt.md のデザイン版として転記）
INSERT INTO design_knowledge (category, domain, rule_title, rule_content, reason, source_project, importance) VALUES

('最初にやること', 'LP', 'ゴールを決めてからデザインする',
 'LPの唯一のゴール（=LINE友だち追加・問い合わせ等）を最初に定義し、そこから逆算してレイアウトを決める。',
 'ゴール未定義のままデザインするとCTA配置が弱くなる。イエヤスLPでQRコードをメインにした判断はゴール先行で正しかった。',
 'イエヤスLP', 9),

('最初にやること', 'LP', '実アセットを先に集める',
 '参考URL・キャラ画像・ロゴ・コピー文言を先にもらってからFable5に投げる。ないまま作るとAI感が強くなる。',
 'QR画像・武将キャラを渡すことでデザイン精度が格段に上がった。アセット先集めが初回品質を決める。',
 'イエヤスLP', 8),

('避けるべきパターン', 'LP', 'AIっぽいグラデーションヒーロー',
 '単色→単色のグラデーションヒーロー、Inter/Space Grotesk、rounded-lgカード、01/02/03番号カードは全てNG。',
 '汎用パターンはAI感が出て大手感がなくなる。日本の大手LINEキャンペーン広告を参考にする。',
 'イエヤスLP', 9),

('避けるべきパターン', 'LP', '外部CDN依存',
 '外部フォント・外部CSSライブラリは全てインライン化する。ArtifactのCSP制限もあるが、Vercel本番でも依存を減らすのが安全。',
 'CDN障害でLPが壊れるリスクを避ける。全インライン = 完全自己完結。',
 'イエヤスLP', 7),

('UX軸', 'LP', 'LINEボタンは最低3箇所',
 'ヒーロー・中盤・固定フッターバーの3箇所にLINEボタンを設置する。スクロールどこでも追加できる状態にする。',
 'モバイルではスクロール位置によってCTA表示タイミングが変わる。固定フッターは最後の砦として必須。',
 'イエヤスLP', 8),

('UX軸', 'LP', 'TikTok WebView制限への対応',
 'TikTok WebViewではline://・Universal Link・window.openが全てブロックされる。navigator.share()のみOS経由で動作する。QRコード訴求が最も確実な突破口。',
 'Fable5×3回の調査で確定。TikTok bioリンク→LP→LINE追加フローでQRコードが唯一のTikTok制限を回避できる手段。',
 'イエヤスLP', 10),

('デザイン軸', 'LP', 'ポップ大手感の出し方',
 '黄色地・放射状サンバースト・ピンク帯バナー・漫画吹き出し・太字黒テキストの組み合わせで日本の大手アプリ広告感が出る。',
 '参考: スモラQR訴求画像。キャラクター+QR+吹き出しの構成が「3秒でカンタン」という行動誘導に効果的。',
 'イエヤスLP', 8),

('コピー軸', 'LP', 'CTAは動詞+ベネフィット形式',
 '「LINE友だち追加」より「初期費用を割引してもらう」「LINEで無料相談する」の方がクリック率が高い。行動+得られる結果を明示する。',
 'LINE公式広告のベストプラクティス。ユーザーは「なぜやるか」が見えるとタップしやすくなる。',
 'イエヤスLP', 7)

ON CONFLICT DO NOTHING;

-- ── templates RAG: embedding カラム + HNSW インデックス + RPC（2026-08-23追加）──
-- category+label のテキストをベクトル化して会話コンテキストとのコサイン類似度でテンプレを選ぶ。
-- バックフィル: /api/backfill-templates を POST して全151件に embedding を生成する。
ALTER TABLE templates ADD COLUMN IF NOT EXISTS embedding vector(1536);
CREATE INDEX IF NOT EXISTS templates_embedding_idx
  ON templates USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);

CREATE OR REPLACE FUNCTION match_templates(
  query_embedding vector,
  match_count integer DEFAULT 8,
  category_filter text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  category text,
  label text,
  win_rate numeric,
  use_count integer,
  won_count integer,
  similarity double precision
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    t.id,
    t.category,
    t.label,
    t.win_rate,
    t.use_count,
    t.won_count,
    (1 - (t.embedding <=> query_embedding))::float AS similarity
  FROM templates t
  WHERE t.embedding IS NOT NULL
    AND (category_filter IS NULL OR t.category LIKE category_filter)
  ORDER BY t.embedding <=> query_embedding
  LIMIT match_count;
$$;

-- PostgREST スキーマキャッシュ再読込（必ず最後に実行）
SELECT pg_notify('pgrst', 'reload schema');

-- イエヤスLP ページビュートラッキング（2026-08-19追加）
CREATE TABLE IF NOT EXISTS iyeyasu_page_views (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_iyeyasu_pv_created_at ON iyeyasu_page_views(created_at DESC);

-- ══ Brain監査（2026-08-20）: LLM推測→DB事実化のためのカラム・テーブル追加 ══════
-- brain(suggested_aix_meta) の action / urgency_appropriate / condition_change_type /
-- current_property / key_topics をテキスト推測ではなく構造化データで接地させる。

-- ① 流入元（信号TikTokの決定論化）: webhook初回受信時にセットする
-- 'tiktok' | 'instagram' | 'organic' | 'referral' 等
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS acquisition_source TEXT;

-- ② sent_properties 拡張（募集状況・current_property の事実化）
ALTER TABLE sent_properties ADD COLUMN IF NOT EXISTS property_url TEXT;
ALTER TABLE sent_properties ADD COLUMN IF NOT EXISTS rent INTEGER;
-- 'open' | 'move_out_planned' | 'occupied' | 'closed'（MOVE_OUT_PATTERN regex推測の代替）
ALTER TABLE sent_properties ADD COLUMN IF NOT EXISTS recruitment_status TEXT;
ALTER TABLE sent_properties ADD COLUMN IF NOT EXISTS recruitment_checked_at TIMESTAMPTZ;
-- 1=一番手, 2=二番手（「（2番手・申込）」テンプレ判定・urgency_appropriate の事実根拠）
ALTER TABLE sent_properties ADD COLUMN IF NOT EXISTS applicant_rank INTEGER;
-- 'interested' | 'rejected' | 'no_response'（quoted_message_id 引用リプライから自動更新予定）
ALTER TABLE sent_properties ADD COLUMN IF NOT EXISTS customer_reaction TEXT;
-- 2026-09-24 竹内「物件オススメ・ピックアップで送った物件なら AD も分かっているはず」: 送った時の AD を残す（merge-pdfs が説明文から読む）
ALTER TABLE sent_properties ADD COLUMN IF NOT EXISTS ad_months NUMERIC;
ALTER TABLE sent_properties ADD COLUMN IF NOT EXISTS ad_yen INTEGER;

-- ── estimate_records: 見積書（AIX【見積書送る】）の物件ごとの割引と、AD と結び付けた利益（2026-09-24）──
-- 竹内「AD − 見積書の割引金額が利益。その物件が物件オススメやピックアップで送った物件なら AD も理解しているはず。連動する」
-- 割引額は今まで aix_usage_logs.generated_text の本文にしか無かった（estimates 0行）。ここに物件ごとに残す。
-- AD の出所: property_candidate_pools（検索時の表）→ sent_properties。判定は app/lib/estimate-profit.ts（純関数）。
CREATE TABLE IF NOT EXISTS estimate_records (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  aix_usage_log_id UUID,
  item_index INT NOT NULL DEFAULT 0,
  conversation_id TEXT,
  property_customer_id UUID,
  property_name TEXT,
  room_no TEXT,
  discount_yen INTEGER,
  initial_cost_yen INTEGER,
  rent INTEGER,
  ad_months NUMERIC,
  ad_yen INTEGER,
  ad_source TEXT,
  ad_matched_name TEXT,
  profit_yen INTEGER,
  source TEXT NOT NULL DEFAULT 'aix_text',
  estimated_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_estimate_records_log_item ON estimate_records(aix_usage_log_id, item_index);
CREATE INDEX IF NOT EXISTS idx_estimate_records_customer ON estimate_records(property_customer_id, estimated_at DESC);
CREATE INDEX IF NOT EXISTS idx_estimate_records_conv ON estimate_records(conversation_id, estimated_at DESC);
-- 2026-11-26 作業員L（台帳 #798 ②・統括役の決め 案A）: 初期費用の内訳（[{label, yen}]・0円の行は入れない）と内訳の出所（tool／aix_text／cost_notes）。どちらも NULL 可
ALTER TABLE estimate_records ADD COLUMN IF NOT EXISTS cost_items JSONB;
ALTER TABLE estimate_records ADD COLUMN IF NOT EXISTS items_source TEXT;

-- ── property_pickups: 物件ピックアップの1回分を「売上サポ」で確認して送るための行（2026-09-24）──
-- 竹内「ピックアップしたのを一度アプリの売上サポに飛ばして、LINE のトーク一覧のように並べ、送る物件とオススメを判断して共有。
--   スタッフは確認してお客さんに送るだけ」。行＝物件1件。batch_id＝merge-pdfs が Blob に置いた結合 PDF の名前。
-- pdf_text は PDF の文字層（DeepSeek は PDF を読めないので、文字にして渡す材料）。
CREATE TABLE IF NOT EXISTS property_pickups (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  batch_id TEXT NOT NULL,
  property_customer_id UUID,
  conversation_id TEXT,
  customer_name TEXT,
  site TEXT,
  rank INT NOT NULL DEFAULT 0,
  property_name TEXT NOT NULL,
  room_no TEXT,
  summary_text TEXT NOT NULL,
  pdf_url TEXT,
  pdf_blob_url TEXT,
  pdf_text TEXT,
  pdf_has_text BOOLEAN NOT NULL DEFAULT false,
  verdict TEXT,
  score INT,
  reason_codes TEXT[],
  reasons_ja TEXT[],
  ad_yen INTEGER,
  profit_yen INTEGER,
  recommended INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  sent_at TIMESTAMPTZ,
  sent_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_property_pickups_batch ON property_pickups(batch_id, rank);
CREATE INDEX IF NOT EXISTS idx_property_pickups_status ON property_pickups(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_property_pickups_customer ON property_pickups(property_customer_id, created_at DESC);
-- 2026-09-24 竹内「PDF の文字だけではよくない。資料を読み取れる形に」: 1ページ目の画像（Blob）と DeepSeek が画像から読んだ中身
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS page_image_url TEXT;
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS image_lines JSONB;
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS image_facts JSONB;
-- 2026-09-24 竹内「奇数ページ＝弊社の帯替え資料・偶数ページ＝元付業者の資料（AD の記載あり）。偶数を画像として判断すれば正確」: 2ページ目の画像
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS agent_image_url TEXT;
-- 2026-09-24 竹内「画像トリミングボタン」: お客様に送る形（会社の帯を落とした1ページ目）にトリミングした画像
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS trim_image_url TEXT;
-- 2026-09-24 竹内「画像で分析ボタン」: DeepSeek が資料の画像から読んだ水回り・キッチン・リビングと洋室の位置関係・収納と、お客様の希望への合い具合
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS image_analysis JSONB;
-- 2026-09-24 竹内「宅配BOX付きなども条件なのに入れていない。設備欄を見る。202号室なら2階」: 資料の文字層の設備欄を決定論で照らした結果
--   {facts 要約, match（希望ごとの ○×－）, floor, floorSource, uncovered}（listing-equipment.ts・DeepSeek 0円）
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS equipment JSONB;
-- 2026-09-25 竹内「敷金礼金と入居時期、組み込みたい」: 資料の表の募集の条件（敷礼・築年・入居時期・契約・更新料・入居の条件）と
--   お客様の希望（入居時期・楽器・法人…）の照合（listing-terms.ts・pickup-terms.ts・DeepSeek 0円）
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS terms JSONB;
-- 2026-09-25 竹内「エリアの部分、把握できれば理想」「通勤の部分も沿線の知識」: 物件の場所（交通・所在地の区）と希望のエリア・通勤の照合
--   {stations, ward, wardSource, area:{code,result,anchor,km,why}, commute:[{target,minutes,transfers,…}], line}（area-want.ts・osaka-geo.ts・DeepSeek 0円）
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS location JSONB;
-- 2026-09-25 竹内「3日前の画像は消されるように。保存期間が終了しましたと出る感じで（実際の LINE のように）」:
--   届いてから 72時間で画像・資料（Blob の pickups/）を消した時刻（/api/cron/pickup-retention）。行の文字は残す
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS expired_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_property_pickups_retention ON property_pickups(created_at) WHERE expired_at IS NULL;
-- 2026-09-25 竹内「まとめられていない。完了ボタン押したらリアプロと itandi の全部分析されるようにする」:
--   拡張でお客様の作業を終えた時（確認☑／✅ 送った）に、そのお客様のまだまとめていない行（最大24時間）を1つのまとめにする（/api/property-pickups/complete）。
--   complete_group_id＝まとめ ID（cg_<お客様>_<一番古い行の id>・空の行だけ付ける＝冪等）／complete_rank＝まとめた全件での順位（pickup-complete.ts）
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS complete_group_id TEXT;
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS complete_rank INT;
CREATE INDEX IF NOT EXISTS idx_property_pickups_complete ON property_pickups(complete_group_id) WHERE complete_group_id IS NOT NULL;
-- 2026-09-25 竹内「右の一覧の項目を新着物件に。ブレインの基準をクリアした物件があれば LINE 一覧と同じ UI で 1・2 や文字が出る」:
--   新着物件の既読（スタッフ全員で共有）。AIXツールでお客様の詳細を開いた時に、まだ読んでいない「通す」（verdict='pass'・未送信）へ
--   まとめて入れる（/api/property-pickups/seen）。新着の決まりは app/lib/new-arrivals.ts
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS seen_at TIMESTAMPTZ;
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS seen_by TEXT;
-- 2026-09-27 竹内「案Aでおこなう」: AIXツールのメモの上書き（その回だけの一時調整）で検索した回は、判定もその上書きで行う。
--   その回をどの上書きで判定したか {command_id, override}（search-override.ts の PickupSearchOverride・無い行＝登録の条件で判定）。
--   👑 は物差し（上書き）が混ざる時に一番新しい回の物差しの物件だけから選ぶ（pickup-best.sameRulerCandidates）
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS search_override JSONB;
-- 2026-09-30 竹内「一時調整でその一回限定して行うか、そもそもの条件自体を変えるのかの判断の部分も強化する」:
--   お客様の条件の言い直しを「今回だけ（その回の上書き）／切り替え（登録を直す）／条件の話でない」のどれと判断したかを1か所に残す
--   （brain-core → condition-scope-server.recordScopeDecision）。週のまとめ（search-audit-weekly → weeklyConditionScope）が
--   72時間後にその後のスタッフの動き（人の手直し・メモの一時調整・返事）で outcome（permanent/temporary/unknown）を付け、規則ごとの当たりを出す
CREATE TABLE IF NOT EXISTS condition_scope_decisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  conversation_id TEXT NOT NULL,
  property_customer_id UUID,
  message_ts TIMESTAMPTZ,
  text_head TEXT,
  scope TEXT NOT NULL,
  decided_by TEXT NOT NULL,
  evidence TEXT,
  brain_scope TEXT,
  condition_change_type TEXT,
  search_override JSONB,
  reverted JSONB,
  outcome TEXT,
  outcome_evidence TEXT,
  outcome_recorded_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_condition_scope_decisions_created ON condition_scope_decisions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_condition_scope_decisions_pc ON condition_scope_decisions(property_customer_id, created_at DESC);
-- 2026-09-27 竹内「まずピンポイント検索して、なければ広げて検索する形。検索結果はピンポイント検索で行ったか広げて検索を行ったかも分かるように」:
--   その回を見つけた検索の種類（拡張 v2.5.28〜 が merge-pdfs に送る・無い行＝分からない）。ピンポイントの物件は判定で +10（SEARCH_PINPOINT）。
--   ピンポイントの回の「通す」が足りない時は同じお客様・同じサイトで広げてを1回だけ自動で積む（search-widen-chain.ts・automation_commands.payload.chain）
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS search_mode TEXT CHECK (search_mode IS NULL OR search_mode IN ('pinpoint', 'widen'));
CREATE INDEX IF NOT EXISTS idx_property_pickups_unseen ON property_pickups(created_at DESC) WHERE seen_at IS NULL AND verdict = 'pass' AND status = 'pending';
--   まとめ1つに1行（主キー＝まとめ ID）: 押した経路・モード・まとめた行・👑（best_id・best_basis＝image/score）・自動の読み取りの件数
CREATE TABLE IF NOT EXISTS property_pickup_completions (
  group_id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  property_customer_id UUID,
  conversation_id TEXT,
  trigger TEXT,
  mode TEXT,
  requested_by TEXT,
  status TEXT NOT NULL DEFAULT 'running',
  item_ids BIGINT[],
  batch_ids TEXT[],
  sites JSONB,
  best_id BIGINT,
  best_basis TEXT,
  result JSONB,
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_property_pickup_completions_customer ON property_pickup_completions(property_customer_id, created_at DESC);
-- 2026-09-29 竹内「売上番長のグループにアナウンスされるのは、AIX ツールで物件の解析が終わった時にする…PDF もここに添付しなくて大丈夫（ブレインの際）。
--   ブレイン以外の状態なら今まで通りここのグループに共有する」（★物件出し★＝pickup_group_id）:
--   group_notice='deferred'＝merge-pdfs がこの回の本文・PDF をグループに送らなかった（ブレイン）。解析の完了で1回アナウンスする（pickup-group-announce.ts）
--   announced_item_ids／announced_at＝そのまとめで知らせた行（二重に送らない・条件付き UPDATE で先に取る）／announce_error＝LINE の失敗
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS group_notice TEXT;
ALTER TABLE property_pickup_completions ADD COLUMN IF NOT EXISTS announced_item_ids BIGINT[];
ALTER TABLE property_pickup_completions ADD COLUMN IF NOT EXISTS announced_at TIMESTAMPTZ;
ALTER TABLE property_pickup_completions ADD COLUMN IF NOT EXISTS announce_error TEXT;
-- 2026-09-25 竹内「文章の部分も要約できるようにする」: 条件の自由文のうち決定論で読めない節だけ DeepSeek で要約した物（condition-summary-server.ts）
--   condition_summary_hash＝自由文のハッシュ＋版（文が変わらない限り DeepSeek を呼ばない）
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS condition_summary JSONB;
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS condition_summary_hash TEXT;
-- 2026-12-08 作業員L 2代目（竹内さんの依頼 12/08・OK 済み）: 条件の段（第一・第二の間取り・広さ・帖・家賃の上限・retry.minResults）。条件を書いた後に作り直す（condition-tiers-store.ts・CONDITION_TIERS_STORE）。
--   エリアの駅は入れない（desired_area 側）。null＝まだ作っていない（GET ?id= はその場で作る）
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS condition_tiers JSONB;
-- 2026-09-24 竹内「読んだ結果を物件ごとに保存し、2回目以降は画像を読み直さない（希望との照合は文字だけ）」:
--   画像で分析の物件ごとの事実。unit_key＝文字層の 物件名＋号室＋所在地（PDF の中身は出力日で毎回変わるので鍵にしない）。
--   fp_hash＝切り出した間取り図の画素の sha256（同じ棟・同じ型の部屋は読み直さない）。prompt_version＝固定の前置きの版（変えたら読み直す）
CREATE TABLE IF NOT EXISTS property_sheet_facts (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  unit_key TEXT,
  site TEXT,
  sheet_type TEXT NOT NULL,
  crop_mode TEXT NOT NULL,
  crop_basis TEXT,
  fp_hash TEXT,
  image_facts JSONB,
  text_facts JSONB,
  consistency JSONB,
  model TEXT,
  prompt_version TEXT NOT NULL,
  reused_from BIGINT,
  source_pickup_id BIGINT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_property_sheet_facts_unit ON property_sheet_facts(unit_key, prompt_version);
CREATE INDEX IF NOT EXISTS idx_property_sheet_facts_fp ON property_sheet_facts(fp_hash, prompt_version);
-- 2026-09-24 夜: 希望の文字の照合（DeepSeek）の答えを物件ごとに保存し、2回目は呼ばない（{ 希望の文: {result, why} }）
ALTER TABLE property_sheet_facts ADD COLUMN IF NOT EXISTS wants_judged JSONB;
-- スタッフのメモ（売上サポの会話風画面の右側）。2026-09-24 竹内「DeepSeek 側は左・スタッフの会話は右」
CREATE TABLE IF NOT EXISTS property_pickup_notes (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  property_customer_id UUID NOT NULL,
  batch_id TEXT,
  text TEXT NOT NULL,
  author TEXT
);
CREATE INDEX IF NOT EXISTS idx_property_pickup_notes_customer ON property_pickup_notes(property_customer_id, created_at DESC);

-- ── region_map / station_map に priority（2026-09-24）──
-- 竹内「従業員が手直ししたところはデータベースに入って学習されているのか」: 手直し（manual）は priority 100 にして、
-- 拡張の仕分け（classifyAreaTokens）でハードコードのマップより先に見る（今までは STATION_LINE_MAP にある語は学習で上書きできなかった）
ALTER TABLE region_map ADD COLUMN IF NOT EXISTS priority INT NOT NULL DEFAULT 0;
ALTER TABLE station_map ADD COLUMN IF NOT EXISTS priority INT NOT NULL DEFAULT 0;
UPDATE region_map SET priority = 100 WHERE source = 'manual' AND priority = 0;
UPDATE station_map SET priority = 100 WHERE source = 'manual' AND priority = 0;

-- ③ messages 拡張（画像分類・物件紐付け）
-- 'estimate' | 'floor_plan' | 'property_photo' | 'id_document' | 'income_document'（2026-09-26・収入・身元の証明書類＝書き起こしは保存しない） | 'other'
-- webhook受信時にVisionで1回分類 → brain信号3.5の「全画像=見積書」盲目仮定を解消
ALTER TABLE messages ADD COLUMN IF NOT EXISTS image_type TEXT;
-- sent_properties.id への参照（URL一致・quoted_message_id 経由で自動リンク）
ALTER TABLE messages ADD COLUMN IF NOT EXISTS referenced_property_id UUID;
CREATE INDEX IF NOT EXISTS idx_messages_referenced_property ON messages(referenced_property_id);
-- 2026-09-17 竹内（友哉事例）: お客様が送った PDF 等のファイル（LINE の file メッセージ）。
--   旧: line-webhook が file タイプを保存せず捨てていたため、公式 LINE には出るのにアプリには出ず、
--   ブレインも「書類が届いた」と分からなかった（365日で [ファイル] 0件）。
--   image_url は <img> の描画に使われるので PDF は別の列に持つ
ALTER TABLE messages ADD COLUMN IF NOT EXISTS file_url TEXT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS file_name TEXT;

-- ④ 条件変更履歴（condition_change_type の事実化・property_customers は最新値しか持たない）
CREATE TABLE IF NOT EXISTS property_condition_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_customer_id UUID NOT NULL,
  changed_field TEXT NOT NULL,     -- 'desired_area' | 'rent_max' | 'floor_plan' 等
  old_value TEXT,
  new_value TEXT,
  source_message_id TEXT,          -- 変更の根拠となった messages.id
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_pch_customer ON property_condition_history(property_customer_id, created_at DESC);
-- 2026-10-13 竹内さん（未桜）: 会話画面の「条件の更新」の履歴の行ごとの「確認済み」（app/api/property-customers/condition-history）
ALTER TABLE property_condition_history ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;

-- ⑤ line_tasks に確認結果（空室確認の回答を構造化 → urgency_appropriate / property_check_result の事実化）
-- 'available' | 'taken' | 'second_position' | 'move_out_planned'
ALTER TABLE line_tasks ADD COLUMN IF NOT EXISTS result TEXT;
ALTER TABLE line_tasks ADD COLUMN IF NOT EXISTS result_note TEXT;
ALTER TABLE line_tasks ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;

-- ⑥ brain学習キュー（brain-as-learning-curator）: brainがAIX-META分析成功時に高品質な
-- 学習候補を積み、corpus2skill が生 ai_reply_examples より優先して消費する。
-- conversation_id UNIQUE により brain 再実行時は upsert で最新状態に上書きされる。
CREATE TABLE IF NOT EXISTS brain_learning_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id TEXT NOT NULL UNIQUE,      -- conversations.id（TEXT型・upsert キー）
  example_id UUID,                           -- ai_reply_examples.id（brain時点では不明・将来リンク用に nullable）
  quality_score INTEGER NOT NULL CHECK (quality_score >= 0 AND quality_score <= 10),
  pattern_tags TEXT[] DEFAULT '{}',          -- 'hesitancy:thinking' | 'stage:proposing' | 'tone:共感的' | 'action:estimate_sheet'
  brain_context JSONB DEFAULT '{}',          -- AIX-META主要フィールドのスナップショット
  novelty_signal TEXT,                       -- repeated_concern（繰り返し確認テーマ）
  processed_by_corpus2skill BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_blq_unprocessed ON brain_learning_queue(processed_by_corpus2skill, quality_score DESC);
CREATE INDEX IF NOT EXISTS idx_blq_created_at ON brain_learning_queue(created_at DESC);

-- ── aix_brain_templates（2026-08-20追加）──
-- AIXボタン別のブレイン管轄テンプレート。
-- addendum_text: weekly-learningがbrainの学習結果から生成する追加ルール文。
-- action/route.tsは5分TTLのメモリキャッシュ経由でこれを読み込みsystemに追記する。
CREATE TABLE IF NOT EXISTS aix_brain_templates (
  action_type TEXT NOT NULL,
  sub_mode    TEXT NOT NULL DEFAULT 'default',
  addendum_text TEXT,
  quality_score INTEGER DEFAULT 5 CHECK (quality_score BETWEEN 0 AND 10),
  updated_by_brain_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (action_type, sub_mode)
);
CREATE INDEX IF NOT EXISTS idx_abt_action_type ON aix_brain_templates (action_type);

-- 申込ステータス誤昇格バグ修正（2026-08-20）: テキストと画像の両方が揃って初めて applying に昇格
-- applying_text_received: 顧客が申込フォームをテキストで送ってきた
-- applying_image_received: スタッフの申込書案内後72h以内に顧客が画像を送ってきた
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS applying_text_received BOOLEAN DEFAULT false;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS applying_image_received BOOLEAN DEFAULT false;

-- イエヤスLP ページビュー計測テーブル
CREATE TABLE IF NOT EXISTS iyeyasu_page_views (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_iyeyasu_page_views_created_at ON iyeyasu_page_views(created_at DESC);

-- 物件選定パターン学習テーブル（2026-08-24追加）
-- AIXの物件オススメ文からセリングポイントを抽出し、顧客反応と紐付けて蓄積する。
-- evaluate-property API がこれを参照して類似顧客の勝ちパターンをヒントとして返す。
CREATE TABLE IF NOT EXISTS property_selection_patterns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_customer_id UUID REFERENCES property_customers(id) ON DELETE SET NULL,
  conversation_id TEXT,
  aix_usage_log_id UUID UNIQUE,
  customer_rent_max    INTEGER,
  customer_floor_plan  TEXT,
  customer_walk_minutes INTEGER,
  customer_area        TEXT,
  customer_preferences TEXT,
  selling_points TEXT[] DEFAULT '{}',
  customer_reaction TEXT DEFAULT 'pending'
    CHECK (customer_reaction IN ('pending','interested','no_response')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);
-- 推薦理由（GPT-5.4-nanoがAIXオススメ文から抽出）・プロファイルタグ（費用重視等）
ALTER TABLE property_selection_patterns ADD COLUMN IF NOT EXISTS recommendation_reason TEXT;
ALTER TABLE property_selection_patterns ADD COLUMN IF NOT EXISTS customer_profile_tags TEXT[] DEFAULT '{}';
CREATE INDEX IF NOT EXISTS idx_psp_customer_id ON property_selection_patterns(property_customer_id);
CREATE INDEX IF NOT EXISTS idx_psp_reaction    ON property_selection_patterns(customer_reaction);
CREATE INDEX IF NOT EXISTS idx_psp_rent_max    ON property_selection_patterns(customer_rent_max);
CREATE INDEX IF NOT EXISTS idx_psp_log_id      ON property_selection_patterns(aix_usage_log_id);
-- 正解ラベル（2026-09-11追加）: スタッフが選んで送った物件=selected / 同時の候補で選ばれなかった物件=not_selected。
-- 顧客反応（customer_reaction）は正誤ではなく補助シグナル。対比行（未送付）は customer_reaction=NULL
ALTER TABLE property_selection_patterns ADD COLUMN IF NOT EXISTS selection_label TEXT DEFAULT 'selected';
UPDATE property_selection_patterns SET selection_label = 'not_selected' WHERE aix_usage_log_id IS NULL AND selection_label = 'selected';
UPDATE property_selection_patterns SET customer_reaction = NULL WHERE aix_usage_log_id IS NULL AND customer_reaction IS NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'psp_selection_label_check') THEN
    ALTER TABLE property_selection_patterns ADD CONSTRAINT psp_selection_label_check CHECK (selection_label IN ('selected','not_selected'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_psp_selection_label ON property_selection_patterns(selection_label);

-- ── system_design_thinking（2026-08-22追加）──
-- 設計思考・アーキテクチャ知識を蓄積するテーブル。
-- 竹内さんとClaudeが会話で生み出した設計判断・アーキテクチャ知見を蓄積し、
-- 将来のセッションでBrainやClaudeがRAG検索で過去の設計決定を参照できるようにする。
-- セッション終了時にINSERT（embedding生成は別途cronで実施）。
CREATE TABLE IF NOT EXISTS system_design_thinking (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('architecture', 'prompt_engineering', 'data_model', 'ux', 'performance', 'ai_design')),
  insight TEXT NOT NULL,
  rationale TEXT,
  context TEXT,
  applied_to TEXT,
  tags TEXT[],
  embedding vector(1536),
  is_current BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_system_design_thinking_category ON system_design_thinking(category);
CREATE INDEX IF NOT EXISTS idx_system_design_thinking_current ON system_design_thinking(is_current) WHERE is_current = true;
-- 2026-10-18: ivfflat の索引 idx_system_design_thinking_embedding はここで作らない（後ろで DROP する＝全件比較の match_design_thinking_exact へ移った）。
--   毎晩ここで作り直して 8秒の statement timeout で失敗し（10/17 の夜の postgres ログ）、後ろで DROP していた

CREATE OR REPLACE FUNCTION match_design_thinking(
  query_embedding vector(1536),
  match_count INT DEFAULT 5,
  category_filter TEXT DEFAULT NULL
)
RETURNS TABLE(id UUID, title TEXT, category TEXT, insight TEXT, rationale TEXT, similarity FLOAT)
LANGUAGE plpgsql AS $$
BEGIN
  RETURN QUERY
  SELECT dt.id, dt.title, dt.category, dt.insight, dt.rationale,
    1 - (dt.embedding <=> query_embedding) AS similarity
  FROM system_design_thinking dt
  WHERE dt.is_current = true
    AND (category_filter IS NULL OR dt.category = category_filter)
    AND dt.embedding IS NOT NULL
  ORDER BY dt.embedding <=> query_embedding
  LIMIT match_count;
END;
$$;

-- ── line_meta: 路線マスタ（ハードコードマップのDB化・2026-08-22追加）──
-- resolve-area/route.ts の LINE_ROUTE_MAP / LINE_ALIAS_MAP / ITANDI_LINE_MAP_FILL / REINS_LINE_MAP を置き換え。
-- internal_name: 内部キー（line_stations.line_name と一致させる）
-- realpro_route_id: リアプロのルートID
-- itandi_names: ITANDIの路線名配列（複数表記対応）
-- reins_name: レインズの路線名
-- aliases: 別名・略称の配列（GINインデックスで高速検索）
CREATE TABLE IF NOT EXISTS line_meta (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  internal_name TEXT NOT NULL UNIQUE,
  realpro_route_id TEXT,
  itandi_names TEXT[] DEFAULT '{}',
  reins_name TEXT,
  aliases TEXT[] DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_line_meta_internal_name ON line_meta(internal_name);
CREATE INDEX IF NOT EXISTS idx_line_meta_aliases ON line_meta USING GIN(aliases);

-- ── property_search_knowledge: 物件検索担当ブレイン（2026-08-22追加）──
-- エリア・駅の解決失敗パターン・変換ルール・顧客条件の読み取りパターンを蓄積する。
-- ai_reply_knowledge と同構造・物件検索専用のナレッジテーブル。
CREATE TABLE IF NOT EXISTS property_search_knowledge (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  importance INTEGER DEFAULT 5 CHECK (importance BETWEEN 1 AND 10),
  apply_count INTEGER DEFAULT 0,
  correct_count INTEGER DEFAULT 0,
  wrong_count INTEGER DEFAULT 0,
  hypothesis_status TEXT DEFAULT 'hypothesis' CHECK (hypothesis_status IN ('hypothesis', 'confirmed', 'rejected')),
  embedding vector(1536),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_property_search_knowledge_category ON property_search_knowledge(category);
CREATE INDEX IF NOT EXISTS idx_property_search_knowledge_importance ON property_search_knowledge(importance DESC);

-- ── ward_codes: 市区町村コード（JIS X 0402 6桁コード）(2026-08-22追加) ──
CREATE TABLE IF NOT EXISTS ward_codes (
  ward TEXT PRIMARY KEY,
  code TEXT NOT NULL
);

-- ── town_codes: 町名コード（市区町村→町名→JIS 8桁コード）(2026-08-22追加) ──
CREATE TABLE IF NOT EXISTS town_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ward TEXT NOT NULL,
  town TEXT NOT NULL,
  town_code TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (ward, town)
);
CREATE INDEX IF NOT EXISTS idx_town_codes_ward ON town_codes(ward);
CREATE INDEX IF NOT EXISTS idx_town_codes_town_code ON town_codes(town_code);

-- ── adjacent_area_map: 隣接市区マップ（「周辺も探す」拡張用）(2026-08-22追加) ──
CREATE TABLE IF NOT EXISTS adjacent_area_map (
  ward TEXT PRIMARY KEY,
  adjacent_wards TEXT[] NOT NULL DEFAULT '{}'
);

-- ── station_hub_map: 乗換駅ハブ（同一駅の表記ゆれグルーピング）(2026-08-22追加) ──
CREATE TABLE IF NOT EXISTS station_hub_map (
  hub_station TEXT PRIMARY KEY,
  member_stations TEXT[] NOT NULL DEFAULT '{}'
);

-- ── metro_graph: 地下鉄路線グラフ（Dijkstra 最短経路計算用・JSONB edges）(2026-08-22追加) ──
-- edges: [{from, to, minutes, line}, ...] の配列 JSONB で1行に全路線を保持
CREATE TABLE IF NOT EXISTS metro_graph (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version TEXT NOT NULL,
  edges JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── itandi_line_map: リアプロ路線名→itandi路線名変換マップ (2026-08-22追加) ──
-- realpro_line: STATION_LINE_MAPで使う内部路線名 / itandi_lines: itandiの路線名（複数の場合あり）
CREATE TABLE IF NOT EXISTS itandi_line_map (
  realpro_line TEXT PRIMARY KEY,
  itandi_lines TEXT[] NOT NULL DEFAULT '{}'
);

-- ── station_map / region_map: pgvector embedding カラム（2026-08-22追加） ──
-- ハードコードで解決できない駅名・地名トークンのベクトル類似検索に使用（text-embedding-3-small 1536次元）
ALTER TABLE station_map ADD COLUMN IF NOT EXISTS embedding vector(1536);
ALTER TABLE region_map  ADD COLUMN IF NOT EXISTS embedding vector(1536);

-- HNSW インデックス（コサイン距離・既存データへの事後追加も想定して IF NOT EXISTS）
CREATE INDEX IF NOT EXISTS idx_station_map_embedding ON station_map
  USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);
CREATE INDEX IF NOT EXISTS idx_region_map_embedding ON region_map
  USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);

-- match_station_map RPC（/api/embed-maps バッチ後・/api/resolve-area Step2.5で呼ぶ）
CREATE OR REPLACE FUNCTION match_station_map(
  query_embedding vector(1536),
  match_threshold float,
  match_count int
)
RETURNS TABLE (
  token text, ward text, realpro_lines jsonb, itandi_lines text[], reins_line text, similarity float
)
LANGUAGE sql STABLE AS $$
  SELECT token, ward, realpro_lines, itandi_lines, reins_line,
         1 - (embedding <=> query_embedding) AS similarity
  FROM station_map
  WHERE embedding IS NOT NULL
    AND 1 - (embedding <=> query_embedding) >= match_threshold
  ORDER BY embedding <=> query_embedding
  LIMIT match_count;
$$;

-- match_region_map RPC
CREATE OR REPLACE FUNCTION match_region_map(
  query_embedding vector(1536),
  match_threshold float,
  match_count int
)
RETURNS TABLE (token text, ward text, similarity float)
LANGUAGE sql STABLE AS $$
  SELECT token, ward,
         1 - (embedding <=> query_embedding) AS similarity
  FROM region_map
  WHERE embedding IS NOT NULL
    AND 1 - (embedding <=> query_embedding) >= match_threshold
  ORDER BY embedding <=> query_embedding
  LIMIT match_count;
$$;

-- ── customer_intent × staff_reply_intent ペア学習（2026-08-24）─────────────────────
-- ai_reply_examples: 顧客意図（保存時キーワード自動分類。brain出力を優先で受け付ける）
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS customer_intent TEXT;
CREATE INDEX IF NOT EXISTS idx_ai_reply_examples_intent ON ai_reply_examples(customer_intent) WHERE customer_intent IS NOT NULL;

-- winning_patterns: 転換点の意図ペア（analyze-closed Opusが分類・将来RAGブーストで使用）
ALTER TABLE winning_patterns ADD COLUMN IF NOT EXISTS customer_intent TEXT;
ALTER TABLE winning_patterns ADD COLUMN IF NOT EXISTS staff_reply_intent TEXT;

-- match_reply_examples: customer_intent を返り値に追加（意図一致+0.2ブーストのため）
-- ※ 2026-10-17: 本番の戻り値はこの形のまま → CREATE OR REPLACE だけ（DROP を外した・間に止まっても消えない）
-- 2026-11-18 作業員H（竹内さん「LINE が重い」・Disk IO の使い切り）: ivfflat＋probes=100 は毎回索引を全部読んでいた → HNSW に替えた（scripts/sql/rag-index-1118.sql・戻す rag-index-1118-rollback.sql）
CREATE OR REPLACE FUNCTION match_reply_examples(query_embedding vector(1536), match_count int, filter_states text[])
RETURNS TABLE (id uuid, customer_message text, sent_reply text, conversation_state text, is_starred boolean, reply_angle text, customer_intent text, similarity float)
LANGUAGE sql STABLE
AS $func$
  WITH cand AS MATERIALIZED (
    SELECT ae.id, ae.customer_message, ae.sent_reply, ae.conversation_state, ae.is_starred, ae.reply_angle, ae.customer_intent,
           (ae.embedding <=> query_embedding) AS d
    FROM ai_reply_examples ae
    WHERE ae.conversation_state = ANY(filter_states) AND ae.embedding IS NOT NULL AND ae.entry_source = 'line_reply'
    ORDER BY ae.embedding <=> query_embedding
    LIMIT match_count
  )
  SELECT id, customer_message, sent_reply, conversation_state, is_starred, reply_angle, customer_intent, (1 - d)::float AS similarity
  FROM cand ORDER BY d
$func$;

-- match_winning_patterns: customer_intent / staff_reply_intent を返り値に追加（2026-08-24）
-- checkpoint_stage を返り値に追加（2026-08-27）
-- ※ 2026-10-17: 本番の戻り値はこの形のまま → CREATE OR REPLACE だけ（DROP を外した）
CREATE OR REPLACE FUNCTION match_winning_patterns(
  query_embedding vector,
  match_count int DEFAULT 5,
  outcome_filter text DEFAULT NULL,
  min_importance int DEFAULT 7
)
RETURNS TABLE (
  id uuid,
  situation text,
  pattern text,
  closing_action text,
  human_type_label text,
  outcome_type text,
  notes text,
  win_rate numeric,
  importance int,
  customer_intent text,
  staff_reply_intent text,
  checkpoint_stage text,
  similarity double precision
)
LANGUAGE sql STABLE AS $func$
  SELECT
    wp.id,
    wp.situation,
    wp.pattern,
    wp.closing_action,
    wp.human_type_label,
    wp.outcome_type,
    wp.notes,
    wp.win_rate,
    wp.importance,
    wp.customer_intent,
    wp.staff_reply_intent,
    wp.checkpoint_stage,
    (1 - (wp.embedding <=> query_embedding))::float AS similarity
  FROM winning_patterns wp
  WHERE wp.embedding IS NOT NULL
    AND wp.importance >= min_importance
    AND (outcome_filter IS NULL OR wp.outcome_type = outcome_filter)
  ORDER BY wp.embedding <=> query_embedding
  LIMIT match_count;
$func$;

-- winning_patterns: checkpoint_stage カラム追加（2026-08-27）
ALTER TABLE winning_patterns ADD COLUMN IF NOT EXISTS checkpoint_stage TEXT;

-- スキーマキャッシュ再読込（新カラム追加後に必須・末尾で再実行）
SELECT pg_notify('pgrst', 'reload schema');

-- ── property_candidate_pools: 物件候補プール学習ログ（2026-08-24追加）──
-- 「売上番長に送る」ボタン押下時に選択された物件候補一覧を記録する学習ループ用テーブル。
-- Chrome拡張の全3サイト（realpro / reins / itandi）から fire-and-forget で蓄積する。
CREATE TABLE IF NOT EXISTS property_candidate_pools (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_customer_id UUID REFERENCES property_customers(id) ON DELETE SET NULL,
  customer_name TEXT,
  site TEXT,
  candidates JSONB DEFAULT '[]',
  sent_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_pcp_customer_id ON property_candidate_pools(property_customer_id);
CREATE INDEX IF NOT EXISTS idx_pcp_sent_at ON property_candidate_pools(sent_at DESC);
-- 2026-09-25 竹内「候補の記憶を太くする」: candidates の1件に家賃・管理費・敷礼・㎡・築年月・駅と徒歩・所在地（区）・階・号室・AD・設備の語・
--   資料URL・🌟 と出どころ（src）を足した印（candidate-facts.ts の FACTS_VERSION。NULL＝太くする前の行）。項目は jsonb の中（列は増やさない）
ALTER TABLE property_candidate_pools ADD COLUMN IF NOT EXISTS facts_version INTEGER;
ALTER TABLE property_candidate_pools ADD COLUMN IF NOT EXISTS enriched_at TIMESTAMPTZ;

-- ── recommendation_snapshots: 🌟（AIX 物件オススメ）を送った時点の候補一覧（2026-09-25追加）──
-- 🌟は「物件の画像を何枚か送った後に、その中から1件を押す」流れが中心なのに、その時の候補一覧が残っていなかった。
-- 同じ会話でお客様に直近72時間に送った物件（sent_properties・お客様に届いた行）を候補に、🌟の物件と一緒に1行残す。
-- 候補の値は 送付記録 → 拡張の回（property_candidate_pools）→ 売上サポの行（property_pickups）の順に空いている所だけ埋める。
-- 🌟の本文から読んだ値は star_text_facts に分けて持つ（候補の値に混ぜると🌟だけ材料が多くなり順位が歪む）。
-- お客様の発言そのものは写さず、希望の話題（customer_wants）だけ。書き手: /api/log-aix-usage（waitUntil・送信は止めない）
CREATE TABLE IF NOT EXISTS recommendation_snapshots (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  aix_usage_log_id UUID,
  message_id TEXT,
  conversation_id TEXT NOT NULL,
  property_customer_id UUID,
  sent_at TIMESTAMPTZ NOT NULL,
  star_name TEXT,
  star_room TEXT,
  star_text TEXT,
  star_in_candidates BOOLEAN NOT NULL DEFAULT false,
  candidate_count INTEGER NOT NULL DEFAULT 0,
  candidates JSONB NOT NULL DEFAULT '[]',
  star_text_facts JSONB,
  appeal_topics TEXT[],
  customer_wants JSONB,
  pool_ids TEXT[],
  pickup_batch_ids TEXT[],
  source TEXT NOT NULL DEFAULT 'live',
  facts_v INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_rec_snap_aix_log ON recommendation_snapshots(aix_usage_log_id) WHERE aix_usage_log_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_rec_snap_message ON recommendation_snapshots(message_id) WHERE message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_rec_snap_conv ON recommendation_snapshots(conversation_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_rec_snap_customer ON recommendation_snapshots(property_customer_id, sent_at DESC);
-- 2026-10-06 竹内さん「なおす」: 🌟が新着1件（single）か束の中の🌟（bundle）か・その時の束の候補（売上サポの行の id・★物件出し★グループに届いた行）。
--   束はグループに届いた画像を LINE の画面から転送するので送付の記録（candidates）に残らず、候補1件の🌟の多くが実は束だった（app/lib/star-bundle.ts）。
--   candidates の作り方は変えない（学習・監査の物差しを変えない）。列が無い間は書き手（insertRecommendationSnapshot）がこの2列を外して書く
ALTER TABLE recommendation_snapshots ADD COLUMN IF NOT EXISTS star_kind TEXT;
ALTER TABLE recommendation_snapshots ADD COLUMN IF NOT EXISTS bundle JSONB;

-- ── scoring_weights / scoring_learning_runs: 物件の点の重みの版と、週1回の学習の結果（2026-09-25追加）──
-- 竹内「自動的に学習されていく仕組みを作る。判定基準をより精度高くしていくために」。正解は「スタッフが選んで送った事実」。
-- scoring_weights: 札（理由コード）の点の上書き（weights＝{札: 点}・無い札はコードの定数）。status は proposed / active / retired / rejected。
--   active は1つだけ（無ければコードの定数のまま）。前の版へは retired を active に戻す（version 0＝コードの定数）。
-- scoring_learning_runs: 毎週の測り（今の点での順位・特徴ごとの選ばれ方・条件の種類ごと）・提案・確かめ用での前後・自動で入れたか。
--   書き手: /api/cron/scoring-learning（毎週月曜 JST 5:10・決定論・LLM なし）と scripts/scoring-learning.ts
CREATE TABLE IF NOT EXISTS scoring_weights (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','active','retired','rejected')),
  weights JSONB NOT NULL DEFAULT '{}',
  base_version INTEGER,
  source TEXT NOT NULL DEFAULT 'learning',
  run_id BIGINT,
  note TEXT,
  activated_at TIMESTAMPTZ,
  retired_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_scoring_weights_active ON scoring_weights((status)) WHERE status = 'active';
CREATE TABLE IF NOT EXISTS scoring_learning_runs (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  dry BOOLEAN NOT NULL DEFAULT false,
  data_until TIMESTAMPTZ,
  days INTEGER,
  episodes_total INTEGER,
  train_n INTEGER,
  holdout_n INTEGER,
  counts JSONB,
  active_version INTEGER,
  metrics JSONB,
  feature_stats JSONB,
  segment_stats JSONB,
  code_stats JSONB,
  proposal JSONB,
  holdout_base JSONB,
  holdout_proposed JSONB,
  improved BOOLEAN NOT NULL DEFAULT false,
  decision TEXT,
  proposed_version INTEGER,
  auto_applied BOOLEAN NOT NULL DEFAULT false,
  auto_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_scoring_learning_runs_created ON scoring_learning_runs(created_at DESC);

-- ── scoring_pref_weights / scoring_pref_learning_runs / scoring_pref_reads: お客様ごとのこだわりの倍率の表と、毎週の学習の結果（2026-09-29追加）──
-- 竹内「（お客様ごとの採点の倍率を毎週の学習に）組み込む」「DeepSeek で分析できるかな？ 物件検索ブレイン（DeepSeek）の部分が分析する形」
-- scoring_pref_weights: 条件の種類 × こだわりの強さ → 倍率の表（weights＝{家族:{strong:1.25, stated:1.0}}・app/lib/customer-pref-weights.ts）。
--   status は proposed / active / retired / rejected。active は1つだけ（無ければ倍率なし＝今まで通りの点）。前の版へは retired を active に戻す（version 0＝表なし）。
-- scoring_pref_learning_runs: 毎週の測り（確かめ用の前後・帯・通す／保留の変化）・前の表・後の表・DeepSeek の読み（強さ・訴求・仮説）・週のまとめ（10行・グループには送らない）。
--   書き手: /api/cron/scoring-pref-learning（毎週日曜 20:40 UTC＝月曜 JST 5:40）と app/lib/customer-pref-learning-server.ts
-- scoring_pref_reads: DeepSeek が読んだ物（kind=customer/appeal/hypothesis・key＝お客様の鍵／回の id・input_hash＝渡した文のハッシュ）。同じ材料は二度読まない
CREATE TABLE IF NOT EXISTS scoring_pref_weights (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','active','retired','rejected')),
  weights JSONB NOT NULL DEFAULT '{}',
  base_version INTEGER,
  source TEXT NOT NULL DEFAULT 'learning',
  run_id BIGINT,
  note TEXT,
  backtest JSONB,
  activated_at TIMESTAMPTZ,
  retired_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_scoring_pref_weights_active ON scoring_pref_weights((status)) WHERE status = 'active';
CREATE TABLE IF NOT EXISTS scoring_pref_learning_runs (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  dry BOOLEAN NOT NULL DEFAULT false,
  data_until TIMESTAMPTZ,
  days INTEGER,
  episodes_total INTEGER,
  train_n INTEGER,
  holdout_n INTEGER,
  counts JSONB,
  active_version INTEGER,
  base JSONB,
  weighted JSONB,
  gain NUMERIC,
  bands JSONB,
  verdict_flips JSONB,
  learned JSONB,
  by_customer JSONB,
  decision TEXT,
  improved BOOLEAN NOT NULL DEFAULT false,
  applied BOOLEAN NOT NULL DEFAULT false,
  applied_version INTEGER,
  apply_reason TEXT,
  table_before JSONB,
  table_after JSONB,
  strength_compare JSONB,
  llm_backtest JSONB,
  llm JSONB,
  weekly_summary TEXT,
  weekly_summary_source TEXT,
  duration_ms INTEGER
);
CREATE INDEX IF NOT EXISTS idx_scoring_pref_learning_runs_created ON scoring_pref_learning_runs(created_at DESC);
CREATE TABLE IF NOT EXISTS scoring_pref_reads (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at TIMESTAMPTZ,
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  input_hash TEXT,
  result JSONB,
  ok BOOLEAN NOT NULL DEFAULT false,
  model TEXT,
  cost_usd NUMERIC,
  conversation_id TEXT,
  UNIQUE (kind, key)
);

-- ── property_brain_judgments: 物件検索ブレインの判定記録（2026-09-23追加）──
-- 拡張のブレインモードが /api/property-brain/judge に送った物件1件ごとの pass/hold/drop・点数・理由コード・
-- 読んだ事実（facts）と説明文（summary_text）。影の運用の間に「外す候補をスタッフが実際に送ったか」（誤削除）を
-- sent_properties と物件名＋URLで結んで数える材料。説明文はここに初めて保存される（今まで DB に無かった）。
CREATE TABLE IF NOT EXISTS property_brain_judgments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_customer_id UUID REFERENCES property_customers(id) ON DELETE SET NULL,
  site TEXT,
  batch_key TEXT,
  rank INTEGER,
  property_name TEXT,
  property_url TEXT,
  verdict TEXT NOT NULL CHECK (verdict IN ('pass','hold','drop')),
  score INTEGER,
  reason_codes TEXT[] DEFAULT '{}',
  facts JSONB,
  summary_text TEXT,
  profile_snapshot JSONB,
  ad_yen INTEGER,
  profit_yen INTEGER,
  apply_drop BOOLEAN DEFAULT false,
  staff_mode BOOLEAN DEFAULT false,
  image_used BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_pbj_customer_id ON property_brain_judgments(property_customer_id);
CREATE INDEX IF NOT EXISTS idx_pbj_created_at ON property_brain_judgments(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pbj_verdict ON property_brain_judgments(verdict);

-- aix_transition_stats: 成約会話のAIXボタン遷移カウント（2026-08-27追加）
-- analyze-closed-conversation.ts が成約時に increment_aix_transition() で自動upsert
-- brain-core.ts が動的に読み込み（AIX_NEXT_ACTION_MAP ハードコードの代替）
CREATE TABLE IF NOT EXISTS aix_transition_stats (
  from_aix_type TEXT NOT NULL,
  to_aix_type TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  last_updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (from_aix_type, to_aix_type)
);

CREATE OR REPLACE FUNCTION increment_aix_transition(p_from TEXT, p_to TEXT)
RETURNS void AS $$
BEGIN
  INSERT INTO aix_transition_stats (from_aix_type, to_aix_type, count, last_updated_at)
  VALUES (p_from, p_to, 1, now())
  ON CONFLICT (from_aix_type, to_aix_type)
  DO UPDATE SET count = aix_transition_stats.count + 1, last_updated_at = now();
END;
$$ LANGUAGE plpgsql;

-- ── analyze-aix-templates: AIX橋渡し文バックフィル（2026-08-28追加）──
-- aix_generate_log.example_backfilled_at: /api/analyze-aix-templates が該当ログを
-- ai_reply_examples（entry_source='aix_action' の AIX専用実例バケット）へ
-- バックフィル処理した時刻。NULL = 未処理（処理対象）。
-- INSERT失敗時は更新されず次回実行で再試行される（フェイルオープン・analyze-applying と同設計）。
ALTER TABLE aix_generate_log ADD COLUMN IF NOT EXISTS example_backfilled_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_aix_generate_log_backfill
  ON aix_generate_log(generated_at DESC) WHERE example_backfilled_at IS NULL AND status = 'used';

-- ── match_aix_reply_examples: AIX実例のpgvector類似検索RPC（2026-08-28追加）──
-- match_reply_examples は entry_source='line_reply' がハードコードされており AIX実例が
-- 永遠にヒットしないため、AIX専用の別RPCとして新設。
-- （match_reply_examples は generate-reply が使用中のため変更禁止）
-- filter_action: 同一 aix_action の実例に similarity +0.05 ブースト（同アクション優先）
-- 2026-08-28: entry_source を IN ('aix_template','aix_action') に拡張。
--   'aix_template' = template_selection_logs.final_sent_text 由来の【AIX】テンプレート続き文
--   （AIX本文の後にスタッフが実際に送ったテンプレート実例 — aix-template-generate の本命実例）
--   'aix_action'   = aix_generate_log 由来のAIX橋渡し文（property_send 等の会話的AIX本文）
-- 2026-08-29: 'aix_property' を追加（aix_usage_logs 由来のAIX物件本文実績 —
--   property_send / property_recommendation の実送信文。analyze-aix-property がバックフィル）
-- 2026-08-29: outcome_status を返却列に追加（成約実例のスコアブーストに使用）。
--   RETURNS TABLE の変更は CREATE OR REPLACE では不可のため DROP → CREATE で再作成する。

-- ai_reply_examples.outcome_status: 会話の最終成果（closed_won/applied/viewing/none）
-- calc-aix-attribution 週次バックフィルで更新。成約実例を RAG few-shot の上位に出すために使用
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS outcome_status text;
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS outcome_evaluated_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_ai_reply_examples_outcome ON ai_reply_examples(outcome_status) WHERE outcome_status IS NOT NULL;

-- ai_reply_examples.reply_context_snapshot（2026-09-09 Fable5 往復文脈）:
--   送信時点の conversations.ai_draft_check.tpo_debug（substance / turnPair / finalCheckCodes 等）のスナップショット。
--   行単位で「TPO×実質×編集率」の相関を追う（集計例:
--   SELECT reply_context_snapshot->'turnPair'->>'ruleId', COUNT(*), AVG(was_ai_modified::int) FROM ai_reply_examples WHERE reply_context_snapshot IS NOT NULL GROUP BY 1）
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS reply_context_snapshot JSONB;
CREATE INDEX IF NOT EXISTS idx_are_ctx_rule ON ai_reply_examples ((reply_context_snapshot->'turnPair'->>'ruleId'));
CREATE INDEX IF NOT EXISTS idx_are_ctx_has ON ai_reply_examples (((reply_context_snapshot->'substance'->>'has')::boolean)) WHERE reply_context_snapshot IS NOT NULL;
-- 2026-09-09 Fable5 みく事例: 姿勢（締め種別）の下書き→送信 遷移行列用（stance_draft / stance_sent_lite は JSONB 内・新カラム不要）
--   SELECT reply_context_snapshot->'stance_draft'->>'closer_kind', reply_context_snapshot->'stance_sent_lite'->>'closer_kind', reply_context_snapshot->'turnPair'->>'ruleId', COUNT(*), AVG(was_ai_modified::int)
--   FROM ai_reply_examples WHERE reply_context_snapshot ? 'stance_draft' AND created_at >= now() - interval '14 days' GROUP BY 1,2,3 ORDER BY 4 DESC
CREATE INDEX IF NOT EXISTS idx_are_ctx_closer ON ai_reply_examples ((reply_context_snapshot->'stance_draft'->>'closer_kind')) WHERE reply_context_snapshot IS NOT NULL;

-- ※ 2026-10-17: 本番の戻り値はこの形のまま → CREATE OR REPLACE だけ（DROP を外した）
CREATE OR REPLACE FUNCTION match_aix_reply_examples(
  query_embedding vector,
  match_count integer,
  filter_action text DEFAULT NULL
)
RETURNS TABLE(
  id uuid,
  customer_message text,
  sent_reply text,
  conversation_state text,
  is_starred boolean,
  reply_angle text,
  aix_action text,
  outcome_status text,
  similarity double precision
)
LANGUAGE sql
STABLE
AS $func$
  -- 2026-11-18 作業員H: HNSW＋iterative_scan（ivfflat.probes=100 の全読みをやめた・scripts/sql/rag-index-1118.sql）
  WITH cand AS MATERIALIZED (
    SELECT ae.id, ae.customer_message, ae.sent_reply, ae.conversation_state, ae.is_starred, ae.reply_angle, ae.aix_action, ae.outcome_status,
           (ae.embedding <=> query_embedding) AS d
    FROM ai_reply_examples ae
    WHERE ae.entry_source IN ('aix_template', 'aix_action', 'aix_property') AND ae.embedding IS NOT NULL
    ORDER BY ae.embedding <=> query_embedding
    LIMIT match_count
  )
  SELECT id, customer_message, sent_reply, conversation_state, is_starred, reply_angle, aix_action, outcome_status,
         CASE WHEN filter_action IS NOT NULL AND aix_action = filter_action THEN (1 - d)::float + 0.05 ELSE (1 - d)::float END AS similarity
  FROM cand ORDER BY d
$func$;

-- ── ai_reply_examples.entry_source の取りうる値（2026-08-29時点の台帳）──
-- 'line_reply'   … 通常LINE返信の実例（save-reply-example が記録・generate-reply が参照）
-- 'aix_action'   … AIX本文の橋渡し文実績（aix_generate_log 由来・旧 analyze-aix-templates がバックフィル）
-- 'aix_template' … 【AIX】テンプレート続き文の実績（template_selection_logs.final_sent_text 由来・
--                  analyze-aix-templates がバックフィル。
--                  aix-template-generate「✨この会話に合った文を生成」の本命実例バケット）
-- 'aix_property' … AIX物件本文の実送信実績（aix_usage_logs.generated_text 由来・
--                  analyze-aix-property がバックフィル。property_send / property_recommendation の
--                  訴求品質向上用実例バケット — aix/action が直接クエリで参照）
-- 'aix_adapt'    … 「会話を合わせる」（conversation_match）で実送信された文の実績
--                  （aix_usage_logs.conversation_match=true 由来・analyze-aix-adapt がバックフィル）
-- 'rejected_example' … 誤りを含むので手本に使わない行（2026-09-26〜・conversation_state も 'rejected_example'）。
--                  conversation_state だけだと ①match_aix_reply_examples（conversation_state を見ない）に残る
--                  ②上の「entry_source='line_reply' かつ LINE返信ステート以外 → aix_action」の UPDATE で AIX 側に移る ので両方変える。
--                  例: 保証会社の種類を取り違えた 3b6c5662・9dae55b5・9d777f08（DELETE しない・元は line_reply/proposing・aix_action/property_check_result_available）

-- ── analyze-aix-property: AIX物件本文バックフィルの冪等ガード（2026-08-29追加）──
-- aix_usage_logs.property_example_backfilled_at: /api/analyze-aix-property が該当ログを
-- ai_reply_examples（entry_source='aix_property'）へバックフィル処理した時刻。
-- NULL = 未処理（処理対象）。INSERT失敗時は更新されず次回実行で再試行される（フェイルオープン）。
ALTER TABLE aix_usage_logs
  ADD COLUMN IF NOT EXISTS property_example_backfilled_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_aix_usage_prop_backfill
  ON aix_usage_logs(created_at DESC)
  WHERE property_example_backfilled_at IS NULL
    AND aix_type IN ('property_send','property_recommendation');

-- ── analyze-aix-adapt: 「会話を合わせる」送信実例の学習（2026-08-29追加）──
-- aix_usage_logs.conversation_match: 送信文が「会話を合わせる」（conversation_match）生成だったか。
--   AixModal（lastGenConvMatchRef）→ page.tsx onAfterSend → /api/log-aix-usage 経由で記録される。
-- aix_usage_logs.adapt_example_backfilled_at: /api/analyze-aix-adapt が該当ログを
--   ai_reply_examples（entry_source='aix_adapt'）へバックフィル処理した時刻。
--   NULL = 未処理（処理対象）。INSERT失敗時は更新されず次回実行で再試行される（フェイルオープン）。
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS conversation_match BOOLEAN;
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS adapt_example_backfilled_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_aix_usage_adapt_backfill
  ON aix_usage_logs(created_at DESC)
  WHERE adapt_example_backfilled_at IS NULL
    AND conversation_match = true;

-- ── analyze-aix-templates: テンプレート実績バックフィルの冪等ガード（2026-08-28追加）──
-- template_selection_logs.example_backfilled_at: /api/analyze-aix-templates が該当ログを
-- ai_reply_examples（entry_source='aix_template'）へバックフィル処理した時刻。
-- NULL = 未処理（処理対象）。INSERT失敗時は更新されず次回実行で再試行される（フェイルオープン）。
ALTER TABLE template_selection_logs
  ADD COLUMN IF NOT EXISTS example_backfilled_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_tsl_backfill
  ON template_selection_logs(created_at DESC)
  WHERE example_backfilled_at IS NULL AND aix_action_type IS NOT NULL;

-- ── 成約アウトカム還流: outcome_status バックフィル用RPC（2026-08-29追加）──
-- calc-aix-attribution が週次で呼び出し、対応会話が p_statuses のいずれかに到達した
-- AIX系実例（p_sources）に p_outcome を付与する。呼び出し側が
-- viewing → applied → closed_won の順に呼ぶことで上位成果が下位を上書きする設計。
CREATE OR REPLACE FUNCTION backfill_outcome_status(
  p_statuses text[],
  p_outcome text,
  p_sources text[]
)
RETURNS void
LANGUAGE sql
AS $func$
  UPDATE ai_reply_examples e
  SET outcome_status = p_outcome,
      outcome_evaluated_at = now()
  FROM conversations c
  WHERE e.conversation_id = c.id
    AND c.status = ANY(p_statuses)
    AND e.entry_source = ANY(p_sources)
    AND e.outcome_status IS DISTINCT FROM p_outcome;
$func$;

-- ── M1: AIX物件確認結果の永続化（2026-08-30追加）──
-- 「物件確認した」AIXでスタッフが入力した「どの物件が・どういう状態だったか」を保存する。
-- 従来は aix_usage_logs.check_pattern（available/unavailable 等の代表1値）しか残らず、
-- 物件ごとの空き状況（3件中1件だけ空室 等）が捨てられていたため brain が把握できなかった。
-- property_names: 確認した物件名リスト（AixModal のOCR抽出名 or 手入力名。順序は prop_statuses と対応）
-- prop_statuses:  各物件の状態 "available"（空室あり）/"unavailable"（募集終了）/"vacating"（退去予定）/"alternative"（代替提案）
-- AixModal → page.tsx onAfterSend → /api/log-aix-usage 経由で記録され、
-- brain-core.ts が select して【物件別空き状況（確定事実）】ブロックとしてプロンプトに注入する。
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS property_names TEXT[];
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS prop_statuses TEXT[];

-- ── M2: AIX見積書同封の事実と費用情報の永続化（2026-08-30追加）──
-- 「物件確認した・物件あった」で御見積書を同封して送っても、その事実と費用情報が
-- どこにも残らず、以降の generate-reply / brain が「見積書はまだ送っていない」前提で文を作っていた。
-- estimate_sent:    このAIX送信で御見積書を同封したか（aix_type='estimate_sheet' 以外の同封も拾う）
-- prop_cost_notes:  見積書VisionOCRの費用メモ（"物件名 / 初期費用合計: 〇〇円 / 割引額: 〇〇円 / クリーニング費用: 〇〇円"）
-- /api/aix/action が返す estimate_sent / prop_cost_notes を
-- AixModal → page.tsx onAfterSend → /api/log-aix-usage が記録し、
-- brain-core.ts が【同封済み御見積書の費用情報】として、
-- generate-reply が estimatePromised（見積二重宣言の防止）としてそれぞれ参照する。
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS estimate_sent BOOLEAN;
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS prop_cost_notes TEXT[];

-- ── 改善3-c: スタッフ入力キーワードの永続化（2026-08-31追加）──
-- 「物件ピックアップ」時にスタッフが入力したフリーワードキーワード（例「審査通過する可能性がある」）を保存する。
-- aix/action の RAG 検索主軸として使用されるが、続き文（aix-template-generate）にも渡すことで
-- 橋渡し文の訴求軸をキーワードと揃えられる。
-- 値は aix/action → AixModal.onAfterSend → page.tsx log-aix-usage → DB の順で記録される。
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS send_keyword TEXT;

-- ── structure_types: 物件構造希望（鉄筋・鉄骨・木造等）（2026-09-01追加）──
-- 複数構造を「・」区切りで保存。page-script.js の STRUCTURE_MAP キーと一致させる
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS structure_types TEXT;

-- ── search_history: サイト別検索履歴（2026-09-05追加）──
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS search_history JSONB DEFAULT '{}';

-- ── ピンポイント/広域検索の最終実行日時（2026-09-05追加）──
-- popup.js の駅/地域モード別に「最後にいつ検索したか」を記録する
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS last_pinpoint_search_at TIMESTAMPTZ;
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS last_wide_search_at TIMESTAMPTZ;

-- ── 入居人数（2026-10-02 竹内さん「条件ヒアリングに入居人数を足す」）──
-- 条件ヒアリングのフォームの ⑨ご入居人数・お客様の発言（「二人入居」「大人2 子ども1」）から決定論で読む（app/lib/co-resident.ts occupantsFromText）。
-- 申込へのフォーマットの単独／同居あり（1＝単独・2以上＝同居あり・NULL＝分からない＝スタッフが選ぶ）に使う
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS occupants INTEGER;

-- ── viewing_history 待ち合わせ場所カラム（2026-09-02追加）──
-- meeting_place AIX送信後に log-aix-usage が upsert する。brain-core が viewingsText に注入する。
ALTER TABLE viewing_history ADD COLUMN IF NOT EXISTS property_name TEXT;
ALTER TABLE viewing_history ADD COLUMN IF NOT EXISTS property_address TEXT;

-- ── brain_decision_logs: ブレインの AIX 判断とスタッフが押した AIX の対（2026-09-12 統合設計 段2）──
-- brain-core analyzeAndSaveBrainMeta が suggested_* / decision_source / analysis_mode / analyzed_msg_ts / scene_evidence を書き、
-- generate-reply が body_block_code（ブレインは AIX なし・本文の断言は直せない食い違い）を書き、
-- cron/brain-aix-eval が actual_* / matched（次の判断または24時間までに最初に押された aix_usage_logs）を書き戻す。
ALTER TABLE brain_decision_logs ADD COLUMN IF NOT EXISTS suggested_check_pattern TEXT;
ALTER TABLE brain_decision_logs ADD COLUMN IF NOT EXISTS decision_source TEXT;
ALTER TABLE brain_decision_logs ADD COLUMN IF NOT EXISTS analysis_mode TEXT;
ALTER TABLE brain_decision_logs ADD COLUMN IF NOT EXISTS analyzed_msg_ts TIMESTAMPTZ;
ALTER TABLE brain_decision_logs ADD COLUMN IF NOT EXISTS scene_evidence TEXT;
ALTER TABLE brain_decision_logs ADD COLUMN IF NOT EXISTS body_block_code TEXT;
ALTER TABLE brain_decision_logs ADD COLUMN IF NOT EXISTS actual_aix_type TEXT;
ALTER TABLE brain_decision_logs ADD COLUMN IF NOT EXISTS actual_check_pattern TEXT;
ALTER TABLE brain_decision_logs ADD COLUMN IF NOT EXISTS actual_at TIMESTAMPTZ;
ALTER TABLE brain_decision_logs ADD COLUMN IF NOT EXISTS matched BOOLEAN;
-- 2026-09-13 2層ブレイン: 毎回の分析（今回の発言の層）の要点。戦略の分析（整理）が「前回の戦略以降の分析」をまとめる材料にする
ALTER TABLE brain_decision_logs ADD COLUMN IF NOT EXISTS digest JSONB;

-- ── conversations.brain_strategy: 2層ブレインの「会話全体の戦略」の層（2026-09-13）──
-- 戦略の分析（全体分析の作り直し・整理）が書き、毎回の分析はこれを前提（JSON）に今回の発言だけを判断して suggested_aix_meta に合成する。
-- 中身: closing_strategy / winning_pattern / next_steps / human_type_label / repeated_concern / future_timeline / checkpoint_stage /
--       purchase_signal_level / strategy_msg_ts（見たお客様発言の時刻）/ strategy_analyzed_at / strategy_count / source
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS brain_strategy JSONB;

-- ── brain_aix_feedback: ブレインの AIX 判断の一致率と「代わりに押された AIX」（2026-09-12 統合設計 段2）──
-- trigger_action_rules は使わない（trigger_rule_category が既定で keyword_rule に分類し、
-- ブレインの信号・aix-shadow-eval・learn-trigger-rules に n-gram キーワードとして混ざるため）。
-- kind: action（ブレインの action 別）/ action_cp（action|check_pattern 別）/ decision_source（判断の出どころ別）/ scene_staff（場面ごとにスタッフが押した AIX）
CREATE TABLE IF NOT EXISTS brain_aix_feedback (
  key TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  action TEXT,
  check_pattern TEXT,
  scene TEXT,
  decision_source TEXT,
  n INTEGER NOT NULL DEFAULT 0,
  matched INTEGER NOT NULL DEFAULT 0,
  alt_top JSONB,
  window_days INTEGER,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- pressed: 窓の中でスタッフが何かの AIX を押した判断の数（一致率の分母・押されずテキストで返した判断は含めない）
ALTER TABLE brain_aix_feedback ADD COLUMN IF NOT EXISTS pressed INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_brain_aix_feedback_kind ON brain_aix_feedback(kind);

-- ── aix_action_items: 売上番長グループの「AIX要対応」一覧（2026-09-12 竹内方針）──
-- ブレインが AIX 必要と判断した会話を1会話1件の pending で持ち、スタッフが AIX を送ったら done（一覧で✅）。
-- 登録・1件通知は brain-core runBrainAndNotify、完了は log-aix-usage、定時一覧は cron/announce-aix-actions
CREATE TABLE IF NOT EXISTS aix_action_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id TEXT NOT NULL,
  customer_name TEXT,
  action TEXT NOT NULL,
  check_pattern TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'dismissed')),
  brain_analyzed_msg_ts TIMESTAMPTZ,
  notified_at TIMESTAMPTZ,
  done_at TIMESTAMPTZ,
  done_aix_type TEXT,
  done_matched BOOLEAN,
  dismissed_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- conversations.id は TEXT（初版で UUID にしていたため揃える）
ALTER TABLE aix_action_items ALTER COLUMN conversation_id TYPE TEXT USING conversation_id::text;
-- 1会話1件の pending の一意の索引は 2026-10-08 に main／morning の2つに分けた（下の resolution_note の後）
CREATE INDEX IF NOT EXISTS aix_action_items_status_done_at ON aix_action_items (status, done_at);
ALTER TABLE aix_action_items DISABLE ROW LEVEL SECURITY;
-- 2026-09-27 竹内「その方向でおねがい」: 返信の本文で済ませた（done_by='staff_text'）／AIX を送った（'aix'）を分ける。
--   resolution_note = 片付けの根拠（本文で済んだ文・ブレインが取り下げた理由 brain_customer_paused の保留の型と判断の出どころ）
ALTER TABLE aix_action_items ADD COLUMN IF NOT EXISTS done_by TEXT;
ALTER TABLE aix_action_items ADD COLUMN IF NOT EXISTS resolution_note TEXT;
-- 2026-10-08 竹内さん「（内覧当日の朝の挨拶は別の AIX要対応が残っていても）立てる」: 朝の挨拶の行（resolution_note が rule:viewing_morning_greeting で始まる）は
--   ブレインの依頼の行と別に並べる。1会話1件はブレインの行どうし・朝の挨拶の行どうしで別々に守る（旧の aix_action_items_one_pending を2つに分ける）
CREATE UNIQUE INDEX IF NOT EXISTS aix_action_items_one_pending_main ON aix_action_items (conversation_id) WHERE status = 'pending' AND COALESCE(resolution_note, '') NOT LIKE 'rule:viewing_morning_greeting%';
CREATE UNIQUE INDEX IF NOT EXISTS aix_action_items_one_pending_morning ON aix_action_items (conversation_id) WHERE status = 'pending' AND resolution_note LIKE 'rule:viewing_morning_greeting%';
DROP INDEX IF EXISTS aix_action_items_one_pending;

-- ── RAG の厳密化（2026-09-13 RAG 監査）──
-- ivfflat.probes=1（既定）＋索引後の WHERE で近い行を取りこぼしていた（例文検索は厳密上位8件と0〜4件しか重ならない→修正後 8/8）。
-- 対象は小さい表（最大約1万行・約75ms）なので probes を lists 以上にして全区画を調べる＝常に厳密な結果。
-- ※ CREATE OR REPLACE FUNCTION は関数の SET を消すので、必ず全ての match_* 定義より後ろに置く。
-- ※ ivfflat.probes は vector 拡張の読み込み後に定義される設定なので、先に vector の演算を1回実行する（無いと permission denied）
SELECT '[1,0]'::vector <=> '[0,1]'::vector;
-- セーブデータ検索: 引数 uuid と列 text の比較で毎回 ERROR 42883 になっていた。定義が migrate-schema に無かったので追加（ブレインからは呼ばない・古い版は G6 のため）
CREATE OR REPLACE FUNCTION match_conversation_checkpoints(conversation_id_param uuid, query_embedding vector, match_count integer DEFAULT 3, min_similarity double precision DEFAULT 0.3)
 RETURNS TABLE(id uuid, checkpoint_index integer, summary text, key_facts jsonb, conversation_stage text, similarity double precision)
 LANGUAGE plpgsql
AS $$
BEGIN
  RETURN QUERY
  SELECT cc.id, cc.checkpoint_index, cc.summary, cc.key_facts, cc.conversation_stage,
    (1 - (cc.embedding <=> query_embedding))::double precision AS similarity
  FROM conversation_checkpoints cc
  WHERE cc.conversation_id = conversation_id_param::text
    AND cc.embedding IS NOT NULL
    AND 1 - (cc.embedding <=> query_embedding) >= min_similarity
  ORDER BY cc.embedding <=> query_embedding
  LIMIT match_count;
END;
$$;
-- 2026-10-18 竹内さん OK（知識の検索の時間切れ・設計知見 c60a5e07）: 1536次元の float 埋め込み（6KB）は TOAST に出て、冷えると全件比較が
--   約4,000ページの乱読みで 9.8秒（8秒で時間切れ）。halfvec(1536)（3KB）の写しを STORAGE MAIN で行の中に持ち、関数は写しで比べる
--   （未埋めの行は float に戻る＝COALESCE）。本番の5問で上位100件の重なり 100/100＝順位は変わらない。厳密な全件比較のまま（HNSW にはしない）。
--   列・トリガーは関数より前（LANGUAGE sql は作る時に列を確かめる）。埋め戻しは1晩500行まで（全部は scripts/halfvec-migration.sql を親が流す）。
--   戻す: scripts/halfvec-migration.sql の「戻す」節（関数を float だけに戻す・列は残してよい）
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS embedding_h halfvec(1536);
ALTER TABLE ai_reply_knowledge ALTER COLUMN embedding_h SET STORAGE MAIN;
CREATE OR REPLACE FUNCTION ai_reply_knowledge_fill_embedding_h() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.embedding_h := CASE WHEN NEW.embedding IS NULL THEN NULL ELSE NEW.embedding::halfvec(1536) END;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER trg_ai_reply_knowledge_embedding_h BEFORE INSERT OR UPDATE OF embedding ON ai_reply_knowledge
  FOR EACH ROW EXECUTE FUNCTION ai_reply_knowledge_fill_embedding_h();
UPDATE ai_reply_knowledge SET embedding_h = embedding::halfvec(1536)
  WHERE id IN (SELECT id FROM ai_reply_knowledge WHERE embedding_h IS NULL AND embedding IS NOT NULL LIMIT 500);
-- match_reply_knowledge 正本（2026-09-13 改善5）: boost_state 一致を「必ず先頭」から距離への 0.03 の加点へ
--   （本番の問い24件で類似度上位30件との重なり 平均約9 → 約27）。source を返す（成約分析 closed_won_analysis の仮説上限の免除に使う）
--   2026-10-17: 本番の戻り値はこの形のまま → CREATE OR REPLACE だけ（DROP を外した・間に止まっても消えない。SET は下の DO ブロックが付け直す）
-- 2026-11-18 作業員H: 並びの式（COALESCE − boost）では索引が使えず毎回全行（表＋TOAST 約220MB）を読んでいた
--   → embedding_h（halfvec）の HNSW で候補（match_count×5）を取り、その中で boost を当てて並べ直す（引数・戻り値は同じ）。embedding_h が無い行は上で埋める
CREATE INDEX IF NOT EXISTS ai_reply_knowledge_embedding_h_hnsw ON ai_reply_knowledge USING hnsw (embedding_h halfvec_cosine_ops);
CREATE OR REPLACE FUNCTION match_reply_knowledge(query_embedding vector, match_count integer, min_importance integer DEFAULT 7, boost_state text DEFAULT NULL)
RETURNS TABLE(id uuid, title text, content text, category text, conversation_state text, importance integer, similarity double precision, hypothesis_status text, created_at timestamptz, source text)
LANGUAGE sql STABLE AS $$
  WITH cand AS MATERIALIZED (
    SELECT ak.id, (ak.embedding_h <=> query_embedding::halfvec(1536)) AS d
    FROM ai_reply_knowledge ak
    WHERE ak.embedding_h IS NOT NULL AND ak.importance >= min_importance
      AND COALESCE(ak.hypothesis_status, 'hypothesis') != 'rejected'
    ORDER BY ak.embedding_h <=> query_embedding::halfvec(1536)
    LIMIT GREATEST(match_count, 1) * 5
  )
  SELECT ak.id, ak.title, ak.content, ak.category, ak.conversation_state, ak.importance,
         (1 - c.d)::float AS similarity, ak.hypothesis_status, ak.created_at, ak.source
  FROM cand c JOIN ai_reply_knowledge ak ON ak.id = c.id
  ORDER BY c.d - CASE WHEN boost_state IS NOT NULL AND ak.conversation_state = boost_state THEN 0.03 ELSE 0 END
  LIMIT match_count
$$;
GRANT EXECUTE ON FUNCTION match_reply_knowledge(vector, integer, integer, text) TO anon, authenticated, service_role;
-- ※ 2026-10-08 RAG 調査: 上の SELECT と ALTER は exec_sql の別の呼び出し＝別の接続になり、vector が読み込まれていない接続で
--   ALTER が permission denied で失敗→毎晩の cron の CREATE OR REPLACE で SET が消えたまま（9/13 以降に近似の検索へ戻っていた）。
--   vector の読み込みと ALTER を1つの DO ブロック（1回の呼び出し）にまとめる。確かめ: select proname, proconfig from pg_proc where proname like 'match_%';
DO $$ BEGIN
  PERFORM '[1,0]'::vector <=> '[0,1]'::vector;
  -- 2026-11-18 作業員H: match_reply_knowledge・match_reply_examples・match_aix_reply_examples は HNSW → probes でなく hnsw.ef_search・iterative_scan を付ける
  --   （定義の SET hnsw.* は vector が読み込まれていない接続の CREATE で permission denied になるため、ここで ALTER する）・match_winning_patterns は索引なし＝付けない
  EXECUTE 'ALTER FUNCTION match_reply_knowledge(vector, integer, integer, text) SET hnsw.ef_search = 100';
  EXECUTE 'ALTER FUNCTION match_reply_knowledge(vector, integer, integer, text) SET hnsw.iterative_scan = relaxed_order';
  EXECUTE 'ALTER FUNCTION match_reply_examples(vector, integer, text[]) SET hnsw.ef_search = 100';
  EXECUTE 'ALTER FUNCTION match_reply_examples(vector, integer, text[]) SET hnsw.iterative_scan = relaxed_order';
  EXECUTE 'ALTER FUNCTION match_aix_reply_examples(vector, integer, text) SET hnsw.ef_search = 100';
  EXECUTE 'ALTER FUNCTION match_aix_reply_examples(vector, integer, text) SET hnsw.iterative_scan = relaxed_order';
  -- 2026-11-20 作業員H: 手本の2つは計画が表の全部読み（Seq Scan・ベクトルの TOAST の読みを見積もりに入れない）を選んでいた → この2つの関数だけ
  --   seqscan・bitmapscan を止める（状態が多い時は部分の HNSW・少ない時は状態の btree の厳密な検索を計画が選ぶ・本番に近い問いで 2.5〜2.9秒 → 1〜41ms・厳密との重なり 24/24・14.6/15）
  EXECUTE 'ALTER FUNCTION match_reply_examples(vector, integer, text[]) SET enable_seqscan = off';
  EXECUTE 'ALTER FUNCTION match_reply_examples(vector, integer, text[]) SET enable_bitmapscan = off';
  EXECUTE 'ALTER FUNCTION match_aix_reply_examples(vector, integer, text) SET enable_seqscan = off';
  EXECUTE 'ALTER FUNCTION match_aix_reply_examples(vector, integer, text) SET enable_bitmapscan = off';
  EXECUTE 'ALTER FUNCTION match_design_thinking(vector, integer, text) SET ivfflat.probes = 100';
  EXECUTE 'ALTER FUNCTION match_conversation_checkpoints(uuid, vector, integer, double precision) SET ivfflat.probes = 100';
END $$;

-- ── sent_facts: こちらが送ったこと・約束したことの送信時の記録（2026-09-14 竹内「自分が送った内容を記憶して次の解析に引き継ぐ」）──
-- 送った時に1回だけ書く（AIX: log-aix-usage／手打ち: send-line-message）。行動台帳（action-ledger buildActionLedger）が
-- 本文の読み直しより優先する一次証拠。メッセージの取得範囲より古い送信も台帳に入る。
-- kind は LedgerKind（estimate_sent / estimate_declared / meeting_place_sent / pickup_declared 等）、status は done / promised。
-- detail: appointment {dateMD,time,place}・propertyNames・estimateFor・checkPattern・object
CREATE TABLE IF NOT EXISTS sent_facts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sent_at TIMESTAMPTZ NOT NULL,
  line_message_id TEXT,
  origin TEXT NOT NULL,
  aix_type TEXT,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  evidence TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS sent_facts_uniq ON sent_facts(conversation_id, sent_at, origin, kind);
CREATE INDEX IF NOT EXISTS idx_sent_facts_conversation ON sent_facts(conversation_id, sent_at DESC);

-- viewing_history.status に lapsed（日付が過ぎたが実施は未確認・viewing-status-update が閉じる）を追加（2026-09-14）
--   done（ブレインは「対面済み」と扱う）と分ける。旧: 閉じる経路が無く「予定」24件中23件が日付を過ぎたまま残っていた
ALTER TABLE viewing_history DROP CONSTRAINT IF EXISTS viewing_history_status_check;
ALTER TABLE viewing_history ADD CONSTRAINT viewing_history_status_check CHECK (status = ANY (ARRAY['scheduled'::text, 'done'::text, 'cancelled'::text, 'rescheduled'::text, 'lapsed'::text]));

-- ── llm_usage_logs: Anthropic への全リクエストの使用量（2026-09-14 竹内「キャッシュはできているか・エラーで漏れ続けていないか」）──
-- 出口（instrumentation.ts → app/lib/llm-usage-recorder.ts が globalThis.fetch を包む）で応答の usage を1行ずつ書く。
-- 再試行・429/529/5xx・中断も1行（status / error_type）。route は Next のリクエストの経路、sys_head は system プロンプトの先頭80字
-- （同じ route に複数の呼び出しがあるため）。お客様の発言は保存しない。
CREATE TABLE IF NOT EXISTS llm_usage_logs (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  route TEXT,
  model TEXT,
  status INT,
  error_type TEXT,
  stream BOOLEAN,
  stop_reason TEXT,
  input_uncached INT DEFAULT 0,
  cache_read INT DEFAULT 0,
  cache_write INT DEFAULT 0,
  cache_write_5m INT DEFAULT 0,
  cache_write_1h INT DEFAULT 0,
  output_tokens INT DEFAULT 0,
  thinking_tokens INT DEFAULT 0,
  max_tokens INT,
  thinking_mode TEXT,
  cache_breakpoints INT DEFAULT 0,
  sys_key TEXT,
  sys_head TEXT,
  duration_ms INT,
  request_id TEXT,
  env TEXT,
  action TEXT,
  conversation_id TEXT,
  sys_key_full TEXT
);
CREATE INDEX IF NOT EXISTS idx_llm_usage_logs_created ON llm_usage_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_llm_usage_logs_route ON llm_usage_logs(route, created_at DESC);
-- 2026-09-17 竹内（AIX キャッシュ点検）: sys_key は system 先頭400字のハッシュなので、AIX の共通 prefix を最初のブロックに分けると
--   「会話を合わせる」系 11 経路が1つの sys_key に潰れる。呼び出し側が headers（x-sumora-llm-action / x-sumora-llm-conversation）で付けた印を
--   出口（llm-usage-recorder）が action / conversation_id に残す。sys_key_full は system 全ブロック結合の全文ハッシュ（プロンプト変更の検出用）
ALTER TABLE llm_usage_logs ADD COLUMN IF NOT EXISTS action TEXT;
ALTER TABLE llm_usage_logs ADD COLUMN IF NOT EXISTS conversation_id TEXT;
ALTER TABLE llm_usage_logs ADD COLUMN IF NOT EXISTS sys_key_full TEXT;
CREATE INDEX IF NOT EXISTS idx_llm_usage_logs_action ON llm_usage_logs(action, created_at DESC);
-- 2026-09-24 brain-warm（brain-sweep の温め）: 「最後のブレイン呼び出し」を sys_key_full 一致で読む（5分毎）。全行スキャンにしないための索引
-- 2026-10-18: 本番には作れていない（sys_key_full が最大約9万バイト＞btree の上限 8191 → 毎晩「index row requires 89696 bytes」で失敗・
--   その度に llm_usage_logs 全体を読んでいた）。毎晩の文から外す。要るなら長さの制限が無い hash 索引を手で（CONCURRENTLY は exec_sql では流せない）:
--   CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_llm_usage_logs_sys_key_full_hash ON llm_usage_logs USING hash (sys_key_full);

-- 日次の集計（JST の日付）。input_equiv = 入力単価に換算したトークン（読み0.1・5分書き1.25・1時間書き2・出力5）
-- est_usd は目安: 入力単価（1M トークンあたり）Haiku $1・Sonnet 5/5.5 $2・Opus 5 $5・Opus 5.5 $4 で計算（2026-09-29 公式に直した・下の注記）
-- 2026-10-21 RLS ②: security_invoker（見る人の権限）。無いと持ち主 postgres の権限で llm_usage_logs（サーバーだけの表・RLS あり）を読む＝公開キーでも中身（sys_head 等）が見えてしまう。サーバーは service_role なので変わらない
CREATE OR REPLACE VIEW llm_usage_daily WITH (security_invoker = true) AS
SELECT
  (created_at AT TIME ZONE 'Asia/Tokyo')::date AS day_jst,
  model, route, sys_key, MIN(sys_head) AS sys_head,
  COUNT(*) AS calls,
  COUNT(*) FILTER (WHERE status IS DISTINCT FROM 200) AS errors,
  COUNT(*) FILTER (WHERE cache_read > 0) AS cache_hits,
  SUM(input_uncached) AS uncached, SUM(cache_read) AS cache_read,
  SUM(cache_write_5m) AS write_5m, SUM(cache_write_1h) AS write_1h,
  SUM(output_tokens) AS output_tokens, SUM(thinking_tokens) AS thinking_tokens,
  SUM(input_uncached + cache_read * 0.1 + cache_write_5m * 1.25 + cache_write_1h * 2.0
      + GREATEST(cache_write - cache_write_5m - cache_write_1h, 0) * 1.25 + output_tokens * 5.0) AS input_equiv,
  -- 2026-11-07 作業員8（統括役・竹内さんの確認の後に当てる）: DeepSeek・Jev の行に Claude（Sonnet）の単価を掛けていた（ELSE 2.0）＝試験の費用が約4倍に出ていた
  --   （11/06 の script: の DeepSeek: est_usd $100.64・表の単価 $24.56）。単価は app/lib/llm-price.ts の ALT_PRICES と同じ:
  --   DeepSeek pro 不一致 $0.66・一致 $0.022・出力 $1.98／flash $0.15・$0.003・$0.6（平日 UTC 01〜04・06〜10 時は2倍）／Jev 入力 $0.042・出力 0
  ROUND(SUM(CASE
      WHEN model ILIKE '%deepseek-v4-pro%' OR model ILIKE '%deepseek-pro%' THEN
        (COALESCE(input_uncached, 0) * 0.66 + COALESCE(cache_read, 0) * 0.022 + COALESCE(output_tokens, 0) * 1.98)
        * CASE WHEN EXTRACT(ISODOW FROM created_at AT TIME ZONE 'UTC') BETWEEN 1 AND 5
                AND (EXTRACT(HOUR FROM created_at AT TIME ZONE 'UTC') BETWEEN 1 AND 3 OR EXTRACT(HOUR FROM created_at AT TIME ZONE 'UTC') BETWEEN 6 AND 9) THEN 2 ELSE 1 END
      WHEN model ILIKE '%deepseek%' THEN
        (COALESCE(input_uncached, 0) * 0.15 + COALESCE(cache_read, 0) * 0.003 + COALESCE(output_tokens, 0) * 0.6)
        * CASE WHEN EXTRACT(ISODOW FROM created_at AT TIME ZONE 'UTC') BETWEEN 1 AND 5
                AND (EXTRACT(HOUR FROM created_at AT TIME ZONE 'UTC') BETWEEN 1 AND 3 OR EXTRACT(HOUR FROM created_at AT TIME ZONE 'UTC') BETWEEN 6 AND 9) THEN 2 ELSE 1 END
      WHEN model ILIKE 'jev:%' OR model ILIKE '%jev-%' THEN
        (COALESCE(input_uncached, 0) + COALESCE(cache_read, 0)) * 0.042
      ELSE
        (input_uncached + cache_read * 0.1 + cache_write_5m * 1.25 + cache_write_1h * 2.0
          + GREATEST(cache_write - cache_write_5m - cache_write_1h, 0) * 1.25 + output_tokens * 5.0)
        * CASE WHEN model ILIKE '%haiku%' THEN 1.0 WHEN model ILIKE '%opus-5-5%' THEN 4.0 WHEN model ILIKE '%opus%' THEN 5.0 WHEN model ILIKE '%sonnet-4%' THEN 3.0 ELSE 2.0 END
        -- Opus 5.5 だけ読みが入力の 0.05 倍（$0.20）＝上の 0.1 倍から半分を引く
        - CASE WHEN model ILIKE '%opus-5-5%' THEN cache_read * 0.2 ELSE 0 END
    END) / 1000000.0, 4) AS est_usd
FROM llm_usage_logs
GROUP BY 1, 2, 3, 4;
-- 2026-09-29 竹内「Sonnet を Sonnet 5.5 に置き換えたら費用高くなるか」: 単価を公式（platform.claude.com・app/lib/llm-price.ts）に直した。
--   旧は Sonnet を $3（Sonnet 5 の $3 への値上げは中止・正は $2/$10）で数えていて est_usd が 1.5 倍に出ていた。
--   Sonnet 5 / 5.5 $2・Haiku 4.5 $1・Opus 5 $5・Opus 5.5 $4（読み $0.20）・Sonnet 4.x $3。DeepSeek 等は目安外（ELSE 2.0 のまま・別に数える）

-- ── llm_job_attempts: cron の LLM 処理の物ごとの失敗回数・処理済みの印（2026-09-14 API の漏れ調査）──
-- 失敗時に処理済みの印を付けない cron が同じ物を毎回送り直していた（申込到達会話の学習 7日で29回 等）。
-- 上限（既定3回）の失敗で諦める。保存する物が無かった等は done_at で印（app/lib/llm-job-attempts.ts）
CREATE TABLE IF NOT EXISTS llm_job_attempts (
  job TEXT NOT NULL,
  item_id TEXT NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  last_error TEXT,
  last_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  done_at TIMESTAMPTZ,
  PRIMARY KEY (job, item_id)
);

-- conversations.screening_last_status: 審査管理（screening-admin）から前回の同期で届いた状態（2026-09-15 竹内・隼斗事例）
--   同期が状態を動かすのは審査管理の状態が前回から変わった時だけ（否決の後も screening のまま届き続けて、物件提案中に戻した会話を審査中へ戻していた）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS screening_last_status TEXT;

-- conversations.status_manual_back_at: スタッフが手で前の段階に戻した時刻（2026-09-16 竹内・𝒮 さん事例）
--   「一度審査中にしても物件提案中に戻すとそのまま物件提案中にする」。印がある会話は審査管理からの同期で状態を動かさない
--   （審査管理は否決・見送りの後も screening のまま持ち続け、別の値に変わった瞬間に「先へ進める」で審査中に戻していた）。
--   手で前に進め直した時・成約/失注にした時は NULL に戻す（また同期に任せる）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS status_manual_back_at TIMESTAMPTZ;

-- sent_image_properties: スタッフが送った画像 → 物件名・号室（2026-09-15 竹内・みく事例）
--   お客様の引用返信（「こちら３階は空きありますか？」）の引用先の画像を物件に直す。sent_properties は同じ物件の2回目以降の画像を
--   重複として記録しないため（送った物件の数え方を守る）、画像ごとの対応はこちらに必ず書く（extract-property-info）
CREATE TABLE IF NOT EXISTS sent_image_properties (
  image_url TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  property_name TEXT NOT NULL,
  room_no TEXT,
  source TEXT DEFAULT 'vision',
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sent_image_properties_conv ON sent_image_properties(conversation_id);
ALTER TABLE sent_image_properties DISABLE ROW LEVEL SECURITY;
INSERT INTO sent_image_properties (image_url, conversation_id, property_name, room_no, source, created_at)
SELECT DISTINCT ON (image_url) image_url, conversation_id, property_name, room_no, 'sent_properties', sent_at
FROM sent_properties
WHERE image_url IS NOT NULL AND conversation_id IS NOT NULL AND property_name IS NOT NULL
ORDER BY image_url, sent_at DESC
ON CONFLICT (image_url) DO NOTHING;

-- customer_image_records: お客様の画像1枚 → 種類・物件・照合・関連（2026-11-21 作業員G・memory/image_understanding_map.md の E ②・統括役の承認）
--   受け取った時に決定論で書く（LLM なし・app/lib/customer-image-record*.ts・CUSTOMER_IMAGE_RECORD=on の時だけ）。
--   書き起こし・お客様の文そのもの・見積書の宛名は入れない（KB 33a30792）。書類は kind だけ。
--   サーバーだけが読み書きする表＝RLS は入れたまま（10/21 の決まり・DISABLE を書かない）。サーバーは service role の鍵（serverSupabaseKey）
CREATE TABLE IF NOT EXISTS customer_image_records (
  message_id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  kind TEXT NOT NULL,
  link_kind TEXT,
  part TEXT,
  property_name TEXT,
  room_no TEXT,
  name_via TEXT,
  rent_yen INTEGER,
  admin_yen INTEGER,
  madori TEXT,
  area_sqm NUMERIC,
  station TEXT,
  walk_min INTEGER,
  age_years INTEGER,
  certainty TEXT,
  ours_kind TEXT,
  ours_property_name TEXT,
  ours_room_no TEXT,
  relation TEXT,
  estimate JSONB,
  asks TEXT[],
  unit_key TEXT,
  read_version TEXT,
  recorded_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_customer_image_records_conv ON customer_image_records(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_image_records_unit ON customer_image_records(unit_key) WHERE unit_key IS NOT NULL;
ALTER TABLE customer_image_records ENABLE ROW LEVEL SECURITY;

-- customer_portal_reads: お客様が送ってきたポータルの URL 1件 → ページの物件の値（2026-12-08 作業員A・竹内さん OK 案1-b・統括役が当てた）
--   受け取った時に後で回して（webhook の返事は待たせない）SUUMO のページを1回読み、物件の値だけを残す（ページの本文・所在地は入れない）。
--   🌟 の順位付け・案 C（customer-sent-property-server）はこの行を先に使う。app/lib/portal-read-store.ts・PORTAL_READ_STORE（既定 off）。
--   主キーは (conversation_id, url)（同じ URL を別のお客様が送っても上書きしない・統括役 12/08）。サーバーだけが読み書き＝RLS は入れたまま
CREATE TABLE IF NOT EXISTS customer_portal_reads (
  url TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  message_id TEXT,
  site TEXT NOT NULL,
  status TEXT NOT NULL,
  property_name TEXT,
  station TEXT,
  walk_min INTEGER,
  rent_yen INTEGER,
  admin_yen INTEGER,
  madori TEXT,
  area_sqm NUMERIC,
  floor INTEGER,
  read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, url)
);
CREATE INDEX IF NOT EXISTS idx_customer_portal_reads_conv ON customer_portal_reads(conversation_id, read_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_portal_reads_url ON customer_portal_reads(url);
ALTER TABLE customer_portal_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON customer_portal_reads FROM anon, authenticated;

-- 物件送った表を「共有した／お客様に送った」「どの経路で送ったか」で読む（2026-09-24 竹内「どれ物件ピックアップで送ったか
--   物件オススメで送ったかもわかる」）。source の値と意味は変えない（'vision'＝照合できなかった印のまま）。判定は app/lib/sent-delivery.ts
--   delivery: 'shared'（グループに共有しただけ・source='line_group' の時だけ）| 'customer'（お客様に送った）。NULL＝古い行（source から導く）
--   channel : 'pickup' | 'recommendation' | 'check' | 'estimate' | 'aix_other' | 'staff_image' | 'extension_group'。NULL＝経路不明
--   pickup_id: property_pickups.id（売上サポから送った時だけ・一意＝二重に書かない）
ALTER TABLE sent_properties ADD COLUMN IF NOT EXISTS delivery TEXT;
ALTER TABLE sent_properties ADD COLUMN IF NOT EXISTS channel TEXT;
ALTER TABLE sent_properties ADD COLUMN IF NOT EXISTS pickup_id BIGINT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sent_props_pickup ON sent_properties(pickup_id) WHERE pickup_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sent_props_image_url ON sent_properties(image_url) WHERE image_url IS NOT NULL;
ALTER TABLE sent_image_properties ADD COLUMN IF NOT EXISTS channel TEXT;
-- 2026-09-25 竹内「候補の記憶を太くする」: 送った画像1枚ごとの値（家賃・管理費・敷礼・間取り・㎡・最寄り駅と徒歩・築年月・AD・募集状況）。
--   readPropertyImage（DeepSeek・同じ1回の読み取り）の結果を candidate-facts.factsFromImageRead で候補の形にした物。記録と分析だけに使う
--   （返信の本文の材料にはしない）。一覧の画像（号室が複数）は残さない。NULL＝読む前の行（埋め戻しは scripts/backfill-sent-image-facts.ts）
ALTER TABLE sent_image_properties ADD COLUMN IF NOT EXISTS facts JSONB;
ALTER TABLE sent_image_properties ADD COLUMN IF NOT EXISTS facts_read_at TIMESTAMPTZ;

-- image_details: こちらが送った画像の「中身の読み取り」（2026-09-21 竹内「引用先の画像を読み取れるように」）
--   sent_image_properties は「どの物件か」（名前・号室）だけで、資料に書いてある条件
--   （駐車場・ペット・保証会社・洗濯機置場・設備・退去予定）は生成に1文字も渡っていなかった。
--   実測: こちらが送った画像への引用返信133件のうち **44件（33.1%）が資料を読まないと答えられない質問**で、
--        そのうち75%はスタッフが「確認します」で受けずにその場で答えていた（手元の資料を見て即答している）。
--   ⚠ 中身を書き出すのは kind='property'（物件資料）だけ。見積書・本人確認書類は kind だけ残して lines は空。
--   ⚠ 読み取りが失敗した画像は**行を作らない**（次の機会に読み直せるようにする）
CREATE TABLE IF NOT EXISTS image_details (
  image_url TEXT PRIMARY KEY,
  conversation_id TEXT,
  kind TEXT NOT NULL DEFAULT 'other',
  lines JSONB NOT NULL DEFAULT '[]'::jsonb,
  model TEXT,
  read_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_image_details_conv ON image_details(conversation_id);
-- 2026-11-22 作業員K2（#287 画像の記録の①・統括役の了承）: こちらが送った画像の部分（listing 資料／interior 室内／floor_plan 間取り図／exterior 外観／cost 費用・見積）。
--   言葉は customer_image_records.part と同じ。null 可・既定なし（kind を読む今の側は変わらない）。戻す: ALTER TABLE image_details DROP COLUMN IF EXISTS part;
ALTER TABLE image_details ADD COLUMN IF NOT EXISTS part TEXT;
-- image_read_ledgers: 画像の読みの台帳を URL で残す（2026-12-03 作業員A・統括役 OK・AIX_IMAGE_LEDGER_PREFETCH 既定 off）
--   AIX の画面で画像を選んだ時の前倒しの読み（/api/image-ledger/prefetch）と、押下・送った後の読みが同じ台帳を使う（二重に読まない・指紋の待ちなし）。
--   ledger が null の行＝読みの途中（picked_at＝画面で選んだ時刻・選んでから生成までの秒を数える）。RLS を有効にして service の鍵だけが読み書き（公開キーでは読めない）。
CREATE TABLE IF NOT EXISTS image_read_ledgers (
  image_url TEXT PRIMARY KEY,
  hash TEXT,
  conversation_id TEXT,
  ledger JSONB,
  picked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_image_read_ledgers_conv ON image_read_ledgers(conversation_id);
CREATE INDEX IF NOT EXISTS idx_image_read_ledgers_hash ON image_read_ledgers(hash);
ALTER TABLE image_read_ledgers ENABLE ROW LEVEL SECURITY;

-- 2026-11-21 作業員K2（#469 の (a)・統括役の了承）: 送った物件のどの点が刺さったか（our-send-uptake の HOOK_POINTS の言葉: 家賃／広さ・間取り／駅・場所／新しさ／設備…）。
--   お客様が物件の通を引用して返した時だけ line-webhook-text が書く（SENT_HOOK_POINTS=on）。null 可・既定なし。戻す: ALTER TABLE sent_properties DROP COLUMN IF EXISTS customer_hook_points;
ALTER TABLE sent_properties ADD COLUMN IF NOT EXISTS customer_hook_points TEXT[];
-- 2026-11-26 作業員A（#793）: 引用の問いの関心（cost・viewing・screening・vacancy）＝刺さりの候補（記録だけ・SENT_QUOTE_INTEREST）。null 可。戻す: ALTER TABLE sent_properties DROP COLUMN IF EXISTS customer_interest_points;
ALTER TABLE sent_properties ADD COLUMN IF NOT EXISTS customer_interest_points TEXT[];

-- expired_line_upload_objects: こちらが LINE で送るためにアップロードした画像の保存期間（2026-09-22 竹内「保存期間を3ヶ月に。公式LINEのように」）
--   property-images は消す仕組みが無く 6.1GB・毎月1.5〜2GB 増えていた（お客様の画像 line-images は30日で消えている）。
--   対象: aix/・messages/・会話ID のフォルダ（送信用のアップロード）で p_days 日より古い物。
--   残す: p_days 日以内のメッセージが同じ画像を使っている／予約送信（pending・sending）で送る予定。
--   customer/・estimate-preview/ など送信用でないフォルダは触らない。削除は /api/cleanup-images（Storage API）が行う
CREATE OR REPLACE FUNCTION expired_line_upload_objects(p_days int DEFAULT 90, p_limit int DEFAULT 500)
RETURNS TABLE(name text, size bigint, created_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path = public, storage AS $$
  WITH recent_refs AS (
    SELECT DISTINCT (regexp_matches(m.image_url, '/property-images/([^"\\],\\s]+)', 'g'))[1] AS name
    FROM public.messages m
    WHERE m.image_url LIKE '%/property-images/%' AND m.created_at >= now() - make_interval(days => p_days)
  ), pending_refs AS (
    SELECT DISTINCT (regexp_matches(s.image_urls::text, '/property-images/([^"\\],\\s]+)', 'g'))[1] AS name
    FROM public.scheduled_messages s WHERE s.status IN ('pending', 'sending')
  )
  SELECT o.name, (o.metadata->>'size')::bigint, o.created_at
  FROM storage.objects o
  WHERE o.bucket_id = 'property-images'
    AND o.created_at < now() - make_interval(days => p_days)
    AND (split_part(o.name, '/', 1) IN ('aix', 'messages')
         OR split_part(o.name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    AND NOT EXISTS (SELECT 1 FROM recent_refs r WHERE r.name = o.name)
    AND NOT EXISTS (SELECT 1 FROM pending_refs p WHERE p.name = o.name)
  ORDER BY o.created_at
  LIMIT p_limit;
$$;

-- LINE グループ対応（2026-09-21 竹内「LINEのグループでも送れるように。個人とLINEのグループ分けて認識」）
--   line_user_id は「宛先」。グループならグループID（C…）・トークルームなら R…・個人なら U…。
--   line_source_type は表示・検索用の写し（判定の正は app/lib/line-target.ts の lineTargetKind＝IDの先頭1文字）。
--   send_blocked_reason: 送信を止める印（'created_from_group' ＝ グループの発言から誤って個人の会話として作られた）。
--     個人のトークで本人から直接メッセージが来たら webhook が印を外す（本物の個人の会話だったと分かるので）。
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS line_source_type TEXT DEFAULT 'user';
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS send_blocked_reason TEXT;
--   グループでは発言者が複数いる。誰が言ったかを残す（個人の会話では空のまま）
ALTER TABLE messages ADD COLUMN IF NOT EXISTS speaker_user_id TEXT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS speaker_name TEXT;

-- viewing_history 内覧の内容（2026-09-15 竹内・yasuki 事例）
--   内覧後の挨拶の画面で、内覧に行ったスタッフが分かったこと（誰が契約するか・誰と相談しているか・物件の感想・気にしている点）を入れる。
--   ブレイン・戦略・返信生成・AIX が前提として読む（会話に書かれない事情）。notes は待ち合わせの案内の記録に使っているので別の列
ALTER TABLE viewing_history ADD COLUMN IF NOT EXISTS viewing_report TEXT;
ALTER TABLE viewing_history ADD COLUMN IF NOT EXISTS viewing_report_at TIMESTAMPTZ;

-- guarantor_companies: スタッフが AIX【保証会社について】で登録した保証会社（2026-09-15 竹内・YUYA 事例）
--   静的な一覧（日本セーフティー・全保連・エポスカード 等の名寄せと種類）は app/lib/guarantor-companies.ts にハードコード。
--   ここには選択肢に無くてスタッフがテキストで登録した会社だけ入る（マスタと同じ名前は /api/guarantor-companies が登録前に弾く）。
--   type は independent / credit / shinyou / unknown（GuarantorType・2026-09-26 に3種類へ。旧の licc は読む時に信用系＝shinyou）。sent_facts.detail（JSONB）に guarantors / parallel が入るが列の追加は不要
CREATE TABLE IF NOT EXISTS guarantor_companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL DEFAULT 'unknown',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── llm_warm_prefixes: 返信生成が実際に送ったプロンプトキャッシュの prefix（2026-09-17 竹内・返信生成の keep-warm）──
--   /api/generate-reply の本体（Sonnet 5）は cache_control（1h）の hit 93% だが、62〜643 分空くと失効して全書き直し（≈$0.7・週 ≈$22）。
--   Anthropic のキャッシュは読むたびに TTL が延びるので、generate-reply が送った prefix（system 全ブロック＋human の cache_control 付き2ブロック・
--   dynamicBlock は含めない）をそのまま残し（app/lib/reply-warm-prefix.ts）、cron（/api/cron/keep-warm・10分毎）が
--   「直近5時間に使われ・2回以上使われ・40分以上読んでいない」行を最大4件、同じ ChatAnthropic の設定で読み直す（1回 ≈$0.03）。
--   hash は model・型・text・cache_control を含む JSON の FNV（64bit 相当）。use_count / last_used_at は実リクエストだけが進める（読み直しは last_warmed_at / warm_count）
--   retired_at: 読み直しが丸ごと冷えていた（cache_read 0・cache_write >0＝失効か、プロンプトが変わって死んだ行）時刻。last_used_at がこれより後になるまで候補から外す
--   sys0_hash: system[0]（priorityOrderNote+GENERATION_SYSTEM）の text のハッシュ。最新の行と違う行（コードのデプロイで死んだ行）は候補から外す
CREATE TABLE IF NOT EXISTS llm_warm_prefixes (
  hash TEXT PRIMARY KEY,
  model TEXT NOT NULL,
  system_blocks JSONB NOT NULL,
  human_blocks JSONB NOT NULL,
  chars INT NOT NULL DEFAULT 0,
  use_count INT NOT NULL DEFAULT 1,
  first_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_warmed_at TIMESTAMPTZ,
  warm_count INT NOT NULL DEFAULT 0,
  retired_at TIMESTAMPTZ,
  sys0_hash TEXT
);
ALTER TABLE llm_warm_prefixes ADD COLUMN IF NOT EXISTS retired_at TIMESTAMPTZ;
ALTER TABLE llm_warm_prefixes ADD COLUMN IF NOT EXISTS sys0_hash TEXT;
CREATE INDEX IF NOT EXISTS idx_llm_warm_prefixes_last_used ON llm_warm_prefixes(last_used_at DESC);

-- ── jev_shadow_logs: Jev（TypeSafe AI・System One）の影の運用ログ（2026-09-23）──
-- 竹内「AIX でどのピッカーを選択するかの部分は Jev で強化」「Jev がブレインの一部にいてそこから選択」。
-- ブレインが AIX を決めた時に、Jev の答え（AIX・何を確認するピッカー・写真依頼の確率）を並べて記録するだけ（挙動は変えない）。
-- 正解は aix_usage_logs（スタッフが実際に押した AIX・check_pattern）。scripts/eval-jev-aix.ts で答え合わせしてから本番の判断に使う。
-- お客様の発言は保存しない（answers は Jev の答えだけ）。
CREATE TABLE IF NOT EXISTS jev_shadow_logs (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  conversation_id TEXT NOT NULL,
  customer_msg_at TIMESTAMPTZ,
  brain_action TEXT,
  brain_check_pattern TEXT,
  jev_action TEXT NOT NULL,
  jev_action_prob DOUBLE PRECISION,
  jev_check_topic TEXT,
  jev_check_topic_prob DOUBLE PRECISION,
  jev_check_pattern TEXT,
  jev_photo_request_prob DOUBLE PRECISION,
  jev_confidence DOUBLE PRECISION,
  jev_model TEXT,
  jev_ms INT,
  answers JSONB,
  -- 後から aix_usage_logs と突き合わせた結果（スタッフが実際に押した物）
  actual_aix_type TEXT,
  actual_check_pattern TEXT,
  matched_at TIMESTAMPTZ,
  -- ボタン決定後のピッカー（ブレインが決めたボタンに対して Jev が選んだピッカー。竹内「ボタンは既存で選択されているのでピッカーを」）
  jev_picker_field TEXT,
  jev_picker TEXT,
  jev_picker_value TEXT,
  jev_picker_prob DOUBLE PRECISION,
  brain_send_mode TEXT,
  actual_send_mode TEXT,
  actual_app_sub_mode TEXT
);
ALTER TABLE jev_shadow_logs ADD COLUMN IF NOT EXISTS jev_picker_field TEXT;
ALTER TABLE jev_shadow_logs ADD COLUMN IF NOT EXISTS jev_picker TEXT;
ALTER TABLE jev_shadow_logs ADD COLUMN IF NOT EXISTS jev_picker_value TEXT;
ALTER TABLE jev_shadow_logs ADD COLUMN IF NOT EXISTS jev_picker_prob DOUBLE PRECISION;
ALTER TABLE jev_shadow_logs ADD COLUMN IF NOT EXISTS brain_send_mode TEXT;
ALTER TABLE jev_shadow_logs ADD COLUMN IF NOT EXISTS actual_send_mode TEXT;
ALTER TABLE jev_shadow_logs ADD COLUMN IF NOT EXISTS actual_app_sub_mode TEXT;
-- 竹内「AIX ボタンを選ぶのは今まで通り」: 既定ではピッカーだけ聞くので、全ボタンの問い（jev_action）は null でよい
ALTER TABLE jev_shadow_logs ALTER COLUMN jev_action DROP NOT NULL;
-- 何を聞いた行か（"aix_picker"＝AIX のピッカー ／ "own_property"＝お客様の画像がこちらの送った物件か）。
-- 2026-09-23 竹内「お客さんが送ってきた画像が、こちらから送った画像かどうかの判定も Jev でできるのかな」
ALTER TABLE jev_shadow_logs ADD COLUMN IF NOT EXISTS kind TEXT;
-- 2026-09-29 影の運用（分類）: kind='classify_condition'。今の判定（Haiku の 4 択／決定論）の confidence と出所を並べる
--   brain_action＝今の判定の分類・jev_picker＝Jev の分類。brain_source='deterministic' は isFilledSumoraForm が確定させた回（硬い正解）
ALTER TABLE jev_shadow_logs ADD COLUMN IF NOT EXISTS brain_prob DOUBLE PRECISION;
ALTER TABLE jev_shadow_logs ADD COLUMN IF NOT EXISTS brain_source TEXT;
CREATE INDEX IF NOT EXISTS idx_jev_shadow_logs_conv_created ON jev_shadow_logs(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jev_shadow_logs_created_at ON jev_shadow_logs(created_at DESC);

-- ── 検索の点検（2026-09-25 竹内「ブレインモードで物件自動検索や一括検索した際に、検索がちゃんとされていなかったら原因を見つけられるようにする」）──
-- search_audits: 拡張がブレインモードで検索した1回（入れようとした条件・実際に入った値・結果・決定論の札・DeepSeek の見立て）。名前・電話は入れない
CREATE TABLE IF NOT EXISTS search_audits (
  id BIGSERIAL PRIMARY KEY,
  run_id TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'finished', 'abandoned')),
  property_customer_id TEXT,
  site TEXT,
  mode TEXT CHECK (mode IS NULL OR mode IN ('brain_normal', 'brain_staff', 'brain_aix')),
  trigger TEXT CHECK (trigger IS NULL OR trigger IN ('bulk_queue', 'bulk_manual', 'single', 'scrape_compare', 'web_brain')),
  command_id TEXT,
  is_wide BOOLEAN,
  area_mode TEXT,
  pass TEXT,
  customer_snapshot JSONB,
  intended JSONB,
  filled JSONB,
  steps JSONB,
  result JSONB,
  error TEXT,
  error_kind TEXT,
  page_url TEXT,
  ext_version TEXT,
  checks JSONB,
  severity TEXT CHECK (severity IS NULL OR severity IN ('ok', 'warn', 'bad')),
  cause_key TEXT,
  ai_status TEXT,
  ai_diagnosis JSONB
);
CREATE INDEX IF NOT EXISTS idx_search_audits_created ON search_audits(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_search_audits_started ON search_audits(created_at) WHERE status = 'started';
CREATE INDEX IF NOT EXISTS idx_search_audits_ai_pending ON search_audits(created_at) WHERE ai_status = 'pending';
CREATE INDEX IF NOT EXISTS idx_search_audits_cause ON search_audits(cause_key, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_search_audits_customer ON search_audits(property_customer_id, created_at DESC);
-- search_audit_causes: 原因ごと（cause_key の形 station_missing:itandi:JR京都線:東三国）の数・直し方の案・状態（未対応／直した＋版／無視）
CREATE TABLE IF NOT EXISTS search_audit_causes (
  cause_key TEXT PRIMARY KEY,
  title TEXT,
  site TEXT,
  count_7d INTEGER NOT NULL DEFAULT 0,
  count_total INTEGER NOT NULL DEFAULT 0,
  first_seen TIMESTAMPTZ,
  last_seen TIMESTAMPTZ,
  example_run_ids TEXT[],
  fix_hint TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fixed', 'ignored')),
  fixed_in_version TEXT,
  fixed_at TIMESTAMPTZ,
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_search_audit_causes_last_seen ON search_audit_causes(last_seen DESC);

-- ── 2026-12-28 作業員W2（台帳 #2022・竹内さん 12/28 14時台の答え「作る（オススメ）」・KB d58ff188 の決め「押せなかった駅を、スタッフが手で押した記録や
--     サイトの札から学んで貯める表 site_station_aliases を作る（今はコードに手で書いている読み替えを表に移す）。拡張は起動の時に表を読むだけにする」・
--     統括役 12/28 14時台の頼み・当てるのは統括役 束の後）──
-- site_station_aliases: サイトの駅の札の読み替え（サイト×札 → 正しい駅＝サーバーの駅の表 osaka-geo の名）。1行＝サイト×札（一意）。
--   出どころ src: code_seed＝コードに手で書いた読み替えの種（下の INSERT・8組）／staff_press＝スタッフが手で押した札／site_label＝その回の画面の札。
--   書くのは scripts/station-miss-learn.ts の --apply-sure だけ（スイッチ SITE_STATION_ALIAS_LEARN・既定 off）。確かな物だけ（2回以上・駅の表の名・同じ札に別の駅が無い）。
--   退役は is_current=false（消さない・学びで生き返らせない）。配るのは GET /api/station-map の返りの aliases（[{site, name, label, line}]・拡張は起動の時に読む）。
--   字と数だけ（お客様の名前・本文・会話 id は入れない）。サーバーの鍵だけ（RLS 有効・ポリシーなし・anon と authenticated から REVOKE）。
CREATE TABLE IF NOT EXISTS site_station_aliases (
  id BIGSERIAL PRIMARY KEY,
  site TEXT NOT NULL CHECK (site IN ('realpro', 'itandi', 'reins')),
  label TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 30),
  station TEXT NOT NULL CHECK (char_length(station) BETWEEN 1 AND 30),
  line TEXT CHECK (line IS NULL OR char_length(line) BETWEEN 1 AND 40),
  src TEXT NOT NULL CHECK (src IN ('code_seed', 'staff_press', 'site_label')),
  n INTEGER NOT NULL DEFAULT 0 CHECK (n >= 0),
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  note TEXT,
  UNIQUE (site, label),
  CHECK (label <> station)
);
ALTER TABLE site_station_aliases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON site_station_aliases FROM anon, authenticated;
-- 種: コードに手で書いた読み替え（2026-12-28 の拡張 realpro-guide-plan.js STATION_NAME_ALIASES の6組・itandi-guide-plan.js ITANDI_STATION_ALIAS_MAP の2組。
--   拡張の表は両向き＝駅はサーバーの駅の表の名・札はもう片方。app/lib/site-station-aliases.ts CODE_SEED_ALIASES と同じ並び・試験が拡張の表と組を比べる）。
--   ON CONFLICT DO NOTHING＝毎晩流しても増えない・退役させた行は戻さない
INSERT INTO site_station_aliases (site, label, station, src, n, note) VALUES
  ('realpro', 'あびこ', '我孫子', 'code_seed', 0, 'realpro-guide-plan.js STATION_NAME_ALIASES'),
  ('realpro', '石橋', '石橋阪大前', 'code_seed', 0, 'realpro-guide-plan.js STATION_NAME_ALIASES'),
  ('realpro', '難波', 'なんば', 'code_seed', 0, 'realpro-guide-plan.js STATION_NAME_ALIASES'),
  ('realpro', '阿部野橋', '大阪阿部野橋', 'code_seed', 0, 'realpro-guide-plan.js STATION_NAME_ALIASES'),
  ('realpro', '三宮', '三ノ宮', 'code_seed', 0, 'realpro-guide-plan.js STATION_NAME_ALIASES'),
  ('realpro', '恵比須町', '恵美須町', 'code_seed', 0, 'realpro-guide-plan.js STATION_NAME_ALIASES'),
  ('itandi', '難波', 'なんば', 'code_seed', 0, 'itandi-guide-plan.js ITANDI_STATION_ALIAS_MAP'),
  ('itandi', '大阪北浜', '北浜', 'code_seed', 0, 'itandi-guide-plan.js ITANDI_STATION_ALIAS_MAP')
ON CONFLICT (site, label) DO NOTHING;

-- ── 人の動きの学習（2026-11-11 竹内さん「普通モードでのマウスの動かし方やボタンのどこ押すかもちゃんとたまるんかな。画面のうごかしかたも」
--     「データベース等にはいっているのか」→ 承認「新しい表を作る」）──
-- human_motion_learn: 通常モード・スタッフモードで**人が実際にどう動いたか**を1回分ずつ残す。
--   マウスの速さ・曲がり具合・押した位置（要素の中の割合）・スクロール量と位置・操作の間。
--   ⚠ 入力した中身（文字・数字）・お客様の名前・電話・住所は入れない（欄の名前・動き方・間だけ）。
--   ⚠ 画面の写真の**中身は入れない**（1行が数百KBになり集計が重くなる）。写真は Storage に置き、置いた場所の名前だけ持つ。
CREATE TABLE IF NOT EXISTS human_motion_learn (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  install_id TEXT,
  device_label TEXT,
  site TEXT,
  mode TEXT,
  ext_version TEXT,
  session_at TIMESTAMPTZ,
  ops INTEGER NOT NULL DEFAULT 0,
  sessions INTEGER NOT NULL DEFAULT 1,
  gap_ms INTEGER,
  moves_n INTEGER NOT NULL DEFAULT 0,
  move_speed_px_s INTEGER,
  move_curve NUMERIC(4,2),
  move_ms INTEGER,
  move_dist INTEGER,
  drag_n INTEGER NOT NULL DEFAULT 0,
  move_shapes JSONB,
  points_n INTEGER NOT NULL DEFAULT 0,
  point_x NUMERIC(4,2),
  point_y NUMERIC(4,2),
  point_fields JSONB,
  scrolls_n INTEGER NOT NULL DEFAULT 0,
  scroll_dy INTEGER,
  scroll_down INTEGER NOT NULL DEFAULT 0,
  scroll_up INTEGER NOT NULL DEFAULT 0,
  scroll_y NUMERIC(4,2),
  scroll_ys JSONB,
  kinds JSONB,
  fields TEXT[],
  field_order TEXT[],
  shot_taken BOOLEAN NOT NULL DEFAULT false,
  shot_key TEXT,
  shot_w INTEGER,
  shot_h INTEGER
);CREATE INDEX IF NOT EXISTS idx_human_motion_created ON human_motion_learn(created_at DESC);CREATE INDEX IF NOT EXISTS idx_human_motion_install ON human_motion_learn(install_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_human_motion_site ON human_motion_learn(site, mode, created_at DESC);
-- 2026-11-12 竹内さん「データベースに画像入るようにしたらよいのでは。データベースにテーブルをつくって
--   そこにはいるようにする形にすればできるのではないかな」:
--   Storage に置けなかった時の**受け皿**。写真そのもの（data:image/jpeg;base64,...）を1列に入れる。
--   ⚠ 通常は Storage（shot_key）を使う。ここは「消えないため」の最後の受け皿（1行が数百KBになる）。
ALTER TABLE human_motion_learn ADD COLUMN IF NOT EXISTS shot_b64 TEXT;
ALTER TABLE human_motion_learn ADD COLUMN IF NOT EXISTS shot_in_db BOOLEAN NOT NULL DEFAULT false;
-- 2026-11-13 竹内さん「写真から学習する。押す場所や押す順番などもりかいできるから」:
--   写真の**直前までの操作の並び**（時刻・種類・どの欄か）。写真と操作を結びつける。
--   ⚠ 欄の名前と操作の種類・時刻だけ（入力した中身は入れない）。
ALTER TABLE human_motion_learn ADD COLUMN IF NOT EXISTS shot_ops JSONB;
-- 2026-11-13 竹内さん「画面の写真から判断できる。そこの部分強化するようにする」:
--   写真から読んだ**欄の種類**（プルダウン／直接入力／チェック）と**画面の種類**。
--   ⚠ 読むのは欄の種類・画面の種類・押せるかだけ（入力された中身・名前は読まない）。
ALTER TABLE human_motion_learn ADD COLUMN IF NOT EXISTS shot_learn JSONB;
-- 2026-11-14 竹内さん「ボタンなのかプルダウンなのか、どこで展開されるのかも意識して学習して改善する」:
--   押したら**何が開いたか**（小窓 modal／選択肢 options／入力欄 form／結果 result）を欄ごとに残す。
--   ⚠ 開いた物の種類と数だけ（入力した中身・文字は入れない）。
ALTER TABLE human_motion_learn ADD COLUMN IF NOT EXISTS opens JSONB;
ALTER TABLE human_motion_learn ADD COLUMN IF NOT EXISTS open_kinds JSONB;
COMMENT ON COLUMN human_motion_learn.opens IS '押したら何が開いたか（欄ごと: {opens:"modal",n:3}）。開いた物の種類だけ。2026-11-14 竹内さん承認';
COMMENT ON COLUMN human_motion_learn.open_kinds IS '開いた物の種類の内訳（{modal:3,options:5}）。2026-11-14 竹内さん承認';
COMMENT ON COLUMN human_motion_learn.shot_learn IS '写真から読んだ欄の種類（select/text/checkbox など）と画面の種類。入力した中身は入れない。2026-11-13 竹内さん承認';
COMMENT ON COLUMN human_motion_learn.shot_ops IS '写真の直前までの操作の並び（時刻・種類・欄の名前）。入力した中身は入れない。2026-11-13 竹内さん承認';
COMMENT ON COLUMN human_motion_learn.shot_b64 IS 'Storage に置けなかった時の写真そのもの（data:image/jpeg;base64,...）。通常は NULL で shot_key を使う。2026-11-12 竹内さん承認';
COMMENT ON COLUMN human_motion_learn.shot_in_db IS '写真を表に入れたか（true＝Storage ではなくこの行に画像がある）';

-- ── 2026-11-13 竹内さん「ちゃんと学習担当のブレインをつくってより効率的に学習できるようにする。
--      データベースを有効活用する」──
-- human_learn_profile: 溜まった記録（human_motion_learn）を**1回だけまとめた**学習の束。
--   拡張はこれ1行を読むだけでよくなる（毎回バラバラの記録を読まなくて済む＝軽い・速い・学習が進むほど効く）。
--   中身（app/lib/human-learn-brain.ts の buildHumanLearnBundle）:
--     next       … 直前の操作 → 次に押す物（押す順番）
--     points     … 要素ごとの押した位置（横・縦の割合・回数）
--     motion     … マウスの速さ・曲がり・狙う位置・スクロール
--     buttons    … 押された回数の多いボタン
--     site_flow  … サイトごとの手順
--   ⚠ 入力した中身・お客様の名前・電話・住所は入れない（欄の名前・位置・時刻だけ）。
CREATE TABLE IF NOT EXISTS human_learn_profile (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- どのサイトの・どの期間の記録から作ったか（'all' は全サイトまとめ）
  scope TEXT NOT NULL DEFAULT 'all',
  source_rows INTEGER NOT NULL DEFAULT 0,
  source_from TIMESTAMPTZ,
  source_to TIMESTAMPTZ,
  ext_version TEXT,
  -- 学習の束（拡張が読む形）
  bundle JSONB NOT NULL,
  -- 人が読む1行ずつ（報告用）
  lines TEXT[],
  -- 使う側の印（拡張が最後に読んだ時刻・読み込んだ版）
  read_at TIMESTAMPTZ,
  read_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_human_learn_profile_scope ON human_learn_profile(scope, created_at DESC);
-- 2026-10-21 の決まり: サーバーだけの表は RLS を入れたまま（DISABLE しない）
ALTER TABLE human_learn_profile ENABLE ROW LEVEL SECURITY;
-- 2026-11-14 竹内さん「RLS無効にする」→ その通りにしました。
--   実測: 公開キーで読むと human_learn_profile と human_motion_learn だけ 0件（他は読める）。
--   RLS を有効にしているため、Service Role キーが無い所からは書けない・読めない。
--   そのせいで:
--     ・手元のスクリプトが写真を1枚も見つけられない（「読む物がありません」）
--     ・統括の判断が保存されない（learn_supervisor_log で同じ失敗をした）
--   → 他の表（automation_commands / property_customers / search_audits）と同じ扱いにそろえる（DISABLE）。
--   入れるのは数・傾向・欄の名前だけ（入力した中身・お客様の名前・電話・住所は入れない）ので、
--   公開キーで読み書きできても個人情報は漏れない。
--   直前の ENABLE は古い版を当てた DB のために残す（この次の1行で必ず DISABLE にする）。
ALTER TABLE human_learn_profile DISABLE ROW LEVEL SECURITY;
-- build_leases: 重い作り直しを全体の中で1本だけにする期限つきの印（2026-11-20 作業員H・11/20 10:24〜10:38 の再起動の直後に
--   /api/human-learn-profile の作り直し（buildNow）が別々の関数の箱で重なり時間切れ 181回）。主キーで1つだけ入る・期限 until を過ぎた行は次に取る人が消す。
--   app/lib/build-lease.ts（BUILD_LEASE・既定 on・=off で今まで通り）。行は数行だけ（作っている間だけある）
CREATE TABLE IF NOT EXISTS build_leases (
  key TEXT PRIMARY KEY,
  holder TEXT NOT NULL,
  until TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- human_learn_profile と同じ扱い（サーバーの鍵が無い所でも読み書きできるように・中身は印だけ）
ALTER TABLE build_leases DISABLE ROW LEVEL SECURITY;
COMMENT ON TABLE human_learn_profile IS '人の動きの記録をまとめた学習の束（押す順番・押す場所・動きの速さ）。拡張はこれを読む。入力した中身は入れない。2026-11-13 竹内さん承認';

-- ── 2026-11-14 竹内さん「統括はデータベース必要なら強化や追加できるようにしていく」──
-- learn_supervisor_log: **統括の判断を1回ごとに1行**残す。
--   なぜ要るか: 判断は今まで human_learn_profile.bundle（JSONB）の中にしかなく、
--     **前回と比べる・推移を見る・打ち合わせで使う**ができなかった。
--   入れる物: 結論・材料の揃い・弱い所の数・材料の数・推測の数・次にやる事・打ち合わせの内容。
--   ⚠ 数と判断だけ（入力した中身・お客様の名前・電話・住所は入れない）。
CREATE TABLE IF NOT EXISTS learn_supervisor_log (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- どの範囲の判断か（all / realpro / itandi）
  scope TEXT NOT NULL DEFAULT 'all',
  -- 結論（ready / almost / not_yet / unsafe）
  verdict TEXT NOT NULL,
  -- 人が読む1行の結論
  headline TEXT,
  -- 材料の揃い（0〜100）
  coverage INTEGER NOT NULL DEFAULT 0,
  -- 弱い所の数
  weak_n INTEGER NOT NULL DEFAULT 0,
  -- 材料の数（押す順番・押す場所・開き方・画面・一連・操作つき記録）
  next_n INTEGER NOT NULL DEFAULT 0,
  points_n INTEGER NOT NULL DEFAULT 0,
  opens_n INTEGER NOT NULL DEFAULT 0,
  screens_n INTEGER NOT NULL DEFAULT 0,
  sequence_n INTEGER NOT NULL DEFAULT 0,
  with_ops INTEGER NOT NULL DEFAULT 0,
  -- 「押したら何が開くか」のうち推測で埋めた数（実測ではない）
  guessed_opens INTEGER NOT NULL DEFAULT 0,
  -- 元にした記録の数
  rows INTEGER NOT NULL DEFAULT 0,
  -- 前回からの増減（{rows,next,points,opens,weak}）
  delta JSONB,
  -- 次にやる事（[{priority,what,why,how,name}]）
  actions JSONB,
  -- 打ち合わせで話す内容（{today,agenda,questions,evidence}）
  meeting JSONB,
  -- 止める理由（危ない時だけ）
  block TEXT,
  -- 元にした束の版（同じ判断を二重に残さないための印）
  bundle_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_learn_supervisor_scope ON learn_supervisor_log(scope, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_learn_supervisor_created ON learn_supervisor_log(created_at DESC);
-- 2026-10-21 の決まり: サーバーだけの表は RLS を入れたまま（DISABLE しない）
ALTER TABLE learn_supervisor_log ENABLE ROW LEVEL SECURITY;
-- 2026-11-14 竹内さん「PLS無効にしたらよいのでは」→ **その通りでした**。
--   統括の判断が**ほとんど保存されていなかった**（実測: 105件・それも数件ずつだけ）。
--   原因は RLS を有効にしていたため、**Service Role キーが無いと書き込めない**こと。
--   ローカルには Service Role キーが無いので、点検・保存の確認がすべて失敗していた。
--   既存の表（automation_commands / property_customers など）は DISABLE で動いている。
--   この表だけ ENABLE にしていたのが食い違いの元。
-- → DISABLE にそろえる（他の表と同じ扱い）。入れるのは数と判断だけなので個人情報は漏れない。
--   直前の ENABLE は古い版を当てた DB のために残す（この次の1行で必ず DISABLE にする）。
ALTER TABLE learn_supervisor_log DISABLE ROW LEVEL SECURITY;
COMMENT ON TABLE learn_supervisor_log IS '学習の統括の判断（結論・材料の揃い・弱い所・次にやる事・打ち合わせの内容）を1回ごとに1行。数と判断だけ。2026-11-14 竹内さん承認';
-- 画面の写真の置き場（2026-11-11 竹内さん「画面画像みればわかるのでは」）。
--   写真の中身は表に入れない（1行が数百KBになり集計が重くなる）→ Storage に置き、表には名前だけ。
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('human-motion-shots', 'human-motion-shots', true, 5242880, ARRAY['image/jpeg','image/png'])
ON CONFLICT (id) DO NOTHING;
-- 2026-10-21 の決まり: サーバーだけの表は RLS を入れたまま（DISABLE しない）
ALTER TABLE human_motion_learn ENABLE ROW LEVEL SECURITY;
-- 2026-11-14 竹内さん「RLS無効にする」: human_learn_profile と同じ理由で DISABLE にそろえる
--   （有効だと Service Role キーが無い所から読めず・書けず、写真学習が1枚も動かなかった）。
--   入れるのは数・傾向・欄の名前だけなので個人情報は漏れない。
ALTER TABLE human_motion_learn DISABLE ROW LEVEL SECURITY;
COMMENT ON TABLE human_motion_learn IS '通常・スタッフモードで人がどう動いたか（速さ・曲がり・押した位置・スクロール）。入力した中身・名前・電話は入れない。2026-11-11 竹内さん承認';

-- ── 2026-11-14 竹内さん「また今日強化されたら『強化した』と統括に保存しておくようにする」──
-- learn_improvements: **何を強化したか**を1件ずつ残す（判断は learn_supervisor_log・強化はここ）。
--   ⚠ 判断ログには「結論」は残るが「何を直した結果どう変わったか」が残らない。
--   入れる物: 分野・何を・なぜ（実測の数字）・どう直したか・効くはずの所・確かめ方・版。
--   仕組みの話だけ（お客様の名前・入力した中身・住所は入れない）。
CREATE TABLE IF NOT EXISTS learn_improvements (
  id BIGSERIAL PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  area TEXT NOT NULL DEFAULT 'other',
  title TEXT NOT NULL,
  why TEXT,
  how TEXT,
  effect TEXT,
  verify TEXT,
  version TEXT
);
CREATE INDEX IF NOT EXISTS idx_learn_improvements_at ON learn_improvements(at DESC);
CREATE INDEX IF NOT EXISTS idx_learn_improvements_area ON learn_improvements(area, at DESC);
-- 2026-11-14 竹内さん「PLS無効にしたらよいのでは」: 統括の記録は公開キーでも書けるようにする
--   （RLS を有効にすると Service Role キーが無い所から書けず、黙って0件になった）。
--   ⚠ 入れるのは仕組みの話だけなので個人情報は漏れない。
ALTER TABLE learn_improvements DISABLE ROW LEVEL SECURITY;
COMMENT ON TABLE learn_improvements IS '学習の強化の記録（何を・なぜ・どう直した・効くはずの所・確かめ方）。仕組みの話だけ。2026-11-14 竹内さん承認';

-- conversations.deepseek_cutoff_at: 申込以降→申込前に切り替えた時刻（2026-09-26 竹内「申込の間の部分は DeepSeek に渡さず、
--   申込落ちてステータスを切り替えたら、切り替えたところ以降渡せば個人情報防げる」）。DeepSeek に渡すのはこの時刻より後だけ（app/lib/post-apply.ts deepseekSafeCutoff）。
--   ⚠ 消えない列: 前に進めても消さない。次に申込以降から戻した時だけ新しくなる（旧の線 status_manual_back_at は前進で null に戻り、20会話で線が消えていた）。
--   書くのはトリガー1か所（stamp_deepseek_cutoff）: 画面の状態変更・「申込以降」の解除・審査管理からの同期・スクリプトなど、どの経路の更新でも同じ判定で付く。
--   申込以降だったか = 更新前の status が申込以降（DRAFT_SKIP_STATUSES と同じ8値）／印 is_post_apply／AIX【申込へ】・本人確認書類・収入証明書の
--   最後の記録が前の線（この列・status_manual_back_at の新しい方）以後（resolvePostApply と同じ向き・同時刻は申込中）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS deepseek_cutoff_at TIMESTAMPTZ;
CREATE OR REPLACE FUNCTION stamp_deepseek_cutoff()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  skip TEXT[] := ARRAY['applying','application','screening','contract','closed_won','closed_lost','lost','approved'];
  was_post BOOLEAN;
  prev_line TIMESTAMPTZ;
  last_rec TIMESTAMPTZ;
BEGIN
  -- 更新後も申込以降（status・印）なら線は引かない
  IF COALESCE(NEW.status, '') = ANY(skip) OR COALESCE(NEW.is_post_apply, FALSE) THEN RETURN NEW; END IF;
  -- 戻す操作か: 更新前が申込以降の status・印／戻しの印を新しく付けた
  was_post := COALESCE(OLD.status, '') = ANY(skip) OR COALESCE(OLD.is_post_apply, FALSE);
  IF NOT was_post THEN
    IF NEW.status_manual_back_at IS NULL OR NEW.status_manual_back_at IS NOT DISTINCT FROM OLD.status_manual_back_at THEN RETURN NEW; END IF;
    prev_line := GREATEST(OLD.deepseek_cutoff_at, OLD.status_manual_back_at);
    SELECT GREATEST(
      (SELECT MAX(created_at) FROM aix_usage_logs WHERE conversation_id = NEW.id AND aix_type = 'application_push'),
      (SELECT MAX(created_at) FROM messages WHERE conversation_id = NEW.id AND sender = 'customer' AND image_type IN ('id_document', 'income_document'))
    ) INTO last_rec;
    was_post := last_rec IS NOT NULL AND (prev_line IS NULL OR last_rec >= prev_line);
  END IF;
  IF was_post THEN NEW.deepseek_cutoff_at := now(); END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER trg_conversations_deepseek_cutoff
BEFORE UPDATE OF status, is_post_apply, status_manual_back_at ON conversations
FOR EACH ROW EXECUTE FUNCTION stamp_deepseek_cutoff();

-- apply_period_summaries: 申込期間のまとめ（個人情報なし）（2026-09-27 竹内「申込中の部分はクロードに切り替えて要約して…
--   ステータスを切り替えた時に連動してクロードが申込期間の部分を要約して DeepSeek に渡す仕組み」）。
--   1会話1行（戻すたびに作り直す＝cutoff_at が conversations.deepseek_cutoff_at と違えば古い）。作るのは app/lib/apply-period-summary-server.ts
--   （brain-sweep・返信生成の after）。DeepSeek に渡すのは status='ok' の block だけ。検査で引っかかった物（rejected）は本文を残さず理由の種類だけ
CREATE TABLE IF NOT EXISTS apply_period_summaries (
  conversation_id TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
  cutoff_at TIMESTAMPTZ NOT NULL,
  period_start TIMESTAMPTZ,
  status TEXT NOT NULL,
  block TEXT,
  summary_json JSONB,
  reject_reasons TEXT[],
  model TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  message_count INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2026-09-27 竹内「ピッカー選択した部分の記録はない状態なのか／無ければそこも作っておく」:
--   aix_usage_logs に画面で選んだピッカー・入力値（check_pattern / app_sub_mode / send_mode 以外）を1つの jsonb で残す。
--   鍵と選択肢は app/lib/aix-pickers.ts の AIX_PICKERS（書くのは /api/log-aix-usage の sanitizePickerChoices）
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS picker_choices JSONB DEFAULT NULL;

-- 2026-10-01 竹内「AIX 開いたら、確認した要件以外は全てセットされていて、スタッフは確認したことだけ入れたら良い」:
--   AIX を開いた時に自動で入れた欄（物件名・エリア・保証会社名・物件ピックアップの種類）と出所・そのまま使ったか（kept）。
--   形は app/lib/aix-prefill.ts の summarizePrefillUse（書くのは /api/log-aix-usage の sanitizePrefill）。当たりの低い欄から直す
ALTER TABLE aix_usage_logs ADD COLUMN IF NOT EXISTS prefill JSONB DEFAULT NULL;

-- 2026-10-01 竹内「いっかい今はとめておく」: 拡張の自動の物件検索の一時停止（1行だけ）。paused=true の間は
--   /api/automation/pending が指示を渡さず・/api/cron/auto-property-search が積まない。再開は UPDATE automation_settings SET paused=false
CREATE TABLE IF NOT EXISTS automation_settings (id INT PRIMARY KEY DEFAULT 1, paused BOOLEAN NOT NULL DEFAULT false, note TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT automation_settings_one_row CHECK (id = 1));
INSERT INTO automation_settings (id, paused) VALUES (1, false) ON CONFLICT (id) DO NOTHING;

-- ── 拡張の心拍と「今の画面」（2026-09-29 v2.5.40 竹内「なぜ固まっているのか」「画面開いているのも目で見ることができるのが理想」）──
-- 9/29: 検索は 10:57 に終わっていて帯が残っていただけ・16:32 の午後の便の見送りは v2.5.38 より前の拡張（再読み込みしていない PC）。
--   「その PC が今どの版で何をしているか」が分からず後から推すしかなかった → 心拍・拾った版・画面の写真を残す。
-- automation_commands.picked_ext_version / picked_install_id: pending で claim した拡張の版と PC（x-ext-version / x-ext-install）
ALTER TABLE automation_commands ADD COLUMN IF NOT EXISTS picked_ext_version TEXT;
ALTER TABLE automation_commands ADD COLUMN IF NOT EXISTS picked_install_id TEXT;
-- extension_devices: PC ごと1行（拡張が初回に作る UUID）を1分ごとの心拍で上書き（書き手 app/lib/extension-snapshots-server.ts heartbeatAndPoll）
CREATE TABLE IF NOT EXISTS extension_devices (
  install_id TEXT PRIMARY KEY,
  device_label TEXT,
  ext_version TEXT,
  mode TEXT,
  batch_running BOOLEAN NOT NULL DEFAULT false,
  batch_command_id TEXT,
  batch_started_at TIMESTAMPTZ,
  last_progress_at TIMESTAMPTZ,
  current_customer_id TEXT,
  current_site TEXT,
  waiting_for TEXT,
  can_capture BOOLEAN NOT NULL DEFAULT false,
  staff_mode BOOLEAN NOT NULL DEFAULT false,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- extension_snapshots: kind=request（画面から「今の画面を撮る」）／result（拡張が撮った物: タブごとの写真の URL・ページの文字・拡張の状態・ログの末尾）。
--   写真は Vercel Blob（ext-snapshots/・推測できない名前）。14日で行も写真も消す（/api/cron/search-audit-sweep）。
--   ⚠ 写真・帯の文にお客様の名前が入るので RLS 有効・ポリシーなし＝サービスロールだけ。DeepSeek の見立てには渡さない
CREATE TABLE IF NOT EXISTS extension_snapshots (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  kind TEXT NOT NULL CHECK (kind IN ('request', 'result')),
  status TEXT CHECK (status IS NULL OR status IN ('requested', 'done', 'error')),
  trigger TEXT CHECK (trigger IS NULL OR trigger IN ('stall', 'pass_deadline', 'waiter_timeout', 'fill_timeout', 'request', 'run_end')),
  request_id BIGINT,
  requested_by TEXT,
  install_id TEXT,
  device_label TEXT,
  ext_version TEXT,
  mode TEXT,
  batch_command_id TEXT,
  audit_run_id TEXT,
  property_customer_id TEXT,
  band_text TEXT,
  can_capture BOOLEAN,
  tabs JSONB,
  stall JSONB,
  log_tail JSONB,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_extension_snapshots_created ON extension_snapshots(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_extension_snapshots_install ON extension_snapshots(install_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_extension_snapshots_requested ON extension_snapshots(created_at) WHERE kind = 'request';
CREATE INDEX IF NOT EXISTS idx_extension_snapshots_request_id ON extension_snapshots(request_id) WHERE request_id IS NOT NULL;
ALTER TABLE extension_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE extension_snapshots ENABLE ROW LEVEL SECURITY;

-- ── 見張り（2026-09-29 竹内「拡張ツールでひらいているページの画面をみて判断できる事もできるのか？」・app/lib/screen-watch*.ts）──
-- search_audits: intent（ブレインの意図を1つの形に・started の後）／expect（別の道で出した期待）／decision_drift（決め方のズレ）／
--   watch（見張りの印: ラベル・動き・自動の広げてを止める block_widen・★物件出し★の⚠の1行 notice）
ALTER TABLE search_audits ADD COLUMN IF NOT EXISTS intent JSONB;
ALTER TABLE search_audits ADD COLUMN IF NOT EXISTS expect JSONB;
ALTER TABLE search_audits ADD COLUMN IF NOT EXISTS decision_drift JSONB;
ALTER TABLE search_audits ADD COLUMN IF NOT EXISTS watch JSONB;
-- screen_watch_events: 要所ごとに1行（①決定論 det_*・②Jev jev_*（影の間は記録だけ）・③DeepSeek ds_*・④裁定 arbiter・動き・費用・予算の状態）。
--   material は仮名化済みの小さな材料だけ（名前は入れない）。outcome は24時間後に見回りが結ぶ（hit／false_alarm／miss／ok）
--   jev_shadow_logs は conversation_id が NOT NULL なので使わない（同じ型で列に持つ）
CREATE TABLE IF NOT EXISTS screen_watch_events (
  id BIGSERIAL PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), jst_date DATE NOT NULL,
  run_id TEXT, command_id TEXT, install_id TEXT, property_customer_id TEXT, site TEXT,
  checkpoint TEXT NOT NULL CHECK (checkpoint IN ('filled','results','done','stall')),
  det_label TEXT, det_rules TEXT[], det_hard BOOLEAN,
  jev_label TEXT, jev_prob DOUBLE PRECISION, jev_ms INT, jev_mode TEXT,
  ds_label TEXT, ds_image BOOLEAN, ds_note TEXT, arbiter JSONB,
  final_label TEXT NOT NULL, action TEXT, action_reason TEXT,
  budget_state TEXT CHECK (budget_state IS NULL OR budget_state IN ('ok','capped','no_key')), cost_usd NUMERIC(10,6),
  material JSONB,
  outcome TEXT, outcome_detail JSONB, outcome_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_sw_events_created ON screen_watch_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sw_events_run ON screen_watch_events(run_id);
CREATE INDEX IF NOT EXISTS idx_sw_events_day_label ON screen_watch_events(jst_date, final_label);
CREATE INDEX IF NOT EXISTS idx_sw_events_outcome_pending ON screen_watch_events(created_at) WHERE outcome IS NULL;
CREATE INDEX IF NOT EXISTS idx_sw_events_customer_site ON screen_watch_events(property_customer_id, site, created_at DESC);
-- screen_watch_settings: 自動で調整する線（件数の幅の倍率・Jev から DeepSeek に回す線）の版。active は1つ（前の版は retired）
CREATE TABLE IF NOT EXISTS screen_watch_settings (
  id BIGSERIAL PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','active','retired')),
  thresholds JSONB NOT NULL, backtest JSONB, reason TEXT
);
ALTER TABLE screen_watch_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE screen_watch_settings ENABLE ROW LEVEL SECURITY;

-- ── LINE の見張り 1段目（2026-10-01 竹内「LINE の監視の部分にうつる、自動で行って YUMA でテスト」・設計 line-watch-design.md §3.1）──
-- 控えるだけ・送信には触らない・LLM なし。本番に流す SQL と止め方・外し方は scripts/line-watch-migration.sql（この節と一字一句同じ・scripts/line-watch-trigger-selftest.mjs が照らす）
-- line_watch_settings: 見張りの設定（1行だけ）。capture_enabled=false でトリガーは何もしない（最初に読む）
CREATE TABLE IF NOT EXISTS line_watch_settings (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  capture_enabled BOOLEAN NOT NULL DEFAULT true,
  note TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO line_watch_settings (id, capture_enabled) VALUES (1, true) ON CONFLICT (id) DO NOTHING;

-- line_watch_turns: お客様の番1つにつき1行（「その時 AI が出していた案」の控え）。
--   番の鍵 = 連投の最初のお客様の発言（最後のスタッフの発言より後で一番古い物）。連投が続くと customer_last_at だけ進む（同じ行）。
--   案（1段目・トリガーが書く）: 下書きの最初と最後・作り直した回数・印（[AIX誘導中] 等）・ブレインの判断・最終チェックの指摘（段つきで小さく）・検索の手掛かり
--   実際（2段目の cron が書く）・自動（3段目〜）の列は今は空
--   ※ 外部キーは付けない（トリガーを軽く・会話を消す時に止めない）。消えた会話の行は2段目の掃除で消す
CREATE TABLE IF NOT EXISTS line_watch_turns (
  id BIGSERIAL PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  customer_turn_at TIMESTAMPTZ NOT NULL,
  customer_last_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  conv_status TEXT,
  draft_first TEXT,
  draft_first_at TIMESTAMPTZ,
  draft_last TEXT,
  draft_last_at TIMESTAMPTZ,
  draft_versions INT NOT NULL DEFAULT 0,
  draft_sentinel TEXT,
  draft_sentinel_at TIMESTAMPTZ,
  brain_action TEXT,
  brain_check_pattern TEXT,
  brain_reply_mode TEXT,
  brain_analyzed_msg_ts TIMESTAMPTZ,
  scene_evidence TEXT,
  brain_at TIMESTAMPTZ,
  brain_versions INT NOT NULL DEFAULT 0,
  search_hint JSONB,
  tpo_label TEXT,
  scene_key TEXT,
  final_check JSONB,
  final_check_at TIMESTAMPTZ,
  staff_first_at TIMESTAMPTZ,
  staff_texts JSONB,
  staff_aix JSONB,
  decision_id UUID,
  verdict TEXT CHECK (verdict IS NULL OR verdict IN ('same', 'same_meaning', 'partial', 'different', 'na')),
  verdict_detail JSONB,
  draft_ready_before_staff BOOLEAN,
  evaluated_at TIMESTAMPTZ,
  auto_eligible JSONB,
  auto_sent BOOLEAN,
  auto_review TEXT,
  UNIQUE (conversation_id, customer_turn_at)
);
CREATE INDEX IF NOT EXISTS idx_line_watch_turns_turn ON line_watch_turns(customer_turn_at DESC);
CREATE INDEX IF NOT EXISTS idx_line_watch_turns_updated ON line_watch_turns(updated_at DESC);
-- ~~旧: RLS は他の表と同じく無効~~ → 2026-10-21 サーバーだけの表（サーバーは service_role）なので RLS を入れる。DISABLE の行は消した

-- capture_line_watch_turn: conversations の ai_draft・ai_draft_check・suggested_aix_meta が変わった時に番の行へ控える。
--   安全の決まり（最重要）: 中で何が失敗しても元の更新（conversations）を止めない
--   ①全体を BEGIN … EXCEPTION WHEN OTHERS（＋ query_canceled）で包み、警告を出して何もしない
--   ②行ロックの待ちは 200ms まで（lock_timeout・待てなければ控えを諦める）
--   ③重い処理なし: messages を会話の索引で2回引くだけ・JSON は小さく切る（下書き 4,000字・指摘 30件・証拠 120字）
--   ④SECURITY DEFINER（公開キーの更新でも表の権限・RLS に左右されない）・search_path 固定
--   ⑤AFTER トリガー（元の行は書き換えない・戻り値は使われない）
CREATE OR REPLACE FUNCTION capture_line_watch_turn()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public SET lock_timeout = '200ms' AS $$
DECLARE
  v_enabled BOOLEAN;
  v_last_staff TIMESTAMPTZ;
  v_turn TIMESTAMPTZ;
  v_last_cust TIMESTAMPTZ;
  v_draft TEXT;
  v_sentinel TEXT;
  v_check JSONB;
  v_fc JSONB;
  v_tpo TEXT;
  v_meta JSONB;
  v_brain BOOLEAN := false;
  v_ts TIMESTAMPTZ;
  v_hint JSONB;
BEGIN
  BEGIN
    SELECT capture_enabled INTO v_enabled FROM line_watch_settings WHERE id = 1;
    IF v_enabled IS DISTINCT FROM true THEN RETURN NULL; END IF;

    -- 番: 最後のスタッフの発言より後のお客様の発言（無ければ今は番が開いていない＝控えない）
    SELECT max(created_at) INTO v_last_staff FROM messages WHERE conversation_id = NEW.id AND sender <> 'customer';
    SELECT min(created_at), max(created_at) INTO v_turn, v_last_cust FROM messages
      WHERE conversation_id = NEW.id AND sender = 'customer' AND (v_last_staff IS NULL OR created_at > v_last_staff);
    IF v_turn IS NULL THEN RETURN NULL; END IF;

    -- 下書き（消した・空にした時は控えない。[AIX誘導中] 等の印は本文と分ける）
    --   2026-10-07: 画面の「表示済み」の印 __SHOWN__ は下書きでも印でもない（控えない）。
    --   以前は __SHOWN__ が draft_last を上書きし、見張りが「印だけ」(na) と数えていた（14日の返信の番の39%・本当の下書きは draft_first に残っていた）
    IF NEW.ai_draft IS DISTINCT FROM OLD.ai_draft AND btrim(COALESCE(NEW.ai_draft, '')) <> ''
       AND NEW.ai_draft !~ '^[[:space:]]*__[A-Z_]{2,30}__[[:space:]]*$' THEN
      IF NEW.ai_draft ~ '^[[:space:]]*[[][^]]{1,30}[]][[:space:]]*$' THEN
        v_sentinel := left(btrim(NEW.ai_draft), 40);
      ELSE
        v_draft := left(NEW.ai_draft, 4000);
      END IF;
    END IF;

    -- 最終チェック（指摘は段 pass つきで小さく。修正前の指摘 pre は "CODE:severity" の文字列のまま＝段は記録に無い）
    v_check := NEW.ai_draft_check;
    IF v_check IS DISTINCT FROM OLD.ai_draft_check AND jsonb_typeof(v_check) = 'object' THEN
      v_fc := jsonb_build_object(
        'ok', v_check -> 'ok',
        'issues', CASE WHEN jsonb_typeof(v_check -> 'issues') = 'array' THEN (
            SELECT COALESCE(jsonb_agg(jsonb_build_object(
              'code', s.e ->> 'code', 'pass', s.e ->> 'pass', 'severity', s.e ->> 'severity', 'evidence', left(s.e ->> 'evidence', 120))), '[]'::jsonb)
            FROM (SELECT e FROM jsonb_array_elements(v_check -> 'issues') AS e LIMIT 30) s
          ) ELSE '[]'::jsonb END,
        'pre', CASE WHEN jsonb_typeof(v_check -> 'pre_revision_issues') = 'array' THEN v_check -> 'pre_revision_issues' END,
        'first_pass', CASE WHEN jsonb_typeof(v_check -> 'first_pass_issues') = 'array' THEN v_check -> 'first_pass_issues' END,
        'passes', v_check -> 'passes_completed',
        'pass_failures', v_check -> 'pass_failures',
        'revision_count', v_check -> 'revision_count',
        'revision_exhausted', v_check -> 'revision_exhausted',
        'regen_count', v_check -> 'regen_count',
        'revision_outcome', v_check #> '{tpo_debug,revisionOutcome}',
        'final_codes', v_check #> '{tpo_debug,finalCheckCodes}',
        'text_hash', v_check -> 'checked_text_hash',
        'elapsed_ms', v_check -> 'elapsed_ms',
        -- 2026-10-21 自信の気づき（draft-confidence.ts・DRAFT_CONFIDENCE=on の時だけ値がある）: 点・段・理由を控えに残す（自信の段ごとの答え合わせ）
        'confidence', v_check -> 'confidence',
        -- 2026-11-18 作業員M（統括役の決定 11/15）: 統括の指示書の欄が下書きに入ったか（compose-brief-uptake・COMPOSE_BRIEF_UPTAKE が off でない時だけ値がある）。
        --   毎日の文の物差し（compose-prod-daily）の欄ごとの割合のため。足すだけ（今の欄は変えない）・失敗しても上の EXCEPTION で元の更新は通る
        'brief_uptake', v_check #> '{tpo_debug,brief_uptake}'
      );
      v_tpo := left(v_check #>> '{tpo_debug,tpo_label}', 300);
    END IF;

    -- ブレインの判断
    v_meta := NEW.suggested_aix_meta;
    IF v_meta IS DISTINCT FROM OLD.suggested_aix_meta AND jsonb_typeof(v_meta) = 'object' THEN
      v_brain := true;
      BEGIN
        v_ts := (v_meta ->> 'analyzed_msg_ts')::timestamptz;
      EXCEPTION WHEN OTHERS THEN
        v_ts := NULL;
      END;
      v_hint := jsonb_strip_nulls(jsonb_build_object(
        'params', CASE WHEN length((v_meta -> 'property_search_params')::text) > 4000
                       THEN jsonb_build_object('too_large', length((v_meta -> 'property_search_params')::text))
                       ELSE v_meta -> 'property_search_params' END,
        'change_type', v_meta -> 'condition_change_type',
        'change_scope', v_meta -> 'condition_change_scope'));
      IF v_hint = '{}'::jsonb THEN v_hint := NULL; END IF;
    END IF;

    IF v_draft IS NULL AND v_sentinel IS NULL AND v_fc IS NULL AND NOT v_brain THEN RETURN NULL; END IF;

    INSERT INTO line_watch_turns AS t (
      conversation_id, customer_turn_at, customer_last_at, conv_status,
      draft_first, draft_first_at, draft_last, draft_last_at, draft_versions,
      draft_sentinel, draft_sentinel_at,
      brain_action, brain_check_pattern, brain_reply_mode, brain_analyzed_msg_ts, scene_evidence, brain_at, brain_versions, search_hint,
      tpo_label, final_check, final_check_at
    ) VALUES (
      NEW.id, v_turn, v_last_cust, NEW.status,
      v_draft, CASE WHEN v_draft IS NOT NULL THEN now() END,
      v_draft, CASE WHEN v_draft IS NOT NULL THEN now() END,
      CASE WHEN v_draft IS NOT NULL THEN 1 ELSE 0 END,
      v_sentinel, CASE WHEN v_sentinel IS NOT NULL THEN now() END,
      CASE WHEN v_brain THEN left(v_meta ->> 'action', 200) END,
      CASE WHEN v_brain THEN left(v_meta ->> 'check_pattern', 200) END,
      CASE WHEN v_brain THEN left(v_meta ->> 'reply_mode', 40) END,
      v_ts,
      CASE WHEN v_brain THEN left(v_meta ->> 'scene_evidence', 500) END,
      CASE WHEN v_brain THEN now() END,
      CASE WHEN v_brain THEN 1 ELSE 0 END,
      v_hint,
      v_tpo, v_fc, CASE WHEN v_fc IS NOT NULL THEN now() END
    )
    ON CONFLICT (conversation_id, customer_turn_at) DO UPDATE SET
      customer_last_at = GREATEST(t.customer_last_at, EXCLUDED.customer_last_at),
      conv_status = EXCLUDED.conv_status,
      updated_at = now(),
      draft_first = COALESCE(t.draft_first, EXCLUDED.draft_first),
      draft_first_at = COALESCE(t.draft_first_at, EXCLUDED.draft_first_at),
      draft_last = COALESCE(EXCLUDED.draft_last, t.draft_last),
      draft_last_at = COALESCE(EXCLUDED.draft_last_at, t.draft_last_at),
      draft_versions = t.draft_versions + EXCLUDED.draft_versions,
      draft_sentinel = COALESCE(EXCLUDED.draft_sentinel, t.draft_sentinel),
      draft_sentinel_at = COALESCE(EXCLUDED.draft_sentinel_at, t.draft_sentinel_at),
      brain_action = CASE WHEN EXCLUDED.brain_versions > 0 THEN EXCLUDED.brain_action ELSE t.brain_action END,
      brain_check_pattern = CASE WHEN EXCLUDED.brain_versions > 0 THEN EXCLUDED.brain_check_pattern ELSE t.brain_check_pattern END,
      brain_reply_mode = CASE WHEN EXCLUDED.brain_versions > 0 THEN EXCLUDED.brain_reply_mode ELSE t.brain_reply_mode END,
      brain_analyzed_msg_ts = CASE WHEN EXCLUDED.brain_versions > 0 THEN EXCLUDED.brain_analyzed_msg_ts ELSE t.brain_analyzed_msg_ts END,
      scene_evidence = CASE WHEN EXCLUDED.brain_versions > 0 THEN EXCLUDED.scene_evidence ELSE t.scene_evidence END,
      brain_at = COALESCE(EXCLUDED.brain_at, t.brain_at),
      brain_versions = t.brain_versions + EXCLUDED.brain_versions,
      search_hint = CASE WHEN EXCLUDED.brain_versions > 0 THEN EXCLUDED.search_hint ELSE t.search_hint END,
      tpo_label = COALESCE(EXCLUDED.tpo_label, t.tpo_label),
      final_check = COALESCE(EXCLUDED.final_check, t.final_check),
      final_check_at = COALESCE(EXCLUDED.final_check_at, t.final_check_at);
  EXCEPTION WHEN OTHERS OR query_canceled THEN
    -- 控えは諦める（元の更新は通す）。Supabase の Postgres のログに残る
    RAISE WARNING 'capture_line_watch_turn skipped: % (%)', SQLERRM, SQLSTATE;
    RETURN NULL;
  END;
  RETURN NULL;
END;
$$;
-- 2026-10-15: DROP→CREATE を2文で流すと、毎晩の cron（300秒で時間切れ）が間で切れてトリガーが消えた（10/13 0:10〜10/15 0:10 番の記録が空）。1文の CREATE OR REPLACE にする（切れても前のトリガーが残る）
CREATE OR REPLACE TRIGGER trg_conversations_line_watch
AFTER UPDATE OF ai_draft, ai_draft_check, suggested_aix_meta ON conversations
FOR EACH ROW
WHEN (OLD.ai_draft IS DISTINCT FROM NEW.ai_draft OR OLD.ai_draft_check IS DISTINCT FROM NEW.ai_draft_check OR OLD.suggested_aix_meta IS DISTINCT FROM NEW.suggested_aix_meta)
EXECUTE FUNCTION capture_line_watch_turn();

-- ── LINE の見張り 2段目（2026-10-01 竹内「見張りの2段目おこなう」・設計 line-watch-design.md §3.2）──
-- 判定の規則の版と、画面の👍／✋（物差しの校正）の列。本番に流す SQL と外し方は scripts/line-watch-stage2-migration.sql（同じ文）
ALTER TABLE line_watch_turns ADD COLUMN IF NOT EXISTS judge_version TEXT;
ALTER TABLE line_watch_turns ADD COLUMN IF NOT EXISTS verdict_review TEXT;
ALTER TABLE line_watch_turns ADD COLUMN IF NOT EXISTS verdict_review_verdict TEXT;
ALTER TABLE line_watch_turns ADD COLUMN IF NOT EXISTS verdict_review_rule TEXT;
ALTER TABLE line_watch_turns ADD COLUMN IF NOT EXISTS verdict_review_note TEXT;
ALTER TABLE line_watch_turns ADD COLUMN IF NOT EXISTS verdict_reviewed_at TIMESTAMPTZ;
-- 未判定の番を拾う索引（毎晩の cron）・場面ごとの集計の索引
CREATE INDEX IF NOT EXISTS idx_line_watch_turns_unevaluated ON line_watch_turns(customer_turn_at) WHERE evaluated_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_line_watch_turns_scene ON line_watch_turns(scene_key, customer_turn_at DESC);
-- 2026-10-08 竹内「大丈夫」（返信の質 8巡目・記録）: その番に渡った材料の要約と、生成したが出さなかった下書き。
--   {"brain":{"blocks":{chars,empty,mode..},"rag":{knowledge:{n,err,timeout}..}},"reply":{"scene":..,"spec":..,"fetched":{sizes,empty}},"suppressed":{"draft":{reason,text}}}
--   書くのは app/lib/line-watch-materials-server.ts（トリガーではない・6,000字まで）。戻す: LINE_WATCH_MATERIALS=off
ALTER TABLE line_watch_turns ADD COLUMN IF NOT EXISTS materials JSONB;

-- conversations.call_tapped_at: お客様が「電話をかける」ボタン（AIX【電話する】→電話をかける）を最後に押した時刻（2026-10-02 竹内
--   「こっちが電話でれなくて不在だった場合 不在の通知がはいるようにする」）。LINEコールは着信が webhook に来ないので /api/call-tap で拾う。
--   トーク画面の「📞 電話ボタンが押されました」の印は、この時刻の後にスタッフの送信が無い間だけ出す（app/lib/call-tap-view.ts）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS call_tapped_at TIMESTAMPTZ;

-- ════════════════════════════════════════════════════════════════════
-- 2026-10-02 ⑯ 相場の材料（rent_observations）と区×間取りの相場（area_rent_stats）
--   竹内「物件送ってる条件から、相場感等もたまっていくので、そこも貯めていく（フランチャイズ化したらすごい事になる）」
--   ・1戸1行（branch_id＋unit_key）。検索で見つかった候補（property_candidate_pools）を入口でためる（トリガー）
--   ・お客様へ実際に届けた（sent_properties.delivery=customer）は sent_to_customer、ペット可否は property_pickups の資料から
--   ・期間で切らない（竹内「家賃はそんなに変わらない」）。お客様に数字を言うのは件数10以上（app/lib/area-rent-explain.ts）
--   ・branch_id はフランチャイズの店ごと（今は 'osaka' だけ）
-- ════════════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS rent_observations (
  id bigserial PRIMARY KEY,
  branch_id text NOT NULL DEFAULT 'osaka',
  unit_key text NOT NULL,
  property_name text,
  room_no text,
  site text,
  ward text,
  station text,
  walk_minutes integer,
  floor_plan text,
  plan_group text,
  area_sqm numeric,
  building_age integer,
  rent integer,
  admin_fee integer,
  rent_total integer,
  pet boolean,
  sent_to_customer boolean NOT NULL DEFAULT false,
  seen_count integer NOT NULL DEFAULT 1,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, unit_key)
);
CREATE INDEX IF NOT EXISTS rent_observations_ward_plan_idx ON rent_observations (branch_id, ward, plan_group);

-- 建物名＋号室の鍵（全角半角・空白・中黒・かっこを落とす）
CREATE OR REPLACE FUNCTION rent_unit_key(p_name text, p_room text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT lower(regexp_replace(normalize(coalesce(p_name, ''), NFKC), '[\\s・･()（）「」\\[\\]【】]', '', 'g'))
    || '#' || coalesce(regexp_replace(normalize(coalesce(p_room, ''), NFKC), '[^0-9A-Za-z]', '', 'g'), '')
$$;

-- 間取りのまとまり（1R/1K→1K・1DK・1LDK・2K/2DK→2DK・2LDK・3以上→3+）
CREATE OR REPLACE FUNCTION rent_plan_group(p_plan text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p IS NULL OR p = '' THEN NULL
    WHEN p ~ '^(1R|1K|1SK|ワンルーム)$' THEN '1K'
    WHEN p ~ '^1S?DK$' THEN '1DK'
    WHEN p ~ '^1S?LDK$' THEN '1LDK'
    WHEN p ~ '^2S?(K|DK)$' THEN '2DK'
    WHEN p ~ '^2S?LDK$' THEN '2LDK'
    WHEN p ~ '^[3-9]' THEN '3+'
    ELSE NULL END
  FROM (SELECT upper(regexp_replace(normalize(coalesce(p_plan, ''), NFKC), '\\s', '', 'g')) AS p) x
$$;

-- 区の書き方をそろえる（「北区」→「大阪市北区」・「大阪市北区」「門真市」「堺市北区」はそのまま）
CREATE OR REPLACE FUNCTION rent_norm_ward(p_ward text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN w IS NULL OR w = '' THEN NULL
    WHEN w ~ '^大阪市' THEN w
    WHEN w ~ '^(北|都島|福島|此花|中央|西|港|大正|天王寺|浪速|西淀川|淀川|東淀川|東成|生野|旭|城東|鶴見|阿倍野|住之江|住吉|東住吉|西成|平野)区$' THEN '大阪市' || w
    ELSE w END
  FROM (SELECT trim(normalize(coalesce(p_ward, ''), NFKC)) AS w) x
$$;

-- 候補の束（property_candidate_pools.candidates）を1戸ずつためる
CREATE OR REPLACE FUNCTION rent_observe_pool() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.candidates IS NULL OR jsonb_typeof(NEW.candidates) <> 'array' THEN RETURN NEW; END IF;
  INSERT INTO rent_observations AS o (branch_id, unit_key, property_name, room_no, site, ward, station, walk_minutes, floor_plan, plan_group, area_sqm, building_age, rent, admin_fee, rent_total, first_seen_at, last_seen_at)
  SELECT DISTINCT ON (rent_unit_key(x->>'name', x->>'room_no'))
    'osaka', rent_unit_key(x->>'name', x->>'room_no'), x->>'name', x->>'room_no', NEW.site,
    rent_norm_ward(x->>'ward'), x->>'station',
    CASE WHEN (x->>'walk_minutes') ~ '^\\d+$' THEN (x->>'walk_minutes')::int END,
    x->>'floor_plan', rent_plan_group(x->>'floor_plan'),
    CASE WHEN (x->>'area_sqm') ~ '^\\d+(\\.\\d+)?$' THEN (x->>'area_sqm')::numeric END,
    CASE WHEN (x->>'building_age') ~ '^\\d+$' THEN (x->>'building_age')::int END,
    (x->>'rent')::int,
    CASE WHEN (x->>'admin_fee_yen') ~ '^\\d+$' THEN (x->>'admin_fee_yen')::int END,
    (x->>'rent')::int + coalesce(CASE WHEN (x->>'admin_fee_yen') ~ '^\\d+$' THEN (x->>'admin_fee_yen')::int END, 0),
    coalesce(NEW.sent_at, now()), coalesce(NEW.sent_at, now())
  FROM jsonb_array_elements(NEW.candidates) x
  WHERE coalesce(x->>'name', '') <> '' AND (x->>'rent') ~ '^\\d+$' AND (x->>'rent')::int BETWEEN 10000 AND 2000000
  ON CONFLICT (branch_id, unit_key) DO UPDATE SET
    rent = EXCLUDED.rent, admin_fee = EXCLUDED.admin_fee, rent_total = EXCLUDED.rent_total,
    ward = coalesce(EXCLUDED.ward, o.ward), station = coalesce(EXCLUDED.station, o.station),
    walk_minutes = coalesce(EXCLUDED.walk_minutes, o.walk_minutes), floor_plan = coalesce(EXCLUDED.floor_plan, o.floor_plan),
    plan_group = coalesce(EXCLUDED.plan_group, o.plan_group), area_sqm = coalesce(EXCLUDED.area_sqm, o.area_sqm),
    building_age = coalesce(EXCLUDED.building_age, o.building_age),
    seen_count = o.seen_count + 1, last_seen_at = greatest(o.last_seen_at, EXCLUDED.last_seen_at),
    first_seen_at = least(o.first_seen_at, EXCLUDED.first_seen_at);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- 相場の材料は付け足し。候補の記録そのものは止めない
  RAISE WARNING 'rent_observe_pool: %', SQLERRM;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER rent_observe_pool_trg AFTER INSERT OR UPDATE OF candidates ON property_candidate_pools
  FOR EACH ROW EXECUTE FUNCTION rent_observe_pool();

-- お客様へ実際に届けた物件: rent_observe_sent と rent_observe_sent_trg の正本は下の「お客様へ届けた（手順1の rent_observe_sent に段と経路を足す）」だけ
--   （2026-10-17: ここにあった古い版を外した。毎晩「古い版→新しい版」に作り直し、間に止まると古い版＝段なし・INSERT だけのまま残るため）

-- 資料のペット可否（property_pickups.equipment.facts.pet: s=ok＝可・相談／ng＝不可）
CREATE OR REPLACE FUNCTION rent_observe_pickup_pet() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE s text;
BEGIN
  s := NEW.equipment->'facts'->'pet'->>'s';
  IF s IN ('ok', 'ng') THEN
    UPDATE rent_observations SET pet = (s = 'ok')
      WHERE branch_id = 'osaka' AND unit_key = rent_unit_key(NEW.property_name, NEW.room_no);
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'rent_observe_pickup_pet: %', SQLERRM;
  RETURN NEW;
END;
$$;
-- rent_observe_pickup_pet_trg は rent_observe_pickup_trg（下）に置き換え済み。2026-10-17: ここで毎晩作って下で消すのをやめた（間に止まると2つ動く）

-- 区×間取りの相場（管理費込み・期間で切らない）。p_pet=true はペット可（相談含む）が分かる戸だけ
CREATE OR REPLACE FUNCTION area_rent_stats(p_branch text DEFAULT 'osaka', p_ward text DEFAULT NULL, p_plan text DEFAULT NULL, p_pet boolean DEFAULT NULL)
RETURNS TABLE (ward text, plan_group text, n bigint, p25 integer, p50 integer, p75 integer, n_sent bigint, first_seen timestamptz, last_seen timestamptz)
LANGUAGE sql STABLE AS $$
  SELECT o.ward, o.plan_group, count(*)::bigint,
    (percentile_cont(0.25) WITHIN GROUP (ORDER BY o.rent_total))::int,
    (percentile_cont(0.5) WITHIN GROUP (ORDER BY o.rent_total))::int,
    (percentile_cont(0.75) WITHIN GROUP (ORDER BY o.rent_total))::int,
    count(*) FILTER (WHERE o.sent_to_customer)::bigint,
    min(o.first_seen_at), max(o.last_seen_at)
  FROM rent_observations o
  WHERE o.branch_id = p_branch AND o.rent_total IS NOT NULL AND o.ward IS NOT NULL AND o.plan_group IS NOT NULL
    AND (p_ward IS NULL OR o.ward = p_ward) AND (p_plan IS NULL OR o.plan_group = p_plan) AND (p_pet IS NULL OR o.pet = p_pet)
  GROUP BY o.ward, o.plan_group
$$;

-- ════════════════════════════════════════════════════════════════════
-- 2026-10-02 ⑯ 手順2: rent_observations に部屋の条件の列（売上サポの資料＝property_pickups から埋める）
--   竹内「物件ピックアップで送る物件や物件オススメで送る物件から学べれるから、その家賃や築年数などお部屋の条件に対しての相場や、知識がそこを強化していく」
--   ・将来のポータル（別プロジェクト）でも使えるよう、列は COMMENT で説明する。LINE の会話・お客様の情報は持たない
--   ・使われ方の段（usage_rank は上げるだけ）: 0 candidate＝検索で見つかっただけ／1 judged＝売上サポで判定／2 brain_star＝ブレインの🌟／
--     3 staff_sent＝スタッフがお客様へ届けた（ピックアップ・物件オススメ・画像）／4 customer_interested＝お客様が興味あり
--   ・元付業者は資料から構造化して読めていない（0%）ので列を作らない
-- ════════════════════════════════════════════════════════════════════
ALTER TABLE rent_observations ADD COLUMN IF NOT EXISTS built_year integer;
ALTER TABLE rent_observations ADD COLUMN IF NOT EXISTS floor integer;
ALTER TABLE rent_observations ADD COLUMN IF NOT EXISTS total_floors integer;
ALTER TABLE rent_observations ADD COLUMN IF NOT EXISTS structure text;
ALTER TABLE rent_observations ADD COLUMN IF NOT EXISTS deposit_months numeric;
ALTER TABLE rent_observations ADD COLUMN IF NOT EXISTS key_money_months numeric;
ALTER TABLE rent_observations ADD COLUMN IF NOT EXISTS equipment jsonb;
ALTER TABLE rent_observations ADD COLUMN IF NOT EXISTS ad_yen integer;
ALTER TABLE rent_observations ADD COLUMN IF NOT EXISTS usage_rank smallint NOT NULL DEFAULT 0;
ALTER TABLE rent_observations ADD COLUMN IF NOT EXISTS usage_stage text NOT NULL DEFAULT 'candidate';
ALTER TABLE rent_observations ADD COLUMN IF NOT EXISTS sent_channel text;
ALTER TABLE rent_observations ADD COLUMN IF NOT EXISTS pickup_id bigint;
ALTER TABLE rent_observations ADD COLUMN IF NOT EXISTS attrs_at timestamptz;

COMMENT ON TABLE rent_observations IS '部屋ごとの家賃と条件の観測（1戸1行・branch_id＋unit_key）。相場・条件と家賃の関係の材料。LINE の会話・お客様の情報は持たない';
COMMENT ON COLUMN rent_observations.branch_id IS 'フランチャイズの店（今は osaka）';
COMMENT ON COLUMN rent_observations.unit_key IS '建物名＋号室の鍵（rent_unit_key: NFKC・空白・中黒・かっこを落とした小文字＋#＋号室の英数字）';
COMMENT ON COLUMN rent_observations.ward IS '区・市（大阪市◯◯区・◯◯市）';
COMMENT ON COLUMN rent_observations.station IS '最寄り駅（資料の1行目の駅）';
COMMENT ON COLUMN rent_observations.walk_minutes IS '最寄り駅から徒歩（分）';
COMMENT ON COLUMN rent_observations.plan_group IS '間取りのまとまり（1K＝1R/1K・1DK・1LDK・2DK＝2K/2DK・2LDK・3+）';
COMMENT ON COLUMN rent_observations.area_sqm IS '専有面積（㎡）';
COMMENT ON COLUMN rent_observations.building_age IS '築年数（年・観測した時点）';
COMMENT ON COLUMN rent_observations.built_year IS '築年（西暦）';
COMMENT ON COLUMN rent_observations.floor IS '所在階';
COMMENT ON COLUMN rent_observations.total_floors IS '建物の階数';
COMMENT ON COLUMN rent_observations.structure IS '構造（RC・SRC・鉄骨・軽量鉄骨・木造 等・資料の書き方）';
COMMENT ON COLUMN rent_observations.rent IS '賃料（円）';
COMMENT ON COLUMN rent_observations.admin_fee IS '管理費・共益費（円）';
COMMENT ON COLUMN rent_observations.rent_total IS '賃料＋管理費（円）＝相場はこれで数える';
COMMENT ON COLUMN rent_observations.deposit_months IS '敷金（月数）';
COMMENT ON COLUMN rent_observations.key_money_months IS '礼金（月数）';
COMMENT ON COLUMN rent_observations.equipment IS '設備（キー: true＝あり／false＝なし・資料で分からない物は持たない）: autolock bath_toilet washbasin delivery_box pet laundry_in elevator aircon net_free bath_dryer washlet city_gas system_kitchen two_person corner balcony monitor_intercom reheating walk_in_closet counter_kitchen parking';
COMMENT ON COLUMN rent_observations.pet IS 'ペット可（相談含む）＝true・不可＝false・不明＝null';
COMMENT ON COLUMN rent_observations.ad_yen IS '広告料（円・社内のみ・お客様や外部に出さない）';
COMMENT ON COLUMN rent_observations.usage_rank IS '使われ方の段（上げるだけ）: 0 candidate 1 judged 2 brain_star 3 staff_sent 4 customer_interested';
COMMENT ON COLUMN rent_observations.usage_stage IS 'usage_rank の名前';
COMMENT ON COLUMN rent_observations.sent_channel IS 'お客様へ届けた経路（pickup・recommendation・staff_image 等・sent_properties.channel）';
COMMENT ON COLUMN rent_observations.sent_to_customer IS 'お客様へ届けた（グループ共有・物件確認・見積書は数えない）';
COMMENT ON COLUMN rent_observations.first_seen_at IS '最初に見た日時（相場は期間で切らないが日付は残す）';
COMMENT ON COLUMN rent_observations.last_seen_at IS '最後に見た日時';
COMMENT ON COLUMN rent_observations.attrs_at IS '部屋の条件の列を資料から埋めた日時';

-- 使われ方の段の名前
CREATE OR REPLACE FUNCTION rent_usage_stage(p_rank integer) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_rank WHEN 4 THEN 'customer_interested' WHEN 3 THEN 'staff_sent' WHEN 2 THEN 'brain_star' WHEN 1 THEN 'judged' ELSE 'candidate' END
$$;

-- 資料の設備（equipment.facts の s=ok/ng）→ {キー: true/false}
CREATE OR REPLACE FUNCTION rent_equipment_of(p_facts jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT nullif(coalesce(jsonb_object_agg(k, (p_facts->k->>'s') = 'ok') FILTER (WHERE (p_facts->k->>'s') IN ('ok', 'ng')), '{}'::jsonb), '{}'::jsonb)
  FROM unnest(ARRAY['autolock','bath_toilet','washbasin','delivery_box','pet','laundry_in','elevator','aircon','net_free','bath_dryer','washlet','city_gas','system_kitchen','two_person','corner','balcony','monitor_intercom','reheating','walk_in_closet','counter_kitchen','parking']) AS k
  WHERE p_facts IS NOT NULL AND jsonb_typeof(p_facts) = 'object'
$$;

-- 売上サポの行（資料を読んだ物）→ 部屋の条件の列を埋める・無い部屋は足す・使われ方の段を上げる
-- 2026-11-27 作業員L（台帳 #826・統括役の決め）: 前の版はここにあったが、下（is_exam_conversation の後）の CREATE OR REPLACE が毎回勝つ＝前の版を消して後の版だけ残す（後の版＝前の版＋試験の会話の1行）

-- 1行ずつの関数（埋め戻し: SELECT rent_observe_pickup_apply(p) FROM property_pickups p ORDER BY created_at）
CREATE OR REPLACE FUNCTION rent_observe_pickup() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM rent_observe_pickup_apply(NEW);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'rent_observe_pickup: %', SQLERRM;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS rent_observe_pickup_pet_trg ON property_pickups;
CREATE OR REPLACE TRIGGER rent_observe_pickup_trg AFTER INSERT OR UPDATE OF equipment, terms, status, sent_at, recommended, location ON property_pickups
  FOR EACH ROW EXECUTE FUNCTION rent_observe_pickup();

-- お客様へ届けた（手順1の rent_observe_sent に段と経路を足す）・興味ありは段4
-- 2026-11-27 作業員L（台帳 #826）: rent_observe_sent の前の版も同じ（後の版＝前の版＋試験の会話の1行）。トリガー rent_observe_sent_trg は関数の後の版の直後へ移した（新しい DB でも関数が先に在る）

-- ════════════════════════════════════════════════════════════════════
-- 2026-10-02 ⑯ 手順4b: property_search_knowledge を「整理済みの物件検索の知識」の置き場に（8/22 に作られ0行・どこからも使われていなかった）
--   書くのは決定論の組み立てだけ（app/lib/property-search-knowledge-server.ts・LLM なし）。読むのは物件検索のブレイン（property-brain-rag）と resolve-area。
--   kind: desired_to_delivered＝お客様の希望の駅・区 → スタッフが実際にお客様へ届けた部屋の駅・区（人数つき・申込に進んだ人の分も）
--         area_restatement＝お客様のエリアの言い直し（前 → 後・人数・申込に進んだか）
--   is_current=false＋retired_reason で退役（消さない）。last_used_at・use_count＝読まれた記録（手順5 の整理で使う）
-- ════════════════════════════════════════════════════════════════════
ALTER TABLE property_search_knowledge ADD COLUMN IF NOT EXISTS branch_id text NOT NULL DEFAULT 'osaka';
ALTER TABLE property_search_knowledge ADD COLUMN IF NOT EXISTS kind text;
ALTER TABLE property_search_knowledge ADD COLUMN IF NOT EXISTS key text;
ALTER TABLE property_search_knowledge ADD COLUMN IF NOT EXISTS payload jsonb;
ALTER TABLE property_search_knowledge ADD COLUMN IF NOT EXISTS evidence_count integer NOT NULL DEFAULT 0;
ALTER TABLE property_search_knowledge ADD COLUMN IF NOT EXISTS is_current boolean NOT NULL DEFAULT true;
ALTER TABLE property_search_knowledge ADD COLUMN IF NOT EXISTS retired_reason text;
ALTER TABLE property_search_knowledge ADD COLUMN IF NOT EXISTS source text;
ALTER TABLE property_search_knowledge ADD COLUMN IF NOT EXISTS last_used_at timestamptz;
ALTER TABLE property_search_knowledge ADD COLUMN IF NOT EXISTS use_count integer NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS property_search_knowledge_kind_key_current ON property_search_knowledge (branch_id, kind, key) WHERE is_current;
COMMENT ON COLUMN property_search_knowledge.kind IS 'desired_to_delivered（希望の駅・区→スタッフが届けた駅・区）／area_restatement（エリアの言い直し）';
COMMENT ON COLUMN property_search_knowledge.key IS 'station:<駅のまとまりの代表> または ward:<区・市>';
COMMENT ON COLUMN property_search_knowledge.payload IS '集計（人数・部屋数・届けた駅/区の人数・申込に進んだ人の駅/区）。お客様の名前・発言は持たない';
COMMENT ON COLUMN property_search_knowledge.evidence_count IS '根拠の人数（お客様の数）';

-- 読まれた記録（1回の読みでまとめて数える）
CREATE OR REPLACE FUNCTION psk_mark_used(p_ids uuid[]) RETURNS void
LANGUAGE sql AS $$
  UPDATE property_search_knowledge SET last_used_at = now(), use_count = use_count + 1 WHERE id = ANY(p_ids)
$$;

-- ── 設計知見の整理（2026-10-06 竹内「設計知見の更新や成長はツールを完成させるにあたってかなり重要」・⑯）──
--   退役は消さない: is_current=false に、なぜ・どの行に上書きされたか・いつ・誰が を残す（app/lib/design-knowledge-curation.ts）
ALTER TABLE system_design_thinking ADD COLUMN IF NOT EXISTS retired_reason TEXT;
ALTER TABLE system_design_thinking ADD COLUMN IF NOT EXISTS superseded_by UUID;
ALTER TABLE system_design_thinking ADD COLUMN IF NOT EXISTS retired_at TIMESTAMPTZ;
ALTER TABLE system_design_thinking ADD COLUMN IF NOT EXISTS retired_by TEXT;
COMMENT ON COLUMN system_design_thinking.retired_reason IS '非現行にした理由（重複・竹内さんの決定で古くなった 等）';
COMMENT ON COLUMN system_design_thinking.superseded_by IS 'この行を上書きした新しい行の id（重複なら残した行）';
COMMENT ON COLUMN system_design_thinking.retired_at IS '非現行にした時刻';
COMMENT ON COLUMN system_design_thinking.retired_by IS '非現行にした仕組み（kb-curate:duplicate／kb-curate:decision／kb-retire 等）';
-- 分野ごとの「今の決まり」のまとめ（返信・AIX・ブレイン・物件検索・拡張・見積書・内覧・費用・要確認）。毎週作り直す
CREATE TABLE IF NOT EXISTS design_rules_digest (
  area TEXT PRIMARY KEY,
  markdown TEXT NOT NULL,
  row_ids UUID[] NOT NULL DEFAULT '{}',
  review JSONB,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE design_rules_digest IS '設計知見の分野ごとの今の決まり（現行の行だけ・元の行の id 付き）。/api/cron/design-knowledge と scripts/kb-curate.ts が作る';
COMMENT ON COLUMN design_rules_digest.review IS '要確認の一覧（area=要確認 の行だけ）: [{kind, ids, relation, note}]';
-- 設計知見の RAG（2026-10-06 竹内「設計知見ひっぱるときRAG検索いれたらどうか」・⑯）:
--   embedding は 題＋本文＋根拠＋札 の text-embedding-3-small（app/lib/design-knowledge-rag.ts kbEmbeddingInput）。embedding_hash＝その文の指紋（文が変わったら埋め直す）
--   ivfflat の索引は空の表で作られていて区画（lists=100）が意味を持たない＋現行で絞ると近い行を取りこぼす（設計知見「pgvector の落とし穴」①②）。
--   1,400行なら全件比較で数 ms → 索引を外し、全件比較（厳密）の関数で引く
ALTER TABLE system_design_thinking ADD COLUMN IF NOT EXISTS embedding_hash TEXT;
COMMENT ON COLUMN system_design_thinking.embedding_hash IS 'embedding を作った文（題＋本文＋根拠＋札）の指紋。違えば埋め直す（scripts/kb-embed.ts）';
DROP INDEX IF EXISTS idx_system_design_thinking_embedding;
-- 2026-10-17: 10/17 の朝に本番で消えていた（毎晩の DROP の直後に 300秒の時間切れ）→ CREATE OR REPLACE だけ（戻り値は同じ）
CREATE OR REPLACE FUNCTION match_design_thinking_exact(query_embedding vector(1536), match_count INT DEFAULT 40)
RETURNS TABLE(id UUID, similarity FLOAT)
LANGUAGE sql STABLE AS $$
  SELECT dt.id, 1 - (dt.embedding <=> query_embedding) AS similarity
  FROM system_design_thinking dt
  WHERE dt.is_current = true AND dt.embedding IS NOT NULL
  ORDER BY dt.embedding <=> query_embedding
  LIMIT match_count
$$;
-- 設計知見の段（2026-10-07 竹内「設計知見もちゃんと整理して優先順位あげれる環境もつくる　そうすれば質が良くなるから」）:
--   0＝絶対・最優先（札「絶対・最優先」・竹内さんが決める）／1＝今の決まり（竹内さんの決定・原則）／2＝実装の知見（既定）／3＝事例・経緯
--   NULL は決定論の推定で並べる（app/lib/design-knowledge-priority.ts）。付与は scripts/kb-priority.ts・毎週の整理が空の行と札の食い違いを直す
ALTER TABLE system_design_thinking ADD COLUMN IF NOT EXISTS priority SMALLINT;
COMMENT ON COLUMN system_design_thinking.priority IS '段: 0=絶対・最優先 1=今の決まり 2=実装の知見 3=事例・経緯（RAG の並び・ダイジェストの順に効く）';
CREATE INDEX IF NOT EXISTS idx_system_design_thinking_priority ON system_design_thinking(priority) WHERE is_current = true;
-- 2026-11-03 作業員6 設計知見の木（竹内さん KB P1「設計知見そのものにも統括を作る」）: 上の決まりの id。親は自分より段が上か同じ・P0 の親は無し・輪にしない（kb-insert と週の整理で確かめる）
ALTER TABLE system_design_thinking
  ADD COLUMN IF NOT EXISTS parent UUID REFERENCES system_design_thinking(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS parent_by TEXT,
  ADD COLUMN IF NOT EXISTS parent_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS system_design_thinking_parent_idx ON system_design_thinking (parent) WHERE parent IS NOT NULL;
-- 売上サポの回を検索した時の条件（2026-10-06 v2.5.81・⑯）: 拡張の案内が「検索」を押した時の意図した条件（intended）と画面に入っていた値（filled）。
--   AIX の物件ピックアップの文が、時刻の窓で検索の記録を探さずに回から読む（⑰ の測り直し: 12時間以内に記録がある回は60回中15回）
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS search_conditions JSONB;
COMMENT ON COLUMN property_pickups.search_conditions IS 'この回の一覧を検索した時の条件 {v:1, site, at, complete, intended:{area_mode, station_names, city_codes, rent_min, rent_max, floor_plan, is_wide…}, filled:{rent_min, rent_max, layouts, stations, city_codes…}}（拡張 search-stamp.js）';
-- 似ている組（週の整理）: 新しい行ごとに近い現行の行（全件比較）
CREATE OR REPLACE FUNCTION design_thinking_neighbors(p_id UUID, match_count INT DEFAULT 5, min_similarity FLOAT DEFAULT 0.8)
RETURNS TABLE(id UUID, similarity FLOAT)
LANGUAGE sql STABLE AS $$
  SELECT o.id, 1 - (o.embedding <=> s.embedding) AS similarity
  FROM system_design_thinking s JOIN system_design_thinking o ON o.id <> s.id
  WHERE s.id = p_id AND s.embedding IS NOT NULL AND o.is_current = true AND o.embedding IS NOT NULL
    AND 1 - (o.embedding <=> s.embedding) >= min_similarity
  ORDER BY o.embedding <=> s.embedding
  LIMIT match_count
$$;

-- 2026-10-06 ⑫ 竹内「AIXツールひらくとき重すぎる…今全部見ている気がする」: 画面は一覧のために直近90日のメッセージ（max_rows で実は1000行・4日分）を
--   30秒ごとに丸ごと読み直していた。一覧が要るのは「会話ごとのお客様の最後の発言の時刻」と「本文の検索」だけ → 集計・検索を DB 側で
CREATE OR REPLACE FUNCTION conversation_last_customer_at()
RETURNS TABLE(conversation_id TEXT, last_customer_at TIMESTAMPTZ)
LANGUAGE sql STABLE AS $$
  SELECT DISTINCT ON (m.conversation_id) m.conversation_id, m.created_at
  FROM messages m
  WHERE m.sender = 'customer'
  ORDER BY m.conversation_id, m.created_at DESC;
$$;
CREATE OR REPLACE FUNCTION search_conversation_ids_by_message(q TEXT, max_n INT DEFAULT 300)
RETURNS TABLE(conversation_id TEXT)
LANGUAGE sql STABLE AS $$
  SELECT DISTINCT m.conversation_id
  FROM messages m
  WHERE length(trim(q)) >= 1
    AND strpos(lower(m.text), lower(trim(q))) > 0
  LIMIT greatest(1, least(max_n, 1000));
$$;
-- 2026-10-06 ⑫ 竹内（ゆいと）「物置は別での物件…ゆいとさん物件 ゆいとさん物置 と2つに分ければ拡張ツールで検索するさいも検索しやすい」:
--   1人のお客様の2つ目の探し物（物置・店舗・事務所・家族用…）は別の行（子）。会話の紐付け（conversations.property_customer_id）と line_user_id は親だけ
--   （line_user_id で引く所が多いので子には入れない）。子の名前は「ゆいと（物置）」で、拡張・一覧はそのまま別のお客様として出る
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS profile_label TEXT;
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS parent_customer_id UUID;
CREATE INDEX IF NOT EXISTS idx_property_customers_parent ON property_customers(parent_customer_id) WHERE parent_customer_id IS NOT NULL;
COMMENT ON COLUMN property_customers.profile_label IS '2つ目の探し物の種類（物置・店舗・事務所・セカンドハウス・家族用・仕事用）。住まい（主）は NULL';
COMMENT ON COLUMN property_customers.parent_customer_id IS '2つ目の探し物の行の親（同じお客様の住まいの行）。会話・LINE の紐付けは親を使う';
-- 2026-12-28 作業員W1（台帳 #2023）: 竹内さん 12/28 14時台の答え「足す（オススメ）」（問い c29277a0・KB 5e44b01f）と「第三希望の行も作る」（問い dbdf3942・KB b85c5702）
--   → 段ごとに1つは統括役の当てはめ。第二希望・第三希望の子の行（second-pref-child-server が作る）は、1人の第一希望の行に段ごとに1つだけ。列は足さない（親の id と profile_label の部分の索引）。
--   足す前に本番の重なりを数えた（12/28 15時・第二希望・第三希望の子の行 0件＝重なり 0・子の行は物置の1件だけ＝この索引の外）。当てるのは統括役の束（push の後の 00:10 の定期・push の前に統括役が重なりをもう一度数える）
CREATE UNIQUE INDEX IF NOT EXISTS uq_property_customers_pref_child ON property_customers (parent_customer_id, profile_label) WHERE parent_customer_id IS NOT NULL AND profile_label IN ('第二希望', '第三希望');

-- 2026-10-06 ⑫ 竹内（ゆいと 10月後半入居）「10月入居っていう希望が今回の場合は絶対となるので、そこも読みとれるように」:
--   要望ごとの強さ（絶対 must／強い希望 strong／できれば nice）。webhook が LINE の発言から書き、物件検索ブレインの判定・送付文・拡張が同じ値を読む（requirement-strength.ts）
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS requirement_strength JSONB;
COMMENT ON COLUMN property_customers.requirement_strength IS '要望の強さ {move_in|pet|rent_max|area: {strength: must|strong|nice, evidence, at}}。絶対に合わない物件は判定で外す候補（送らない）';

-- 2026-12-05 作業員L 2代目（竹内さんの方針 12/05 昼「行きやすい等は範囲を読み取って条件欄に入れる」・FORM_AREA_NOTE 既定 off）:
--   拡張が読む desired_area には範囲（駅・区）だけ、元の言い方と読み（「京橋行きやすいエリア（乗り換え無しの電車15分）」）はこの欄に。拡張・返信の材料は読まない
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS desired_area_note TEXT;
ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS desired_area_note_fp TEXT;
COMMENT ON COLUMN property_customers.desired_area_note IS 'エリアの元の言い方と読み（スタッフの条件欄に出すだけ）。拡張が読む desired_area は範囲の駅・区だけ（FORM_AREA_NOTE）';
COMMENT ON COLUMN property_customers.desired_area_note_fp IS 'desired_area_note を書いた時の desired_area の指紋（area-note-fresh.areaNoteFp）。今の desired_area と違えば意味の欄を出さず API は area_mode を返さない';

-- 2026-10-06 ⑫ 竹内「名前間違えているの絶対にいれない…お客さん毎に名前決まったら固定していたらこんなミス起きない」（あ・「森本様」）:
--   会話の固定の呼び名。スタッフ（人）が冒頭で2回以上呼んだ名前で自動で入る（address-name-server）・スタッフが画面で直せる。
--   生成（返信・AIX）はこの名前だけを呼び名に使い、出口（call-name-guard）で別の名前の呼びかけを直す
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS call_name TEXT;
COMMENT ON COLUMN conversations.call_name IS '固定の呼び名（「あ」「R」等・さんは付けない）。生成と出口の名前の正';

-- 2026-10-06 竹内「新着1件でお客さんささっているのは、ちゃんと決めにいっている物件」→ 物件の点の週の学習に強い材料として入れる:
--   刺さった新着1件（new-arrival-hook）の型ごとの特徴・学んだ表・スタッフの選択に当てた前後（hooked-arrival-learning-server.runHookLearning）を週の記録に残す。
--   判定の点はまだ変えない（提案だけ）。列が無い間は記録の更新だけ失敗して学習は今まで通り
ALTER TABLE scoring_learning_runs ADD COLUMN IF NOT EXISTS hook_learning JSONB;
COMMENT ON COLUMN scoring_learning_runs.hook_learning IS '刺さった新着1件の学び {materials:{snapshots,hooked,withType,fill}, learned:{cells,leans,skipped}, table, kept, dropped, evaluation:{base,withBonus,bySource,use,reason}, proposeUse}。刺さらない新着は負例にしない';

-- 会話・メッセージの変更を Realtime で届ける（画面は変わった行だけを直す。30秒ごとの丸ごとの読み直しをやめるため）
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'conversations') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'messages') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
  END IF;
END $$;

-- 2026-10-06 会話画面の「🔍 物件検索」→ 拡張のお客様の一覧の一番上へ（竹内「スマホで押しても連携して拡張ツールのお客さんの一番上に繰り上がるようにする」）
--   お客様ごとに1行（押し直すと時刻を上書き）。消す書き込みはしない: 拡張（chrome-extension/search-focus.js）が
--   「押した後に検索した・送った・24時間たった」で効いていない印として扱う。API は app/api/property-search-focus/route.ts
CREATE TABLE IF NOT EXISTS property_search_focus (
  property_customer_id UUID PRIMARY KEY REFERENCES property_customers(id) ON DELETE CASCADE,
  conversation_id UUID,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  requested_by TEXT,
  device TEXT
);
CREATE INDEX IF NOT EXISTS idx_psf_requested_at ON property_search_focus(requested_at DESC);

-- 2026-10-08 送った人（書き手）の記録（竹内「竹内のLINEか従業員のLINEかで考える方がかなり分析の質が変わる」「端末で…判断」）
--   staff_devices: ブラウザごとの端末（画面が x-staff-device で添える ID）。writer は竹内さんが1回付ける（'takeuchi'｜'employee'）
--   staff_send_log: /api/send-line-message の送信ごとに1行（LINE の message id・端末・User-Agent。IP は持たない）
--   messages.staff_writer*: 書き手。端末（device）・グループの発言者（group_speaker）・人（manual）・文の癖（style／style_context）の順に強い
--     確からしさ sure／likely／unknown。過去の通は scripts/backfill-staff-writer.ts（文の癖・app/lib/staff-writer.ts）が埋める
--   書くのは app/lib/staff-send-log-server.ts（STAFF_SEND_LOG=off で止める）と下のトリガー
CREATE TABLE IF NOT EXISTS staff_devices (
  device_id TEXT PRIMARY KEY,
  label TEXT,
  user_agent TEXT,
  writer TEXT CHECK (writer IN ('takeuchi','employee')),
  note TEXT,
  first_seen_at TIMESTAMPTZ DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ DEFAULT NOW(),
  send_count INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS staff_send_log (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  conversation_id TEXT,
  line_message_ids TEXT[] NOT NULL,
  origin TEXT,
  aix_type TEXT,
  kind TEXT,
  device_id TEXT,
  device_label TEXT,
  user_agent TEXT,
  staff_writer TEXT
);
CREATE INDEX IF NOT EXISTS idx_staff_send_log_ids ON staff_send_log USING GIN (line_message_ids);
CREATE INDEX IF NOT EXISTS idx_staff_send_log_created ON staff_send_log(created_at DESC);
ALTER TABLE messages ADD COLUMN IF NOT EXISTS sent_device_id TEXT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS staff_writer TEXT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS staff_writer_source TEXT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS staff_writer_confidence TEXT;
CREATE INDEX IF NOT EXISTS idx_messages_staff_writer ON messages(staff_writer) WHERE staff_writer IS NOT NULL;
-- messages の行が入る時（画面は送信の後に line_message_id つきで入れる）に、送信の記録から端末と書き手を写す。
--   2026-10-21 RLS: SECURITY DEFINER（作った人の権限）。画面は公開キーで messages に入れ、読む staff_send_log・staff_devices・hanbancyo_settings はサーバーだけの表（RLS あり）＝INVOKER のままだと 0 行しか読めず書き手が黙って入らない
--   グループの発言（speaker_user_id）は hanbancyo_settings の takeuchi_line_user_id／suzuki_line_user_id で決める
CREATE OR REPLACE FUNCTION fill_message_staff_writer() RETURNS trigger AS $func$
DECLARE log_row RECORD; dev_writer TEXT; tk TEXT; em TEXT;
BEGIN
  IF NEW.sender <> 'staff' OR NEW.staff_writer_source IN ('device','group_speaker','manual') THEN RETURN NEW; END IF;
  IF NEW.line_message_id IS NOT NULL AND NEW.sent_device_id IS NULL THEN
    SELECT device_id, staff_writer INTO log_row FROM staff_send_log
      WHERE line_message_ids @> ARRAY[NEW.line_message_id] ORDER BY id DESC LIMIT 1;
    IF FOUND AND log_row.device_id IS NOT NULL THEN
      NEW.sent_device_id := log_row.device_id;
      SELECT writer INTO dev_writer FROM staff_devices WHERE device_id = log_row.device_id;
      IF coalesce(dev_writer, log_row.staff_writer) IS NOT NULL THEN
        NEW.staff_writer := coalesce(dev_writer, log_row.staff_writer);
        NEW.staff_writer_source := 'device';
        NEW.staff_writer_confidence := 'sure';
      END IF;
    END IF;
  END IF;
  IF NEW.staff_writer IS NULL AND NEW.speaker_user_id IS NOT NULL THEN
    SELECT value INTO tk FROM hanbancyo_settings WHERE key = 'takeuchi_line_user_id';
    SELECT value INTO em FROM hanbancyo_settings WHERE key = 'suzuki_line_user_id';
    IF NEW.speaker_user_id = tk THEN NEW.staff_writer := 'takeuchi';
    ELSIF NEW.speaker_user_id = em THEN NEW.staff_writer := 'employee';
    END IF;
    IF NEW.staff_writer IS NOT NULL THEN NEW.staff_writer_source := 'group_speaker'; NEW.staff_writer_confidence := 'sure'; END IF;
  END IF;
  RETURN NEW;
END;
$func$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
CREATE OR REPLACE TRIGGER trg_fill_message_staff_writer BEFORE INSERT OR UPDATE OF speaker_user_id, line_message_id ON messages
  FOR EACH ROW EXECUTE FUNCTION fill_message_staff_writer();
-- 竹内さんの個人 LINE（グループの発言者・今の staff_line_user_ids の1件）。違っていれば直す
INSERT INTO hanbancyo_settings (key, value) VALUES ('takeuchi_line_user_id', 'U3d8d9e48f947d85f270da34a32413a67') ON CONFLICT (key) DO NOTHING;
-- 端末に書き手を付けた後、それまでの送信を埋め直す時（何度流してもよい）:
--   UPDATE messages m SET staff_writer = d.writer, staff_writer_source = 'device', staff_writer_confidence = 'sure'
--   FROM staff_devices d WHERE m.sent_device_id = d.device_id AND d.writer IS NOT NULL AND coalesce(m.staff_writer_source,'') <> 'manual';

-- 2026-10-08 竹内（未桜）「AI返信案がセットされていない事も多い」: 画面が下書きを「表示済み」（ai_draft='__SHOWN__'）にする時の本文と時刻の控え。
--   本文が表示した端末のメモリにしか残らず、別の端末・読み込み直しで入力欄が空になっていた。開いた時に今の番の控えなら戻す（app/lib/shown-draft-restore.ts）
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS ai_draft_shown TEXT;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS ai_draft_shown_at TIMESTAMPTZ;

-- 2026-11-15 作業員M（統括役の決定・継ぎ目②「送り済み・残りの書き戻し」）: 要件の帳面（last_brain_meta.ask_ledger）に対して、この番で実際に送った通と
--   答えた／約束した／残りの要件の id・次の通（app/lib/ask-ledger.ts の progressAfterSends）。書くのは返信と AIX の送信の後だけ（ASK_PROGRESS=on・既定 off）。
--   last_brain_meta の中に置かない（log-aix-usage とブレインがそれぞれ丸ごと書き直す＝上書きしあう）。null 可・既定なし。戻す: ALTER TABLE conversations DROP COLUMN IF EXISTS ask_progress;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS ask_progress JSONB;

-- 2026-11-21 作業員M（台帳 #101・竹内さん 11/15「お客様ごとの全体の統括」・統括役の OK）: お客様ごとの計画（app/lib/customer-plan.ts）。
--   番の部品（地図の駅・重点・狙い・次に送る物・開いている約束・要件・送った物・気持ち・探す条件）から、ブレインの番の後に1回だけ組んで書く。
--   CUSTOMER_PLAN 既定 shadow（書くだけ・文と道は変えない）。null 可・既定なし。戻す: ALTER TABLE conversations DROP COLUMN IF EXISTS customer_plan;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS customer_plan JSONB;

-- 2026-10-08 結果の台帳（計画 memory/plan_outcome_ledger.md・決まり app/lib/deal-outcome.ts・書くのは deal-outcome-server.ts／cron/outcome-ledger）
--   deal_outcomes: 会話×案件（審査落ち・取り消しで切り替えたら次の案件）ごとに1行。結果（won/lost/switched/in_progress）と確かさ（confirmed/estimated）・各段階の時刻・決まった（落ちた）物件。
--     推定の成約（auto-seiyaku）・推定の失注（申込前30日返事なし）は result_certainty=estimated。学習と実績の数字は confirmed だけ（竹内さんの決定 10/08）。
--     失注の理由（lost_reason）は弱い参考（件数の集計だけ・ブレインや学習に重みとして使わない）。locked=true の行は作り直しで上書きしない（手で付けた結果・申込のツールから受けた結果）。
--   outcome_events: 既存の表から集めた出来事（派生・会話ごとに消して作り直す・元の表が正）。申込中の文は写さない（種類・時刻・物件・id だけ）。
CREATE TABLE IF NOT EXISTS deal_outcomes (
  id BIGSERIAL PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  episode_no INTEGER NOT NULL DEFAULT 1,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  first_contact_at TIMESTAMPTZ,
  condition_at TIMESTAMPTZ,
  property_sent_at TIMESTAMPTZ,
  viewing_at TIMESTAMPTZ,
  viewing_held_at TIMESTAMPTZ,
  applied_at TIMESTAMPTZ,
  applied_at_estimated BOOLEAN DEFAULT FALSE,
  screening_at TIMESTAMPTZ,
  won_at TIMESTAMPTZ,
  lost_at TIMESTAMPTZ,
  max_stage TEXT,
  result TEXT NOT NULL DEFAULT 'in_progress',
  result_certainty TEXT,
  result_evidence TEXT,
  lost_type TEXT,
  lost_reason TEXT,
  lost_reason_source TEXT,
  lost_reason_note TEXT,
  switch_reason TEXT,
  after_screening_fail BOOLEAN DEFAULT FALSE,
  carried_trust_stage TEXT,
  chased BOOLEAN,
  property_name TEXT,
  building_key TEXT,
  room_no TEXT,
  property_evidence TEXT,
  property_certainty TEXT,
  property_source_id TEXT,
  locked BOOLEAN DEFAULT FALSE,
  ledger_version TEXT,
  computed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (conversation_id, episode_no)
);
CREATE INDEX IF NOT EXISTS idx_deal_outcomes_result ON deal_outcomes(result, result_certainty);
CREATE INDEX IF NOT EXISTS idx_deal_outcomes_building ON deal_outcomes(building_key) WHERE building_key IS NOT NULL;
CREATE TABLE IF NOT EXISTS outcome_events (
  id BIGSERIAL PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  episode_no INTEGER NOT NULL DEFAULT 1,
  at TIMESTAMPTZ NOT NULL,
  kind TEXT NOT NULL,
  property_name TEXT,
  building_key TEXT,
  room_no TEXT,
  source_table TEXT NOT NULL,
  source_id TEXT NOT NULL,
  decision_id UUID,
  detail JSONB,
  ledger_version TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (conversation_id, source_table, source_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_outcome_events_conv_at ON outcome_events(conversation_id, at);
CREATE INDEX IF NOT EXISTS idx_outcome_events_kind_at ON outcome_events(kind, at DESC);
CREATE INDEX IF NOT EXISTS idx_outcome_events_building ON outcome_events(building_key) WHERE building_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_outcome_events_decision ON outcome_events(decision_id) WHERE decision_id IS NOT NULL;
-- 段2: ブレインの判断の行に、判断した物件の鍵・号室・場面・版を残す（今ある出力を残すだけ・LLM は足さない）。
--   two_choice・pending_pickup・checkpoint_stage・closing_strategy の要約は digest（JSONB）の tc・pp・cp・cs に入れる（列は足さない）
ALTER TABLE brain_decision_logs ADD COLUMN IF NOT EXISTS building_key TEXT;
ALTER TABLE brain_decision_logs ADD COLUMN IF NOT EXISTS room_no TEXT;
ALTER TABLE brain_decision_logs ADD COLUMN IF NOT EXISTS scene_key TEXT;
ALTER TABLE brain_decision_logs ADD COLUMN IF NOT EXISTS brain_version TEXT;
CREATE INDEX IF NOT EXISTS idx_brain_decision_logs_building ON brain_decision_logs(building_key) WHERE building_key IS NOT NULL;
-- 2026-10-08 竹内さんの決定②「申込して30日経ったら確認のアナウンスが入って選択できる」: スタッフが選んだ結果（成約した／審査落ち・切り替え／キャンセル）は locked=true と一緒に残す。
--   「まだ手続き中」は locked にせず confirm_snooze_until（14日後にまた聞く）。決まりは app/lib/outcome-confirm.ts
ALTER TABLE deal_outcomes ADD COLUMN IF NOT EXISTS staff_confirmed_at TIMESTAMPTZ;
ALTER TABLE deal_outcomes ADD COLUMN IF NOT EXISTS staff_confirm_choice TEXT;
ALTER TABLE deal_outcomes ADD COLUMN IF NOT EXISTS confirm_snooze_until TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_deal_outcomes_applied ON deal_outcomes(applied_at) WHERE applied_at IS NOT NULL;
-- 2026-10-08 竹内さんの決定⑥: 場面×段階×ブレインの判断 → 申込まで届いた割合（台帳から毎日作り直す集計の置き場・cron/outcome-ledger が書き、ブレインが読む）。
--   action は AIX の種類か 'reply'（AIX なし）・stage_bucket は pre_viewing／post_viewing。決まりは app/lib/application-reach.ts
CREATE TABLE IF NOT EXISTS brain_action_reach_stats (
  id BIGSERIAL PRIMARY KEY,
  scene_key TEXT NOT NULL,
  stage_bucket TEXT NOT NULL,
  action TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  reached INTEGER NOT NULL DEFAULT 0,
  rate NUMERIC NOT NULL DEFAULT 0,
  computed_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (scene_key, stage_bucket, action)
);
-- 2026-10-08 竹内さん「さらにちゃんと成約したのはより良いデータとして」: 申込に届いた案件のうち確定の成約まで行った数（並べ方で重く扱う・application-reach.reachScore）
ALTER TABLE brain_action_reach_stats ADD COLUMN IF NOT EXISTS won INTEGER NOT NULL DEFAULT 0;

-- 2026-10-08 手本・ナレッジの個人情報（事故 9bbf9b90: 手本の customer_message に記入済みの申込フォーム）:
--   伏せた行の印（pii_redacted_at）と、伏せる前の本文の控え（*_pii_backup・戻す時だけ使う）。判定は app/lib/example-pii-guard.ts・
--   伏せる SQL は scripts/audit-example-pii.ts --sql=… が作る。控えは個人情報そのものなので RLS を有効にして公開キーからは読めなくする（ポリシーなし＝サービスキーと SQL だけ）
ALTER TABLE ai_reply_examples ADD COLUMN IF NOT EXISTS pii_redacted_at TIMESTAMPTZ;
ALTER TABLE ai_reply_knowledge ADD COLUMN IF NOT EXISTS pii_redacted_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS ai_reply_examples_pii_backup (LIKE ai_reply_examples INCLUDING DEFAULTS);
ALTER TABLE ai_reply_examples_pii_backup ADD COLUMN IF NOT EXISTS backed_up_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE ai_reply_examples_pii_backup ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS ai_reply_knowledge_pii_backup (LIKE ai_reply_knowledge INCLUDING DEFAULTS);
ALTER TABLE ai_reply_knowledge_pii_backup ADD COLUMN IF NOT EXISTS backed_up_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE ai_reply_knowledge_pii_backup ENABLE ROW LEVEL SECURITY;

-- 2026-10-08 竹内さん「人間でいうメモが必要」: お客様ごとのメモ（app/lib/customer-memo.ts・customer-memo-server.ts）。1会話1行。
--   items＝DeepSeek が差分で読んだ行（origin=llm）とスタッフが画面で付けた・直した行（origin=staff・locked＝自動で上書きしない）。外した行も retiredAt の印で残す。
--   hidden_rule_ids＝決まった計算の「もう伝えた事」をスタッフが外した印。llm_watermark＝DeepSeek が読み終えた最後の通の時刻（差分の起点）。
CREATE TABLE IF NOT EXISTS customer_memos (
  conversation_id TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  hidden_rule_ids TEXT[] NOT NULL DEFAULT '{}',
  llm_watermark TIMESTAMPTZ,
  llm_at TIMESTAMPTZ,
  version TEXT,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2026-10-21 竹内さんの決定（f87ccb7e G3「グループの✅も済みに」）: 【やることリスト】の行をスタッフがグループで✅にした印。
--   書くのは hanbancyo-webhook（staff-todo-reply-server.ts）・読むのは staff-todo-list-server.ts。本番に流す SQL は scripts/staff-todo-marks-migration.sql（同じ文）
CREATE TABLE IF NOT EXISTS staff_todo_marks (
  id BIGSERIAL PRIMARY KEY,
  item_key TEXT NOT NULL UNIQUE,
  conversation_id TEXT,
  marked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  marked_by TEXT,
  via TEXT NOT NULL DEFAULT 'group_reply',
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_staff_todo_marks_marked_at ON staff_todo_marks(marked_at DESC);

-- 2026-10-22 竹内さんの決定（設計知見 395e0064「確認事項は全部まとめて聞く・分からない事を集める DB」）＋同日「AI 開発チームの発想で質を上げる仕組み」:
--   owner_questions … 竹内さんへの質問の台帳。kind=question（普通の質問）／gold（この場面の正解はどれ？＝試験・本番の番の正解を決めてもらう）／
--     judge_check（AI の判定 line_watch_turns.verdict と竹内さんの判断を比べる）。答えは scripts/owner-questions.ts --answer で設計知見にも入る。
--   brain_unknowns … ブレインの「分からない事」を型（kind）×鍵（key）で数える。sample_ref は会話 id と時刻だけ（お客様の文・個人情報は入れない）。
--   書くのはサーバーの鍵だけ（RLS 有効・ポリシーなし＝公開キーからは読めない）。同じ文を app/api/migrate-schema/route.ts にも入れてある。
CREATE TABLE IF NOT EXISTS owner_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL DEFAULT 'question',
  topic TEXT NOT NULL DEFAULT 'その他',
  question TEXT NOT NULL,
  options JSONB NOT NULL DEFAULT '[]'::jsonb,
  recommended TEXT,
  why TEXT,
  source_kind TEXT,
  source_ref TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  answer TEXT,
  answered_at TIMESTAMPTZ,
  kb_id UUID,
  priority INTEGER NOT NULL DEFAULT 2,
  dedupe_key TEXT UNIQUE,
  ref_exam_qid TEXT,
  ref_watch_turn_id BIGINT,
  ai_verdict TEXT,
  owner_verdict TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT owner_questions_kind_chk CHECK (kind IN ('question', 'gold', 'judge_check')),
  CONSTRAINT owner_questions_status_chk CHECK (status IN ('open', 'answered', 'obsolete'))
);
CREATE INDEX IF NOT EXISTS idx_owner_questions_open ON owner_questions(kind, status, priority, created_at);
ALTER TABLE owner_questions ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS brain_unknowns (
  id BIGSERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  label TEXT,
  sample_ref JSONB NOT NULL DEFAULT '[]'::jsonb,
  count INTEGER NOT NULL DEFAULT 0,
  first_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  linked_question_id UUID REFERENCES owner_questions(id) ON DELETE SET NULL,
  UNIQUE (kind, key)
);
CREATE INDEX IF NOT EXISTS idx_brain_unknowns_count ON brain_unknowns(count DESC);
ALTER TABLE brain_unknowns ENABLE ROW LEVEL SECURITY;

-- 2026-10-23 竹内さん「ブレイン弱い部分見つかったらメモ入れていく…根本から改善繰り返していけば精度完全に強くなっていく」:
--   brain_weaknesses … ブレインの弱い所の台帳（key で一意）。試験の外れ・毎晩の見張りの切れ・分からない事を型ごとに寄せて occurrences を足す。
--   evidence は印だけ（試験の問題 id・回の名前・見張りの番 id・brain_unknowns の id）。お客様の文・名前は入れない。
--   書くのはサーバーの鍵だけ（RLS 有効・ポリシーなし）。手で見る・直す: scripts/brain-weaknesses.ts（--open・--set-status 等）
CREATE TABLE IF NOT EXISTS brain_weaknesses (
  id BIGSERIAL PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  area TEXT NOT NULL DEFAULT 'brain',
  symptom TEXT,
  root_cause TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  fix_ref TEXT,
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurrences INTEGER NOT NULL DEFAULT 0,
  first_seen TIMESTAMPTZ,
  last_seen TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT brain_weaknesses_status_chk CHECK (status IN ('open', 'in_progress', 'fixed', 'wont_fix')),
  CONSTRAINT brain_weaknesses_area_chk CHECK (area IN ('brain', 'writer', 'aix', 'exam', 'conductor', 'memory'))
);
CREATE INDEX IF NOT EXISTS idx_brain_weaknesses_status ON brain_weaknesses(status, occurrences DESC);
ALTER TABLE brain_weaknesses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON brain_weaknesses FROM anon, authenticated;

-- 2026-10-23 竹内さん「無駄な部分優先して改善する」「テスト回すブレインに節約できる案のデータベース作って」「テスト回しながら節約できるにＭつかれば自己改善できるように」:
--   exam_savings … 試験の節約できる案の台帳（key で一意）。試験の終わり・--spend-today に llm_usage_logs（読むだけ）・連携の帳簿・main の答えの置き場から無駄を数えて足す。
--   evidence は印だけ（回の名前・route・action・問題 id・数・日ごとの $）。お客様の文は入れない。質を変えないスイッチが off の無駄は次から自動で戻す（auto_applied）・
--   質に関わる案は needs_owner＋owner_questions。書くのはサーバーの鍵だけ（RLS 有効・ポリシーなし）。手で見る・直す: scripts/exam-savings.ts
CREATE TABLE IF NOT EXISTS exam_savings (
  id BIGSERIAL PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'other',
  detail TEXT,
  est_usd_per_day DOUBLE PRECISION NOT NULL DEFAULT 0,
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'open',
  safe BOOLEAN NOT NULL DEFAULT true,
  fix_ref TEXT,
  occurrences INTEGER NOT NULL DEFAULT 0,
  first_seen TIMESTAMPTZ,
  last_seen TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT exam_savings_status_chk CHECK (status IN ('open', 'auto_applied', 'needs_owner', 'fixed', 'wont_fix')),
  CONSTRAINT exam_savings_kind_chk CHECK (kind IN ('regen_same_input', 'version_same_content', 'peak_hour', 'flash_eligible_pro', 'cache_miss_prefix', 'duplicate_run', 'overlong_output', 'reps_overkill', 'other'))
);
CREATE INDEX IF NOT EXISTS idx_exam_savings_status ON exam_savings(status, est_usd_per_day DESC);
ALTER TABLE exam_savings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON exam_savings FROM anon, authenticated;
REVOKE ALL ON SEQUENCE exam_savings_id_seq FROM anon, authenticated;

-- ── 2026-11-13 竹内さん「試験の統括と拡張ツールとデータベースの連携の部分をちゃんとできるようにする。
--      より強化できるようにする」──
-- exam_runs: 試験の統括（exam-conductor）の**1回分の結果**を DB に残す。
--   ⚠ これまでは memory/exam-brain/conductor/*.json という**手元のファイルだけ**で、
--     竹内さん・他の PC・私からは見えなかった（＝連携できていなかった）。
--   → 1回ごとに1行。計画（plan）・結果（result）・問題の数・LLM の費用を残す。
--     /api/exam-runs で読める（画面・スクリプト・拡張の学習の材料に使う）。
CREATE TABLE IF NOT EXISTS exam_runs (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- 手元のファイル名（label）。同じ label は1つ（再実行は上書き）
  label TEXT NOT NULL,
  ran_at TIMESTAMPTZ,
  plan_label TEXT,
  -- 何を試したか（問題の種類・件数・使った材料の数）
  candidates INTEGER,
  material_cls TEXT,
  material_files INTEGER,
  material_kb_ids TEXT[],
  -- 結果（点・合格・不合格の内訳・次に直す物）
  compare JSONB,
  next_actions JSONB,
  triage JSONB,
  -- 費用と時間
  llm JSONB,
  llm_calls INTEGER,
  cost_usd NUMERIC(10,4),
  -- 人が読む1行
  summary TEXT,
  CONSTRAINT exam_runs_label_uniq UNIQUE (label)
);
CREATE INDEX IF NOT EXISTS idx_exam_runs_created ON exam_runs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_exam_runs_ran ON exam_runs(ran_at DESC);
ALTER TABLE exam_runs ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE exam_runs IS '試験の統括（exam-conductor）の1回分の結果。計画・点・不合格の内訳・費用。手元のファイルから同期する。2026-11-13 竹内さん承認';
-- 2026-12-24 作業員W2（台帳 #1589 p0・統括役の DDL）: 回ごとに試したスイッチの名（単独は1本・束は on にした全部）。係の finish が書く（scripts/lib/exam-ledger-attach.ts）・
--   無かった間（12/09〜12/24）は台帳の exam_labels が手でしか付かず、作ったまま off の 184行の名が30日の exam_runs に1本も出なかった。付け直しは scripts/exam-ledger-backfill.ts
ALTER TABLE exam_runs ADD COLUMN IF NOT EXISTS switch_names TEXT[];

-- 2026-10-24 竹内さん「会話大切な部分データベースにいれているのか」→「それでおねがい」:
--   work_log … 作業の途中経過（何の作業が・どこまで・どの枝とコミット・次にやる事・待っている事）。始めた時・区切り・止まる前に1行ずつ足す（上書きしない）。
--   手元の記憶ファイルにしか無かったため、VS Code を別のフォルダで開いた・PC が落ちた時に続きが分からなくなった（10/24）。
--   お客様の文・名前は入れない。書くのはサーバーの鍵だけ（RLS 有効・ポリシーなし）。手で見る・足す: scripts/work-log.ts
CREATE TABLE IF NOT EXISTS work_log (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  task TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'progress',
  summary TEXT,
  next_step TEXT,
  waiting_on TEXT,
  branch TEXT,
  commit_ref TEXT,
  actor TEXT NOT NULL DEFAULT 'session',
  session_id TEXT,
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT work_log_status_chk CHECK (status IN ('started', 'progress', 'blocked', 'waiting_owner', 'done', 'stopped'))
);
CREATE INDEX IF NOT EXISTS idx_work_log_task_time ON work_log(task, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_work_log_time ON work_log(created_at DESC);
-- 2026-11-24 竹内さん「RLSはずす」（work_log だけ・拡張の extension_devices／extension_snapshots は今のまま）:
--   サーバーの鍵が無い PC では途中経過を読み書きできなかった → RLS を外し、公開の鍵には「読む・足す」だけ許す。
--   書き換え・削除は許さない（1行ずつ足すだけの台帳）。お客様の文・名前は入れない決まりは同じ。
ALTER TABLE work_log DISABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_log FROM anon, authenticated;
GRANT SELECT, INSERT ON work_log TO anon, authenticated;
REVOKE ALL ON SEQUENCE work_log_id_seq FROM anon, authenticated;
GRANT USAGE ON SEQUENCE work_log_id_seq TO anon, authenticated;

-- 2026-10-29 aix_desk_cards … AIX の担当の札（ボタン×ピッカーごと・竹内さん KB P1 03d2bdd2）。scripts/build-aix-desk-cards.ts が毎週作り直す（upsert）。
--   中身: 送る中身・使う場面・似たボタンとの線・竹内さんの文に入る物・入力欄・一緒に使われた定型・竹内さんの決定（設計知見の題）・
--   竹内さんの番（お客様の発言→竹内さんの文・名前・号室・URL・電話等は伏せ、example-pii-guard の sanitizeExampleText も通す）・押し間違いの例。
--   読むのは brain-core の AIX の統括（AIX_DESK_COMMAND・既定 off）だけ・サーバーの鍵で読む（aix-commander-server.ts）。公開キーでは読めない（RLS 有効・ポリシーなし）
CREATE TABLE IF NOT EXISTS aix_desk_cards (
  key TEXT PRIMARY KEY,
  button TEXT NOT NULL,
  picker TEXT,
  card_text TEXT NOT NULL,
  owner_count INT NOT NULL DEFAULT 0,
  thin TEXT[] NOT NULL DEFAULT '{}',
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source TEXT
);
ALTER TABLE aix_desk_cards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON aix_desk_cards FROM anon, authenticated;

-- 2026-10-29 作業員5: 竹内さん本人の AIX の2通目（手本）と場面ごとの型の要約。会話由来の文は倉庫に載せない＝DB に置く。
--   週1の cron（/api/cron/second-takeuchi-data）がサーバーの鍵で upsert・読むのは aix-template-generate だけ（app/lib/second-takeuchi-data-server.ts）
CREATE TABLE IF NOT EXISTS second_takeuchi_examples (
  id BIGSERIAL PRIMARY KEY,
  src TEXT NOT NULL UNIQUE,
  scene TEXT NOT NULL,
  els TEXT[] NOT NULL DEFAULT '{}',
  first_el TEXT,
  first_card_els TEXT[] NOT NULL DEFAULT '{}',
  body TEXT NOT NULL,
  sent_on DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS second_takeuchi_examples_scene_idx ON second_takeuchi_examples (scene, sent_on DESC);
CREATE TABLE IF NOT EXISTS second_takeuchi_forms (
  scene TEXT PRIMARY KEY,
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE second_takeuchi_examples ENABLE ROW LEVEL SECURITY;
ALTER TABLE second_takeuchi_forms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON second_takeuchi_examples FROM anon, authenticated;
REVOKE ALL ON second_takeuchi_forms FROM anon, authenticated;
REVOKE ALL ON SEQUENCE second_takeuchi_examples_id_seq FROM anon, authenticated;

-- 2026-11-03 作業員6: 文の指示役（構成のブレイン）の場面の RAG。竹内さん本人の返信を「場面×趣旨×意図」で引き、設計図の根拠に使う（写す手本ではない）。
--   会話由来の文は倉庫に載せない＝DB に置く。週1の夜の cron（/api/cron/takeuchi-compose-examples）がサーバーの鍵で upsert。RPC は service_role だけ。
CREATE TABLE IF NOT EXISTS takeuchi_compose_examples (
  message_id UUID PRIMARY KEY,
  conversation_key TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL,
  scene TEXT NOT NULL,
  purpose TEXT NOT NULL,
  seq TEXT[] NOT NULL DEFAULT '{}',
  main_line TEXT NOT NULL,
  body TEXT NOT NULL,
  customer_gist TEXT,
  after_aix BOOLEAN NOT NULL DEFAULT false,
  reply_minutes INT,
  viewing_7d BOOLEAN,
  applied_14d BOOLEAN,
  weight REAL NOT NULL DEFAULT 1,
  embedding vector(1536),
  built_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS takeuchi_compose_examples_scene_idx ON takeuchi_compose_examples (scene, purpose, sent_at DESC);
CREATE INDEX IF NOT EXISTS takeuchi_compose_examples_emb_idx ON takeuchi_compose_examples USING hnsw (embedding vector_cosine_ops);
ALTER TABLE takeuchi_compose_examples ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON takeuchi_compose_examples FROM anon, authenticated;
CREATE OR REPLACE FUNCTION match_takeuchi_compose(
  query_embedding vector(1536),
  p_scene TEXT DEFAULT NULL,
  p_purpose TEXT DEFAULT NULL,
  match_count INT DEFAULT 3,
  p_exclude_key TEXT DEFAULT NULL
)
RETURNS TABLE(message_id UUID, scene TEXT, purpose TEXT, seq TEXT[], main_line TEXT, body TEXT, customer_gist TEXT, weight REAL, similarity FLOAT, score FLOAT)
-- 2026-11-15 作業員H: search_path が public だけだと extensions の vector の <=> が見つからず毎回失敗していた（42883・文の設計図の手本の RAG が静かに空）→ extensions を足す
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  RETURN QUERY
  SELECT e.message_id, e.scene, e.purpose, e.seq, e.main_line, e.body, e.customer_gist, e.weight,
    (1 - (e.embedding <=> query_embedding))::FLOAT AS similarity,
    ((1 - (e.embedding <=> query_embedding)) * e.weight)::FLOAT AS score
  FROM takeuchi_compose_examples e
  WHERE e.embedding IS NOT NULL
    AND (p_scene IS NULL OR e.scene = p_scene)
    AND (p_purpose IS NULL OR e.purpose = p_purpose)
    AND (p_exclude_key IS NULL OR e.conversation_key <> p_exclude_key)
  ORDER BY score DESC
  LIMIT GREATEST(1, LEAST(match_count, 10));
END;
$$;
REVOKE ALL ON FUNCTION match_takeuchi_compose(vector, TEXT, TEXT, INT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION match_takeuchi_compose(vector, TEXT, TEXT, INT, TEXT) TO service_role;
-- 2026-11-03 作業員6 ④⑤＋データから要望の読み方: 竹内さんが表の質問に加えて答えた事・隠れた心配の候補の札・お客様の発言の型・後で分かった本当の要望
--   どれも週1の夜の cron が決定論で埋める「候補」。ブレインに渡す時も候補と書き、決めるのはブレイン（P0）。当たりの低い札は渡さない
ALTER TABLE takeuchi_compose_examples
  ADD COLUMN IF NOT EXISTS read_beyond TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS hidden_worry TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS utter_type TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS true_want TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS true_want_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS takeuchi_compose_examples_worry_idx ON takeuchi_compose_examples USING gin (hidden_worry);
CREATE INDEX IF NOT EXISTS takeuchi_compose_examples_utter_idx ON takeuchi_compose_examples USING gin (utter_type);
REVOKE ALL ON takeuchi_compose_examples FROM anon, authenticated;
-- 2026-11-03 作業員6 竹内さんの文の解剖（場面・趣旨・一番の要点・奥の心配への答え・部品の順・なぜこの順か・省いた事）。
--   夜の cron が場面×趣旨で偏りなく約200通を選び（anatomy_pick）、伏せ済みの body・customer_gist だけを DeepSeek で下読み（名札 reply_anatomy・alt-pii-gate）。
--   決定論の札と食い違った所は anatomy_conflicts（見直しの対象）。forward_score は2つ目の物差し（お客様が前に進んだか）の土台
ALTER TABLE takeuchi_compose_examples
  ADD COLUMN IF NOT EXISTS anatomy JSONB,
  ADD COLUMN IF NOT EXISTS anatomy_model TEXT,
  ADD COLUMN IF NOT EXISTS anatomy_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS anatomy_conflicts TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS anatomy_pick BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS forward_score REAL;
CREATE INDEX IF NOT EXISTS takeuchi_compose_examples_pick_idx ON takeuchi_compose_examples (anatomy_pick) WHERE anatomy_pick;
REVOKE ALL ON takeuchi_compose_examples FROM anon, authenticated;
-- 2026-11-04 作業員6: 答えた心配（hidden_worry のうち竹内さんの文が答えた物・決定論 reading-tags.ts answeredWorryOf）。read_beyond とは重ならない。夜の集計②の答えた割合はこの列で数える
ALTER TABLE takeuchi_compose_examples
  ADD COLUMN IF NOT EXISTS answered_worry TEXT[] NOT NULL DEFAULT '{}';
REVOKE ALL ON takeuchi_compose_examples FROM anon, authenticated;

-- 2026-11-03 作業員2: お客様ごとの確かな事実の帳面（KB P1「100% に向けて土台の7つ」④）。お客様のメモ・送った事の台帳・状況のまとめ・判断の記録・全体の分析を
--   決まった計算で束ね、事実ごとに時刻と出所を付ける（1会話1行・毎番ブレインの保存の時に上書き）。書く・読むはサーバーの鍵だけ（CUSTOMER_FACT_LEDGER 既定 off）。
--   property_customer_id: 同じお客様が2つ以上の会話にまたがる時に他の会話の帳面も引く（memory P1 f9d261d4）
CREATE TABLE IF NOT EXISTS customer_fact_ledger (
  conversation_id TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
  property_customer_id UUID,
  facts JSONB NOT NULL DEFAULT '[]',
  version INT NOT NULL DEFAULT 1,
  built_from JSONB NOT NULL DEFAULT '{}',
  analyzed_msg_ts TIMESTAMPTZ,
  built_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_fact_ledger_pc_idx ON customer_fact_ledger (property_customer_id) WHERE property_customer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS customer_fact_ledger_built_idx ON customer_fact_ledger (built_at DESC);
ALTER TABLE customer_fact_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON customer_fact_ledger FROM anon, authenticated;

-- 2026-11-03 ops_anomalies … 本番の異常の知らせ（土台の8つ ③・案B）。/api/cron/ops-anomaly（5分ごと・OPS_ANOMALY_WATCH=on の時だけ）がサーバーの鍵で書く。
--   中身は種類・件数・理由の1行だけ（お客様の情報は持たない）。同じ種類が続く間は1行を更新・正常に戻ったら resolved_at。
--   読むのは /api/ops-anomalies（画面の上の印・NEXT_PUBLIC_OPS_ANOMALY_BANNER=on）と作業員。公開キーでは読めない（RLS 有効・ポリシーなし）
CREATE TABLE IF NOT EXISTS ops_anomalies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'warn',
  value NUMERIC,
  baseline NUMERIC,
  why TEXT,
  detail JSONB,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  notified TEXT[] NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS ops_anomalies_open_idx ON ops_anomalies (kind) WHERE resolved_at IS NULL;
CREATE INDEX IF NOT EXISTS ops_anomalies_first_idx ON ops_anomalies (first_seen_at DESC);
ALTER TABLE ops_anomalies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ops_anomalies FROM anon, authenticated;

-- 2026-11-03 brain_switch_versions … 版の記録（土台の8つ）。brain_decision_logs.digest.ver（スイッチの組の指紋8字）→ 中身（K=V の並び・鍵や URL は入れない）。
--   5分ごとの /api/cron/ops-anomaly が同じデプロイの環境から upsert（first_seen_at は初めて見た時・last_seen_at は最後に見た時）。読むのは作業員・毎週の表
CREATE TABLE IF NOT EXISTS brain_switch_versions (
  hash TEXT PRIMARY KEY,
  switches TEXT NOT NULL,
  n INT NOT NULL DEFAULT 0,
  commit_sha TEXT,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE brain_switch_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON brain_switch_versions FROM anon, authenticated;

-- 2026-11-03 rollout_overrides … スイッチの段の上書き（app/lib/rollout.ts の stageOnNow が env より先に読む・1分の控え）。
--   夜の見張りが悪化（一致率 −5pt 以上・エラーの増え）を見た時に1段下を書く（env は書き換えない＝統括役の決定は残る）。stage は off|yuma|pct:N|all
CREATE TABLE IF NOT EXISTS rollout_overrides (
  switch_name TEXT PRIMARY KEY,
  stage TEXT NOT NULL,
  reason TEXT,
  set_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE rollout_overrides ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON rollout_overrides FROM anon, authenticated;
-- 2026-12-26 作業員W2（台帳 #1640 ③・竹内さんの答え 333879a3「たしてよい」・統括役が本番に流した: rollout_overrides_bucket_key）:
--   bucket_key … 振り分けの名（束で上げたスイッチを同じ会話の組で on にする鍵・束の名 BUNDLE_<本数>_<指紋>・app/lib/rollout-bundle.ts の bucketKeyOf）。
--   null＝今と同じ振り分け（"名前:会話"）。形の違う値は読む側（rollout.ts の bucketNameOf）が名前に戻す。既定値なし・今ある行は書き換えない（流した時 280行・入った行 0）。
--   段の文字（stage の off|yuma|pct:N|all）の形は変えない。書く口（audit-night-results --apply）は off のまま（試験と push の後）。
--   戻す: ALTER TABLE rollout_overrides DROP COLUMN IF EXISTS bucket_key（注釈の行は文の終わりの記号で終えない＝sql-split が注釈だけの文を作らない）
ALTER TABLE rollout_overrides ADD COLUMN IF NOT EXISTS bucket_key TEXT;

-- 2026-11-03 ⑦ スタッフの理由のワンタップ（app/lib/staff-reason.ts・NEXT_PUBLIC_STAFF_REASON_TAP=on の時だけ画面に出る）: staff_only|material|scene|wording
ALTER TABLE brain_decision_logs ADD COLUMN IF NOT EXISTS staff_reason TEXT;
ALTER TABLE brain_decision_logs ADD COLUMN IF NOT EXISTS staff_reason_at TIMESTAMPTZ;

-- 2026-11-04 作業員2: ブレインの取扱説明書（KB P1 11/04「統括はそれぞれのブレインの動きを理解する」）。7つのブレイン×7項目＋短い形（summary）。
--   入口の統括が読む（サーバーの鍵・1時間の控え）。毎週の当たりの数えで ① と ⑦ を書き直す（source=weekly）。中身は設計の言葉だけ（会話の文・お客様の名前は入れない）
CREATE TABLE IF NOT EXISTS brain_manuals (
  brain TEXT NOT NULL CHECK (brain IN ('judge','todo','aix','property_search','estimate','viewing','compose')),
  item TEXT NOT NULL CHECK (item IN ('strengths','materials','returns','failures','cost','conflicts','hit_rate','summary')),
  body TEXT NOT NULL,
  short_form TEXT CHECK (short_form IS NULL OR char_length(short_form) <= 120),
  stats JSONB NOT NULL DEFAULT '{}',
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','weekly')),
  changed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (brain, item)
);
ALTER TABLE brain_manuals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON brain_manuals FROM anon, authenticated;

-- 2026-11-04 ④ 入口の統括の重みの表（作業員1・竹内さん了承「はい」・統括役が MCP で適用済み）
--   設計: 作業員2 conductor-brain-shape.md ②・追記2（KB P0 910a3a29・P1 641c85f3・3381edd8・線 20件・8割＝75da346a）
--   基準は竹内さんの番だけ（KB P1 41dadfe6）: 重み・当たり・「決める側」の線は basis='takeuchi' の行だけで数える。従業員の番は basis='employee_ref'（参考の数・重みに使わない）
--   どちらも RLS 有効・anon／authenticated の権限なし（サーバーの鍵だけ）。中身は鍵と数だけ（会話の文は conductor_turn_vectors.situation の伏せた状況の文だけ・倉庫には載せない）

-- ② 場面 × ブレイン × 答えの種類 の重み（場面の値・ベクトルの重みが薄い時に寄せる先）
CREATE TABLE IF NOT EXISTS conductor_weights (
  scene TEXT NOT NULL,                                  -- 場面の鍵（scene_key と同じ言葉）
  brain TEXT NOT NULL CHECK (brain IN ('judge','todo','aix','property_search','estimate','viewing','compose')),
  answer_kind TEXT NOT NULL DEFAULT '*',                -- 答えの種類（例: AIX の鍵 property_check_result/unavailable・返信の趣旨）。'*' は場面×ブレイン全体
  basis TEXT NOT NULL DEFAULT 'takeuchi' CHECK (basis IN ('takeuchi','employee_ref')),
  weight REAL NOT NULL CHECK (weight >= 0 AND weight <= 1),
  n INT NOT NULL DEFAULT 0,                             -- 当たりの記録の件数（basis の書き手の番だけ）
  hit REAL CHECK (hit IS NULL OR (hit >= 0 AND hit <= 1)),
  source TEXT NOT NULL CHECK (source IN ('p0','p1','evidence','record')),  -- P0 は 1.0 固定・P1 は 0.9 から・根拠 0.7・記録は hit（n が少ない間は 0.5 に寄せる）
  kb_id TEXT,                                           -- p0／p1 の元の設計知見（id8）
  decides BOOLEAN NOT NULL DEFAULT false,               -- 統括が決める側か（20件以上・一致8割以上で、統括役が確定した時だけ true）
  decided_by TEXT,
  decided_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (scene, brain, answer_kind, basis),
  CHECK (NOT decides OR (basis = 'takeuchi' AND n >= 20 AND hit >= 0.8)),
  CHECK (source <> 'p0' OR weight = 1)
);
ALTER TABLE conductor_weights ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON conductor_weights FROM anon, authenticated;

-- 追記2 番ごとのベクトルと答え（今の番に近い過去の番の当たりで重みを動かす）
CREATE TABLE IF NOT EXISTS conductor_turn_vectors (
  source_key TEXT PRIMARY KEY,                          -- "msg:<こちらの送信の messages.id>" か "watch:<line_watch_turns.id>"（竹内さんの番の多くは見張りの番に無く messages から作る・外部キーは付けない＝片付けで消えない）
  source TEXT NOT NULL CHECK (source IN ('messages','watch')),
  conversation_id TEXT NOT NULL,
  property_customer_id UUID,
  scene TEXT NOT NULL,
  stage TEXT,
  situation TEXT NOT NULL,                              -- 埋め込んだ状況の文（伏せ済み・決まった計算）
  fp TEXT[] NOT NULL DEFAULT '{}',                      -- 元の会話の発言の指紋（混ざりの歯止め）
  embedding vector(1536) NOT NULL,
  actual JSONB NOT NULL,                                -- こちらの一手 {route, aix, picker, outcome}
  hits JSONB NOT NULL DEFAULT '{}',                     -- ブレインごとに合ったか {judge:bool, aix:bool, compose:bool}
  writer TEXT NOT NULL CHECK (writer IN ('takeuchi','employee','unknown')),       -- こちらの最初の送信の書き手（staff_writer・sure だけ takeuchi/employee）
  cluster TEXT,                                         -- ⑤ 夜に束ねた近い番の集まり（束ごとに 20件・8割を数える）
  turn_at TIMESTAMPTZ NOT NULL,
  built_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS conductor_turn_vectors_emb_idx ON conductor_turn_vectors USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS conductor_turn_vectors_scene_idx ON conductor_turn_vectors (scene, turn_at DESC);
CREATE INDEX IF NOT EXISTS conductor_turn_vectors_writer_idx ON conductor_turn_vectors (writer);
ALTER TABLE conductor_turn_vectors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON conductor_turn_vectors FROM anon, authenticated;
-- conductor_lessons: 試験の外れから作る統括の学び（2026-11-21 作業員H・KB 56691196「試験と連動して統括を鍛える」・欄は作業員L と合わせた）
--   1行＝外れ1件（場面・駅・気持ち・竹内さんの一手・こちらの一手・答えが変わった段・原因の3つ・確認の順番・型となぜの1行）。
--   正解は竹内さん本人の番だけ。試験の問題の会話は source_conv で読む側が外す（漏れの線）。読む口は match_conductor_lessons（作業員L の CONDUCTOR_LESSONS）
CREATE TABLE IF NOT EXISTS conductor_lessons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source TEXT NOT NULL,
  source_conv TEXT,
  dedupe_key TEXT NOT NULL UNIQUE,
  scene TEXT, stage TEXT, mood TEXT,
  expected_act TEXT NOT NULL,
  got_act TEXT,
  changed_stage TEXT,
  miss_kind TEXT CHECK (miss_kind IN ('material_missing','scene_misread','reply_vs_aix')),
  check_order TEXT,
  lesson TEXT NOT NULL CHECK (char_length(lesson) <= 120),
  situation_text TEXT NOT NULL,
  embedding vector(1536) NOT NULL,
  hits INTEGER NOT NULL DEFAULT 1,
  is_current BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS conductor_lessons_emb_idx ON conductor_lessons USING hnsw (embedding vector_cosine_ops) WHERE is_current;
CREATE INDEX IF NOT EXISTS conductor_lessons_scene_idx ON conductor_lessons (scene, stage) WHERE is_current;
ALTER TABLE conductor_lessons ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON conductor_lessons FROM anon, authenticated;
CREATE OR REPLACE FUNCTION match_conductor_lessons(
  query_embedding vector, match_count integer DEFAULT 3, p_scene text DEFAULT NULL, p_stage text DEFAULT NULL,
  p_exclude_sources text[] DEFAULT '{}', p_exclude_convs text[] DEFAULT '{}')
RETURNS TABLE(id uuid, source text, scene text, stage text, mood text, expected_act text, got_act text,
  miss_kind text, check_order text, lesson text, similarity double precision)
LANGUAGE sql STABLE SET search_path = public, extensions AS $$
  WITH cand AS MATERIALIZED (
    SELECT l.*, (1 - (l.embedding <=> query_embedding))::float AS sim
    FROM conductor_lessons l
    WHERE l.is_current
      AND NOT (l.source = ANY(p_exclude_sources))
      AND (l.source_conv IS NULL OR NOT (l.source_conv = ANY(p_exclude_convs)))
    ORDER BY l.embedding <=> query_embedding
    LIMIT GREATEST(match_count, 1) * 10)
  SELECT id, source, scene, stage, mood, expected_act, got_act, miss_kind, check_order, lesson, sim
  FROM cand WHERE sim >= 0.5
  ORDER BY sim + CASE WHEN p_scene IS NOT NULL AND scene = p_scene THEN 0.05 ELSE 0 END
               + CASE WHEN p_stage IS NOT NULL AND stage = p_stage THEN 0.05 ELSE 0 END DESC
  LIMIT match_count
$$;
REVOKE ALL ON FUNCTION match_conductor_lessons(vector, integer, text, text, text[], text[]) FROM anon, authenticated;

-- 近い番を引く（サーバーの鍵だけ）。既定は竹内さんの番だけ（p_writer='takeuchi'）・同じ会話／同じお客様を外す・距離の線は引数（既定 0.25・毎晩「線の中の件数」を数えて決め、統括役に知らせる）
CREATE OR REPLACE FUNCTION match_conductor_turns(query_embedding vector(1536), p_exclude_conv TEXT, p_exclude_pc UUID, match_count INT DEFAULT 40, max_distance FLOAT DEFAULT 0.25, p_writer TEXT DEFAULT 'takeuchi')
RETURNS TABLE(source_key TEXT, scene TEXT, distance FLOAT, actual JSONB, hits JSONB, writer TEXT, fp TEXT[], cluster TEXT)
LANGUAGE sql STABLE SET search_path = public, extensions AS $$
  SELECT source_key, scene, (embedding <=> query_embedding) AS distance, actual, hits, writer, fp, cluster
  FROM conductor_turn_vectors
  WHERE conversation_id <> p_exclude_conv
    AND (p_exclude_pc IS NULL OR property_customer_id IS DISTINCT FROM p_exclude_pc)
    AND (p_writer IS NULL OR writer = p_writer)
    AND (embedding <=> query_embedding) <= max_distance
  ORDER BY embedding <=> query_embedding LIMIT match_count;
$$;
REVOKE ALL ON FUNCTION match_conductor_turns(vector, TEXT, UUID, INT, FLOAT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION match_conductor_turns(vector, TEXT, UUID, INT, FLOAT, TEXT) TO service_role;

-- 2026-11-05 作業員5（竹内さん承認・KB P0 575a7cd5「重点」・P1 977cbded①「埋め込む形を揃える」）: 状況の文 v2 とその埋め込み・竹内さんの番の重点
--   situation_v2＝その番の時点で分かる物だけ（場面・進み・直前のこちらの要点・開いている約束・送った物・お客様）＝今の番も同じ関数（conductor-focus.turnSituationTextV2）で作る
--   focus＝竹内さんの番の重点（answer|promise_make|promise_keep|ease|close|propose|relation・押した AIX と送った文の札から）
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS situation_v2 TEXT;
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS embedding_v2 vector(1536);
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS focus TEXT;
CREATE INDEX IF NOT EXISTS conductor_turn_vectors_emb_v2_idx ON conductor_turn_vectors USING hnsw (embedding_v2 vector_cosine_ops);

-- 近い番の重点を引く（サーバーの鍵だけ）。時間順で p_before より前・同じ会話／同じお客様を外す・竹内さんの番だけ（既定）
CREATE OR REPLACE FUNCTION match_conductor_focus(query_embedding vector(1536), p_before TIMESTAMPTZ, p_exclude_conv TEXT, p_exclude_pc UUID, match_count INT DEFAULT 30, max_distance FLOAT DEFAULT 0.25, p_writer TEXT DEFAULT 'takeuchi')
RETURNS TABLE(source_key TEXT, scene TEXT, focus TEXT, distance FLOAT, actual JSONB, turn_at TIMESTAMPTZ)
LANGUAGE sql STABLE SET search_path = public, extensions AS $$
  SELECT source_key, scene, focus, (embedding_v2 <=> query_embedding) AS distance, actual, turn_at
  FROM conductor_turn_vectors
  WHERE embedding_v2 IS NOT NULL AND focus IS NOT NULL
    AND turn_at < p_before
    AND conversation_id <> p_exclude_conv
    AND (p_exclude_pc IS NULL OR property_customer_id IS DISTINCT FROM p_exclude_pc)
    AND (p_writer IS NULL OR writer = p_writer)
    AND (embedding_v2 <=> query_embedding) <= max_distance
  ORDER BY embedding_v2 <=> query_embedding LIMIT match_count;
$$;
REVOKE ALL ON FUNCTION match_conductor_focus(vector, TIMESTAMPTZ, TEXT, UUID, INT, FLOAT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION match_conductor_focus(vector, TIMESTAMPTZ, TEXT, UUID, INT, FLOAT, TEXT) TO service_role;
-- 戻す時: DROP FUNCTION IF EXISTS match_conductor_focus(vector, TIMESTAMPTZ, TEXT, UUID, INT, FLOAT, TEXT); DROP INDEX IF EXISTS conductor_turn_vectors_emb_v2_idx;
--   ALTER TABLE conductor_turn_vectors DROP COLUMN IF EXISTS situation_v2, DROP COLUMN IF EXISTS embedding_v2, DROP COLUMN IF EXISTS focus;

-- 2026-12-26 統括役（竹内さんの OK 12/26 0時「列を足していい。その形で進めて」・KB 4c9a9e9a バックデータの DB が最重要・台帳 #1764・本番に流した: conductor_turn_vectors_backdata_columns_1226）:
--   近い過去の番の表を「地図の上の事例」（バックデータ）にする列。竹内さんの全部の番（7/11〜）を、地図の位置・その番の手元の印・竹内さんの一手（返信／AIX のボタンとピッカー）・
--   次に起きた事・結末つきで持つ。埋めるのは夜の台本（LLM 0・#1764 W2）。全部 NULL 可＝今の読み（match_conductor_turns・match_conductor_focus）は変えない。
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS map_version TEXT;          -- 地図の版（scripts/lib/route-map-version）
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS route_node TEXT;           -- 申込までの地図の駅（RouteNodeId）
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS route_branch TEXT;         -- 分かれ道（RouteBranchId・無ければ NULL）
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS route_substate TEXT;       -- 細かい状態（apply-route-substate）
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS customer_kind TEXT;        -- お客様の通の種類（大きな地図の木の深さ3）
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS aims TEXT[];               -- その番の意図（turn-aims）
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS staff_at_hand TEXT[];      -- その番の時点のスタッフの手元の印（物件ピックアップの完了・見積の記録・物件確認の結果・電話の結果 など）
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS act_kind TEXT;             -- 竹内さんの一手の道（reply｜aix｜both）
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS aix_type TEXT;             -- 押した AIX の型（ボタン）
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS aix_pickers JSONB;         -- 選んだピッカー（aix_usage_logs.picker_choices・#1736）
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS next_customer_kind TEXT;   -- お客様の次の通の種類
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS next_act JSONB;            -- 竹内さんの次の一手（{kind, aix_type, pickers, at}）
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS next_at TIMESTAMPTZ;       -- お客様の次の通の時刻
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS episode_no INT;            -- deal_outcomes の何回目の相談か
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS outcome_stage TEXT;        -- この番の後の結末（viewing_set｜viewed｜applied｜won｜lost｜stalled｜open）
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS outcome JSONB;             -- 結末の時刻と日数（scripts/lib/turn-outcomes の Milestones の形）
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS backdata_at TIMESTAMPTZ;   -- 上の列を埋めた時刻
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS backdata_src TEXT;         -- 埋めた台本と版
CREATE INDEX IF NOT EXISTS conductor_turn_vectors_route_idx ON conductor_turn_vectors (route_node, route_branch, turn_at DESC);
CREATE INDEX IF NOT EXISTS conductor_turn_vectors_aix_idx ON conductor_turn_vectors (aix_type, turn_at DESC);
COMMENT ON COLUMN conductor_turn_vectors.route_node IS '申込までの地図の駅（RouteNodeId）・バックデータ（#1764）';
COMMENT ON COLUMN conductor_turn_vectors.staff_at_hand IS 'その番の時点のスタッフの手元の印（物件ピックアップの完了・見積の記録・物件確認の結果・電話の結果 など）';
COMMENT ON COLUMN conductor_turn_vectors.outcome_stage IS 'この番の後の結末（viewing_set|viewed|applied|won|lost|stalled|open）';
-- 2026-12-26 統括役（竹内さん 12/26 0時「状況把握…次の手を読まへんと…中長期的にどういった方向に向かっているのかっていうのを把握する能力っていうのを上げるためにも、必要な土台…欠けてる部分…強化する」・#1764・本番に流した: conductor_turn_vectors_backdata_grasp_direction_1226）:
--   バックデータの番に「その時の把握」と「中長期の向き」を持たせる列。全部 NULL 可。
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS grasp JSONB;             -- その番の時点の把握（brain_decision_logs.digest を読める名前にした物＋その時に分かっていた事実）
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS direction TEXT;          -- 中長期の向き（前進｜足踏み｜後退｜止まりそう｜再開 など）
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS direction_detail JSONB;  -- 向きの中身（直近の番の進みの変わり方・申込までの残り・入居の期限までの日数・その時の行き先の見込み）
CREATE INDEX IF NOT EXISTS conductor_turn_vectors_direction_idx ON conductor_turn_vectors (direction, turn_at DESC);
COMMENT ON COLUMN conductor_turn_vectors.grasp IS 'その番の時点の把握（brain_decision_logs.digest を読める名前にした物＋事実）・バックデータ（#1764）';
COMMENT ON COLUMN conductor_turn_vectors.direction IS '中長期の向き（前進|足踏み|後退|止まりそう|再開 など）・バックデータ（#1764）';
-- 戻す時: DROP INDEX IF EXISTS conductor_turn_vectors_direction_idx; ALTER TABLE conductor_turn_vectors DROP COLUMN IF EXISTS grasp, DROP COLUMN IF EXISTS direction, DROP COLUMN IF EXISTS direction_detail;
-- 2026-12-27 作業員W2（台帳 #1941 (b)・統括役 12/27 23時台「札の出どころ（llm／v2）の正本は…表の中に置いてください」・DDL は竹内さんの OK の後）:
--   細かい状態の札（route_substate）の出どころ。書くのは scripts/fill-turn-backdata.ts だけ（BACKDATA_SUBSTATE_KEEP=on の時）。NULL＝今までの fill（網 v1）の行。
--   llm:<回> の行は fill が網で上書きしない（LLM で付けた札を残す）。net_v2／net_v1＝網で付けた札。backdata_src（版の正本）には混ぜない（埋め直しの条件が丸ごとの一致のため）。
ALTER TABLE conductor_turn_vectors ADD COLUMN IF NOT EXISTS route_substate_src TEXT;   -- 細かい状態の札の出どころ（llm:<回>｜net_v2｜net_v1・NULL＝今までの fill＝網 v1 扱い）
COMMENT ON COLUMN conductor_turn_vectors.route_substate_src IS '細かい状態の札の出どころ（llm:<回>|net_v2|net_v1・NULL＝今までの fill の網 v1）・#1941';
-- 戻す時: ALTER TABLE conductor_turn_vectors DROP COLUMN IF EXISTS route_substate_src;
-- 戻す時: DROP INDEX IF EXISTS conductor_turn_vectors_route_idx; DROP INDEX IF EXISTS conductor_turn_vectors_aix_idx;
--   ALTER TABLE conductor_turn_vectors DROP COLUMN IF EXISTS map_version, DROP COLUMN IF EXISTS route_node, DROP COLUMN IF EXISTS route_branch, DROP COLUMN IF EXISTS route_substate,
--     DROP COLUMN IF EXISTS customer_kind, DROP COLUMN IF EXISTS aims, DROP COLUMN IF EXISTS staff_at_hand, DROP COLUMN IF EXISTS act_kind, DROP COLUMN IF EXISTS aix_type,
--     DROP COLUMN IF EXISTS aix_pickers, DROP COLUMN IF EXISTS next_customer_kind, DROP COLUMN IF EXISTS next_act, DROP COLUMN IF EXISTS next_at, DROP COLUMN IF EXISTS episode_no,
--     DROP COLUMN IF EXISTS outcome_stage, DROP COLUMN IF EXISTS outcome, DROP COLUMN IF EXISTS backdata_at, DROP COLUMN IF EXISTS backdata_src;

-- 戻す時（了承の後に流して、取りやめる場合）:
-- DROP FUNCTION IF EXISTS match_conductor_turns(vector, TEXT, UUID, INT, FLOAT, TEXT);
-- DROP TABLE IF EXISTS conductor_turn_vectors;
-- DROP TABLE IF EXISTS conductor_weights;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2026-11-05 作業員1（弱い所 303・竹内さん承認の案A）: 試験の会話（YUMA・YUMA2〜7）の売上サポの行は相場の観測（rent_observations）に入れない
--   brain-exam の写しが property_pickups に入ると trigger で本番の相場の観測に upsert されていた（last_seen_at・usage_rank・pickup_id が動き、伏せで名前が変わった行は新しい部屋として百分位に入る）。
--   試験の会話の決まりは1か所（is_exam_conversation）: YUMA ＋ LINE につながっていない試験の会話の印（send_blocked_reason = 'test_no_line' か line_user_id が TEST-NOLINE-）。
--   レーンを足す時は app/lib/test-conversations.ts の決まりどおり印を付けて作るので、ここは変えなくてよい（hazard-audit (p) が TS の一覧 TEST_CONVERSATION_IDS と食い違わないかを毎朝見る）。
--   rent_observe_pickup_apply は先頭の1行を足しただけで、今の中身はそのまま。
CREATE OR REPLACE FUNCTION is_exam_conversation(p_conv text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT p_conv IS NOT NULL AND (
    p_conv = 'dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7'  -- YUMA（app/lib/test-conversations.ts YUMA_CONVERSATION_ID）
    OR EXISTS (SELECT 1 FROM conversations c WHERE c.id = p_conv AND (c.send_blocked_reason = 'test_no_line' OR c.line_user_id LIKE 'TEST-NOLINE-%'))
  )
$$;
CREATE OR REPLACE FUNCTION rent_observe_pickup_apply(p property_pickups) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  k text; l2 text; l3 text; v_rent int; v_admin int; v_plan text; v_sqm numeric; v_rank int; v_ward text; v_station text; v_walk int; s text;
BEGIN
  IF is_exam_conversation(p.conversation_id) THEN RETURN; END IF;  -- 2026-11-05 試験の会話は相場の観測に入れない（弱い所 303）
  k := rent_unit_key(p.property_name, p.room_no);
  IF coalesce(p.property_name, '') = '' THEN RETURN; END IF;
  l2 := split_part(coalesce(p.summary_text, ''), E'\\n', 2);
  l3 := split_part(coalesce(p.summary_text, ''), E'\\n', 3);
  v_rent := nullif(regexp_replace(coalesce((regexp_match(l2, '([0-9][0-9,]{3,})\\s*円'))[1], ''), ',', '', 'g'), '')::int;
  v_admin := nullif(regexp_replace(coalesce((regexp_match(l2, '円\\s+([0-9][0-9,]{2,})\\s*円'))[1], ''), ',', '', 'g'), '')::int;
  v_plan := (regexp_match(upper(normalize(l3, NFKC)), '([1-9]S?(?:LDK|DK|K|R))'))[1];
  v_sqm := nullif((regexp_match(normalize(l3, NFKC), '([0-9]+(?:\\.[0-9]+)?)\\s*(?:㎡|m2|m²)'))[1], '')::numeric;
  v_rank := CASE WHEN p.status = 'sent' OR p.sent_at IS NOT NULL THEN 3 WHEN coalesce(p.recommended, 0) > 0 THEN 2 ELSE 1 END;
  v_ward := rent_norm_ward(p.location->>'ward');
  v_station := p.location->'stations'->0->>'station';
  v_walk := CASE WHEN (p.location->'stations'->0->>'walk') ~ '^\\d+$' THEN (p.location->'stations'->0->>'walk')::int END;
  s := p.equipment->'facts'->'pet'->>'s';
  INSERT INTO rent_observations AS o (branch_id, unit_key, property_name, room_no, site, ward, station, walk_minutes, floor_plan, plan_group, area_sqm,
      building_age, built_year, floor, total_floors, structure, rent, admin_fee, rent_total, deposit_months, key_money_months, equipment, pet, ad_yen,
      usage_rank, usage_stage, pickup_id, attrs_at, first_seen_at, last_seen_at)
  VALUES ('osaka', k, p.property_name, p.room_no, p.site, v_ward, v_station, v_walk, v_plan, rent_plan_group(v_plan), v_sqm,
      CASE WHEN (p.terms->>'buildingAge') ~ '^\\d+$' THEN (p.terms->>'buildingAge')::int END,
      CASE WHEN (p.terms->>'builtYear') ~ '^\\d{4}$' THEN (p.terms->>'builtYear')::int END,
      CASE WHEN (p.equipment->>'floor') ~ '^-?\\d+$' THEN (p.equipment->>'floor')::int END,
      CASE WHEN (p.equipment->>'totalFloors') ~ '^\\d+$' THEN (p.equipment->>'totalFloors')::int END,
      p.equipment->'facts'->'structure'->>'d',
      v_rent, v_admin, CASE WHEN v_rent IS NOT NULL THEN v_rent + coalesce(v_admin, 0) END,
      CASE WHEN (p.terms->>'deposit') ~ '^\\d+(\\.\\d+)?$' THEN (p.terms->>'deposit')::numeric END,
      CASE WHEN (p.terms->>'keyMoney') ~ '^\\d+(\\.\\d+)?$' THEN (p.terms->>'keyMoney')::numeric END,
      rent_equipment_of(p.equipment->'facts'), CASE WHEN s IN ('ok', 'ng') THEN s = 'ok' END, p.ad_yen,
      v_rank, rent_usage_stage(v_rank), p.id, now(), coalesce(p.created_at, now()), coalesce(p.created_at, now()))
  ON CONFLICT (branch_id, unit_key) DO UPDATE SET
    ward = coalesce(o.ward, EXCLUDED.ward), station = coalesce(o.station, EXCLUDED.station), walk_minutes = coalesce(o.walk_minutes, EXCLUDED.walk_minutes),
    floor_plan = coalesce(o.floor_plan, EXCLUDED.floor_plan), plan_group = coalesce(o.plan_group, EXCLUDED.plan_group), area_sqm = coalesce(o.area_sqm, EXCLUDED.area_sqm),
    rent = coalesce(o.rent, EXCLUDED.rent), admin_fee = coalesce(o.admin_fee, EXCLUDED.admin_fee), rent_total = coalesce(o.rent_total, EXCLUDED.rent_total),
    building_age = coalesce(EXCLUDED.building_age, o.building_age), built_year = coalesce(EXCLUDED.built_year, o.built_year),
    floor = coalesce(EXCLUDED.floor, o.floor), total_floors = coalesce(EXCLUDED.total_floors, o.total_floors), structure = coalesce(EXCLUDED.structure, o.structure),
    deposit_months = coalesce(EXCLUDED.deposit_months, o.deposit_months), key_money_months = coalesce(EXCLUDED.key_money_months, o.key_money_months),
    equipment = coalesce(o.equipment, '{}'::jsonb) || coalesce(EXCLUDED.equipment, '{}'::jsonb), pet = coalesce(EXCLUDED.pet, o.pet), ad_yen = coalesce(EXCLUDED.ad_yen, o.ad_yen),
    usage_rank = greatest(o.usage_rank, EXCLUDED.usage_rank), usage_stage = rent_usage_stage(greatest(o.usage_rank, EXCLUDED.usage_rank)),
    sent_to_customer = o.sent_to_customer OR EXCLUDED.usage_rank >= 3,
    pickup_id = coalesce(EXCLUDED.pickup_id, o.pickup_id), attrs_at = now(), last_seen_at = greatest(o.last_seen_at, EXCLUDED.last_seen_at);
END;
$$;


-- 2026-11-05 竹内さん承認（同じ1行の歯止めを送付の trigger にも）: 試験の会話の送付の行は相場の観測の段（sent_to_customer・usage_rank）を上げない
CREATE OR REPLACE FUNCTION rent_observe_sent() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE r int;
BEGIN
  IF is_exam_conversation(NEW.conversation_id) THEN RETURN NEW; END IF;  -- 2026-11-05 試験の会話は相場の観測に入れない（弱い所 303）
  IF NEW.delivery = 'customer' AND coalesce(NEW.channel, '') NOT IN ('check', 'estimate')
     AND coalesce(NEW.source, '') NOT IN ('aix:property_check_result', 'aix:estimate_sheet') THEN
    r := CASE WHEN NEW.customer_reaction = 'interested' THEN 4 ELSE 3 END;
    UPDATE rent_observations SET sent_to_customer = true, sent_channel = coalesce(sent_channel, NEW.channel, NEW.source),
      usage_rank = greatest(usage_rank, r), usage_stage = rent_usage_stage(greatest(usage_rank, r))
      WHERE branch_id = 'osaka' AND unit_key = rent_unit_key(NEW.property_name, NEW.room_no);
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'rent_observe_sent: %', SQLERRM;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER rent_observe_sent_trg AFTER INSERT OR UPDATE OF customer_reaction ON sent_properties
  FOR EACH ROW EXECUTE FUNCTION rent_observe_sent();


-- 戻す時: rent_observe_pickup_apply・rent_observe_sent の先頭の is_exam_conversation の1行を外して流し直す（DROP FUNCTION IF EXISTS is_exam_conversation(text) はその後）

-- ══ 拡張（物件検索）の裏データを分かりやすく（2026-11-10・竹内さん OK・apply_migration ext_db_site_runs_views_1110 と同じ）══
-- 地図: chrome-extension/DB_STRUCTURE.md。サイトの正の呼び名は realpro / itandi / reins（拡張とやり取りする automation_commands.sites だけ realnetpro のまま）
-- sent_properties.site の埋め戻し（pickup_id → property_pickups.site）は migrate に入れない（22時以降に1回だけ手で流す）
-- ── (a1) サイトの呼び名を1つに揃える関数（データは書き換えない）────────────────
-- 正の呼び名: 'realpro' | 'itandi' | 'reins'。知らない値はそのまま返す（捨てない）。
CREATE OR REPLACE FUNCTION ext_site_key(v text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$
  SELECT CASE
    WHEN v IS NULL THEN NULL
    WHEN lower(btrim(v)) IN ('realpro', 'realnetpro', 'リアプロ', 'rp') THEN 'realpro'
    WHEN lower(btrim(v)) IN ('itandi', 'itandi bb', 'イタンジ') THEN 'itandi'
    WHEN lower(btrim(v)) IN ('reins', 'レインズ') THEN 'reins'
    ELSE v
  END
$$;
COMMENT ON FUNCTION ext_site_key(text) IS '拡張のサイトの呼び名を realpro/itandi/reins に揃える（realnetpro→realpro）。表・view で共通に使う';

-- 数字でない値（「1.5ヶ月」等）で view が落ちないように: 数字だけ numeric に・それ以外は NULL
CREATE OR REPLACE FUNCTION ext_num(v text) RETURNS numeric
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$
  SELECT CASE WHEN v ~ '^[[:space:]]*-?[0-9]+([.][0-9]+)?[[:space:]]*$' THEN btrim(v)::numeric END
$$;

-- ── (a2) 入る時に揃える（拒まない・書き換えるだけ）─────────────────────────────
-- CHECK 制約で拒むと、古い拡張が 'realnetpro' を送った時に行ごと失う（静かに壊れる）ので、BEFORE INSERT/UPDATE で揃える。
CREATE OR REPLACE FUNCTION ext_site_normalize_trg() RETURNS trigger
LANGUAGE plpgsql AS
$$
BEGIN
  NEW.site := ext_site_key(NEW.site);
  RETURN NEW;
END
$$;

-- site の列がある表（11/10 の本番の値: 全部 realpro/itandi/reins/null＝今は揃っている。今後の入口の歯止め）
DROP TRIGGER IF EXISTS trg_site_norm ON property_pickups;
CREATE TRIGGER trg_site_norm BEFORE INSERT OR UPDATE OF site ON property_pickups FOR EACH ROW EXECUTE FUNCTION ext_site_normalize_trg();
DROP TRIGGER IF EXISTS trg_site_norm ON property_candidate_pools;
CREATE TRIGGER trg_site_norm BEFORE INSERT OR UPDATE OF site ON property_candidate_pools FOR EACH ROW EXECUTE FUNCTION ext_site_normalize_trg();
DROP TRIGGER IF EXISTS trg_site_norm ON property_brain_judgments;
CREATE TRIGGER trg_site_norm BEFORE INSERT OR UPDATE OF site ON property_brain_judgments FOR EACH ROW EXECUTE FUNCTION ext_site_normalize_trg();
DROP TRIGGER IF EXISTS trg_site_norm ON search_audits;
CREATE TRIGGER trg_site_norm BEFORE INSERT OR UPDATE OF site ON search_audits FOR EACH ROW EXECUTE FUNCTION ext_site_normalize_trg();
DROP TRIGGER IF EXISTS trg_site_norm ON search_audit_causes;
CREATE TRIGGER trg_site_norm BEFORE INSERT OR UPDATE OF site ON search_audit_causes FOR EACH ROW EXECUTE FUNCTION ext_site_normalize_trg();
DROP TRIGGER IF EXISTS trg_site_norm ON screen_watch_events;
CREATE TRIGGER trg_site_norm BEFORE INSERT OR UPDATE OF site ON screen_watch_events FOR EACH ROW EXECUTE FUNCTION ext_site_normalize_trg();
DROP TRIGGER IF EXISTS trg_site_norm ON property_sheet_facts;
CREATE TRIGGER trg_site_norm BEFORE INSERT OR UPDATE OF site ON property_sheet_facts FOR EACH ROW EXECUTE FUNCTION ext_site_normalize_trg();
DROP TRIGGER IF EXISTS trg_site_norm ON rent_observations;
CREATE TRIGGER trg_site_norm BEFORE INSERT OR UPDATE OF site ON rent_observations FOR EACH ROW EXECUTE FUNCTION ext_site_normalize_trg();
DROP TRIGGER IF EXISTS trg_site_norm ON chrome_extension_feedback;
CREATE TRIGGER trg_site_norm BEFORE INSERT OR UPDATE OF site ON chrome_extension_feedback FOR EACH ROW EXECUTE FUNCTION ext_site_normalize_trg();

-- automation_commands.sites（'realnetpro'）と extension_devices.current_site（'realnetpro'）は **値を変えない**。
--   拡張の background.js が 'realnetpro' で分岐している（_bulkSite === "realnetpro" 等）・サーバーも 'realnetpro' で積む
--   （search-widen-chain.ts:56 commandSiteOf・auto-search-schedule.ts:275・web-brain-search.ts:15・search-override.ts:27）。
--   代わりに読むための揃えた列を足す（生成列＝書く側は何も変えなくてよい）。
ALTER TABLE automation_commands ADD COLUMN IF NOT EXISTS site_keys text[]
  GENERATED ALWAYS AS (array_replace(sites, 'realnetpro', 'realpro')) STORED;
COMMENT ON COLUMN automation_commands.site_keys IS 'sites を realpro/itandi/reins に揃えた写し（生成列・読む用）。拡張とのやり取りは sites（realnetpro）のまま';
ALTER TABLE extension_devices ADD COLUMN IF NOT EXISTS current_site_key text
  GENERATED ALWAYS AS (CASE WHEN current_site = 'realnetpro' THEN 'realpro' ELSE current_site END) STORED;
-- 2026-12-05 検索の見張り（search_audits が 11/21 から0件・検索していないのか記録の道が壊れたのか分からなかった）:
--   拡張の心拍（app/lib/extension-snapshots.ts searchWatchFields）に入っていた時だけ書く。送らない古い版は前の値を消さない
ALTER TABLE extension_devices ADD COLUMN IF NOT EXISTS last_search_at TIMESTAMPTZ;
ALTER TABLE extension_devices ADD COLUMN IF NOT EXISTS last_search_site TEXT;
ALTER TABLE extension_devices ADD COLUMN IF NOT EXISTS last_audit_sent_at TIMESTAMPTZ;
ALTER TABLE extension_devices ADD COLUMN IF NOT EXISTS last_audit_result TEXT;


-- ── (f) ピックアップ・候補に「どの検索の回か」を持たせる（search_audits.run_id へ結ぶ）──────────────
-- 11/10 本番: 直近14日の pickups 129 束のうち run_id で結べる物 0・同じお客様×サイト×時刻の突き合わせで 96（74%）だけ。
-- merge-pdfs は既に batch_owner.run_id を受け取っている（route.ts:277・369）＝サーバーだけで埋められる。
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS search_run_id TEXT;
ALTER TABLE property_pickups ADD COLUMN IF NOT EXISTS search_command_id TEXT;
CREATE INDEX IF NOT EXISTS idx_pickups_search_run ON property_pickups(search_run_id) WHERE search_run_id IS NOT NULL;
COMMENT ON COLUMN property_pickups.search_run_id IS 'この PDF を見つけた検索の1回（search_audits.run_id）。merge-pdfs の batch_owner.run_id／search_stamp から';
COMMENT ON COLUMN property_pickups.search_command_id IS '一括検索の指示（automation_commands.id）。merge-pdfs の search_command_id';
ALTER TABLE property_candidate_pools ADD COLUMN IF NOT EXISTS search_run_id TEXT;
CREATE INDEX IF NOT EXISTS idx_pcp_search_run ON property_candidate_pools(search_run_id) WHERE search_run_id IS NOT NULL;
COMMENT ON COLUMN property_candidate_pools.search_run_id IS '候補を集めた検索の1回（search_audits.run_id）。拡張の log-property-candidates に run_id を足してもらう（Cursor）';


-- ── (b) sent_properties に site（どのサイトから送ったか）────────────────────────
ALTER TABLE sent_properties ADD COLUMN IF NOT EXISTS site TEXT;
COMMENT ON COLUMN sent_properties.site IS '送った物件の出所のサイト（realpro/itandi/reins）。NULL＝分からない（LINE の画像の読み取り vision・スタッフの画像・古い行）';
DROP TRIGGER IF EXISTS trg_site_norm ON sent_properties;
CREATE TRIGGER trg_site_norm BEFORE INSERT OR UPDATE OF site ON sent_properties FOR EACH ROW EXECUTE FUNCTION ext_site_normalize_trg();
CREATE INDEX IF NOT EXISTS idx_sent_props_site ON sent_properties(site, sent_at DESC) WHERE site IS NOT NULL;
-- 埋め戻しは 06_backfill_after22.sql（22時以降に別に流す）


-- ── (e) リアプロ用・ITANDI 用の読みやすい view ──────────────────────────────
-- 1行＝検索の1回（search_audits）＋その回の指示・ピックアップ・送付の数。
-- 結び方: 指示＝command_id、ピックアップ＝search_run_id（(f) の後）→ 無い古い行は お客様×サイト×時刻（30分＋10分）で突き合わせ。
CREATE OR REPLACE VIEW v_search_runs WITH (security_invoker = true) AS
SELECT
  a.run_id,
  a.created_at                         AS started_at,
  a.finished_at,
  ext_site_key(a.site)                 AS site,
  a.property_customer_id,
  a.mode, a.trigger, a.is_wide, a.area_mode, a.pass, a.status, a.severity, a.cause_key,
  a.ext_version,
  a.command_id,
  c.command_type,
  c.payload ->> 'source'               AS command_source,
  ext_num(c.payload ->> 'rp_update_days')::int     AS cmd_rp_update_days,
  ext_num(c.payload ->> 'itandi_update_days')::int AS cmd_itandi_update_days,
  a.intended,
  a.filled,
  a.result,
  pk.pickup_rows,
  pk.pickup_sent_rows,
  pk.pickup_recommended,
  sp.sent_rows
FROM search_audits a
LEFT JOIN automation_commands c ON c.id::text = a.command_id
LEFT JOIN LATERAL (
  SELECT count(*)                                   AS pickup_rows,
         count(*) FILTER (WHERE p.status = 'sent')  AS pickup_sent_rows,
         count(*) FILTER (WHERE p.recommended > 0)  AS pickup_recommended,
         array_agg(p.id)                            AS pickup_ids
  FROM property_pickups p
  WHERE p.search_run_id = a.run_id
     OR (p.search_run_id IS NULL
         AND p.property_customer_id::text = a.property_customer_id
         AND ext_site_key(p.site) = ext_site_key(a.site)
         AND p.created_at BETWEEN a.created_at AND coalesce(a.finished_at, a.created_at + interval '30 minutes') + interval '10 minutes')
) pk ON true
LEFT JOIN LATERAL (
  SELECT count(*) AS sent_rows FROM sent_properties s WHERE s.pickup_id = ANY(pk.pickup_ids)
) sp ON true;
COMMENT ON VIEW v_search_runs IS '検索の1回＝1行（指示・条件・入った値・結果・ピックアップ・送付）。site は realpro/itandi/reins に揃えてある';

CREATE OR REPLACE VIEW v_search_runs_realpro WITH (security_invoker = true) AS
SELECT run_id, started_at, finished_at, property_customer_id, mode, trigger, is_wide, area_mode, status, severity, cause_key,
       command_id, command_source, cmd_rp_update_days AS update_days,
       intended -> 'route_ids'      AS route_ids,      -- リアプロの路線（route_id）
       intended -> 'station_names'  AS station_names,
       intended -> 'city_codes'     AS city_codes,     -- リアプロの区のコード
       intended -> 'town_names'     AS town_names,     -- リアプロの町字
       intended -> 'rent_max'       AS rent_max,
       intended -> 'floor_plan'     AS floor_plan,
       filled -> 'guide_stations'   AS guide_stations, -- 案内モードで押せなかった駅
       result, pickup_rows, pickup_sent_rows, pickup_recommended, sent_rows
FROM v_search_runs WHERE site = 'realpro';

CREATE OR REPLACE VIEW v_search_runs_itandi WITH (security_invoker = true) AS
SELECT run_id, started_at, finished_at, property_customer_id, mode, trigger, is_wide, area_mode, status, severity, cause_key,
       command_id, command_source,
       coalesce(cmd_itandi_update_days, ext_num(intended ->> 'rp_update_days')::int) AS update_days, -- ⚠ 今の拡張は ITANDI でも rp_update_days の鍵で入れる
       intended -> 'itandi_lines'   AS itandi_lines,   -- ITANDI の路線ラベル（高速電気軌道第1号線(…)）
       intended -> 'station_names'  AS station_names,
       intended -> 'ward_names'     AS ward_names,
       intended -> 'rent_max'       AS rent_max,
       intended -> 'floor_plan'     AS floor_plan,
       filled -> 'guide_stations'   AS guide_stations,
       result, pickup_rows, pickup_sent_rows, pickup_recommended, sent_rows
FROM v_search_runs WHERE site = 'itandi';

-- 候補（property_candidate_pools.candidates）を1件1行に開いた view。リアプロと ITANDI で鍵の形が違う（00_findings.md の表）ので、
-- 共通の鍵は列に・サイトだけの鍵は raw に残す。
CREATE OR REPLACE VIEW v_search_candidates WITH (security_invoker = true) AS
SELECT
  p.id                 AS pool_id,
  ext_site_key(p.site) AS site,
  p.property_customer_id,
  p.sent_at,
  p.search_run_id,
  ext_num(c ->> 'rank')::int       AS rank,
  c ->> 'name'               AS property_name,
  c ->> 'room_no'            AS room_no,        -- リアプロは 30日で 12/642 しか入っていない（ITANDI は全部）
  ext_num(c ->> 'rent')          AS rent,
  ext_num(c ->> 'admin_fee_yen') AS admin_fee_yen,
  c ->> 'floor_plan'         AS floor_plan,
  ext_num(c ->> 'area_sqm')      AS area_sqm,
  c ->> 'station'            AS station,
  ext_num(c ->> 'walk_minutes')  AS walk_minutes,
  c ->> 'ward'               AS ward,
  ext_num(c ->> 'ad_months')     AS ad_months,
  ext_num(c ->> 'ad_yen')        AS ad_yen,
  c ->> 'pdf_url'            AS pdf_url,
  c -> 'src'                 AS src,           -- 値の出所（ext＝拡張が読んだ／text:bld_text 等＝生の文字から埋めた）
  c                          AS raw
FROM property_candidate_pools p
CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(p.candidates) = 'array' THEN p.candidates ELSE '[]'::jsonb END) c;

-- ── rag_call_logs: RAG（match_* の RPC）ごとの見張り（2026-11-15 作業員H・竹内さん「精度の高い RAG か・統括ちゃんとできているか」）──
-- 出口（instrumentation.ts → app/lib/rag-watch-server.ts が globalThis.fetch を包む・RAG_WATCH=on の時だけ）で1回ずつ1行。
-- 問いの文・手本の中身は残さない（数と RPC の名前と引数の名前だけ）。毎朝 app/api/cron/rag-watch-daily が0件・失敗・遅いが続く RAG を拾う。
CREATE TABLE IF NOT EXISTS rag_call_logs (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  rpc TEXT NOT NULL,
  route TEXT,
  status INT,
  ok BOOLEAN,
  rows INT,
  top_sim REAL,
  ms INT,
  match_count INT,
  arg_keys TEXT[],
  error TEXT,
  env TEXT
);
CREATE INDEX IF NOT EXISTS idx_rag_call_logs_created ON rag_call_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rag_call_logs_rpc ON rag_call_logs(rpc, created_at DESC);
ALTER TABLE rag_call_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON rag_call_logs FROM anon, authenticated;

-- 2026-11-18 竹内さん「その作業を全部把握するために必要な事は保管するようにデータベースを強化する」（統括役の頼み・作業員M）:
--   work_items … 仕事1件＝1行で今の段を持つ台帳（work_log は経過を書き足す日誌で「何が終わっていないか」を1行で持てない）。
--     段は todo → building → built_off → testing → passed → on → done の順。ほかに blocked・waiting_owner・dropped。
--     お客様の文・名前は入れない（requested_quote は竹内さんの言葉だけ）。書くのはサーバーの鍵だけ（RLS 有効・ポリシーなし）。手で見る・足す: scripts/work-items.ts
--   work_item_events … 段の変わり（戻った・止まった理由が後から分かる）。
--   戻す: DROP TABLE IF EXISTS work_item_events; DROP TABLE IF EXISTS work_items;
CREATE TABLE IF NOT EXISTS work_items (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  area TEXT,
  origin TEXT,
  requested_at TIMESTAMPTZ,
  requested_quote TEXT,
  stage TEXT NOT NULL DEFAULT 'todo',
  done_definition TEXT NOT NULL DEFAULT '試験で悪化0 → 既定 on → 本番に入れて READY',
  owner TEXT,
  switch_name TEXT,
  switch_default TEXT,
  commits TEXT[] NOT NULL DEFAULT '{}',
  exam_labels TEXT[] NOT NULL DEFAULT '{}',
  exam_result TEXT,
  kb_ids TEXT[] NOT NULL DEFAULT '{}',
  work_log_task TEXT,
  owner_question_id BIGINT,
  quality_target TEXT,
  priority INT,
  blocker TEXT,
  next_step TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  done_at TIMESTAMPTZ,
  CONSTRAINT work_items_stage_chk CHECK (stage IN ('todo', 'building', 'built_off', 'testing', 'passed', 'on', 'done', 'blocked', 'waiting_owner', 'dropped')),
  CONSTRAINT work_items_origin_chk CHECK (origin IS NULL OR origin IN ('meeting', 'owner_request', 'found_gap', 'built_off')),
  CONSTRAINT work_items_switch_default_chk CHECK (switch_default IS NULL OR switch_default IN ('off', 'shadow', 'on'))
);
CREATE INDEX IF NOT EXISTS idx_work_items_stage_priority ON work_items(stage, priority);
CREATE INDEX IF NOT EXISTS idx_work_items_area ON work_items(area);
CREATE UNIQUE INDEX IF NOT EXISTS uq_work_items_switch ON work_items(switch_name) WHERE switch_name IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_work_items_work_log_task ON work_items(work_log_task) WHERE work_log_task IS NOT NULL;
ALTER TABLE work_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_items FROM anon, authenticated;
REVOKE ALL ON SEQUENCE work_items_id_seq FROM anon, authenticated;
CREATE TABLE IF NOT EXISTS work_item_events (
  id BIGSERIAL PRIMARY KEY,
  item_id BIGINT NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  from_stage TEXT,
  to_stage TEXT,
  actor TEXT,
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_work_item_events_item ON work_item_events(item_id, at DESC);
ALTER TABLE work_item_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_item_events FROM anon, authenticated;
REVOKE ALL ON SEQUENCE work_item_events_id_seq FROM anon, authenticated;

-- 2026-11-21 竹内さん「この俺の指摘のようなのをちゃんと理解して自己改善していく仕組みを作って」「この指摘の部分もちゃんとデータベースを作って強化していく。
--   設計知見と協力して自己改善していける仕組みを作る。それと試験の部分とも連携する仕組みを作る」（統括役の頼み・作業員N・台帳 #472）:
--   owner_pointers … 竹内さんの指摘1つ＝1行。型（kinds）で分け、その型の点検を全分野で回した日時と見つけた穴の数、つないだ台帳・設計知見・試験の問題を持つ。
--     型: not_delivered 届いていない／unread 読めていない／link_broken 連携が切れている／not_subdivided 細分化が足りない／no_measure 物差しが無い／
--         no_rule 決まりが無い／left_off off のまま／no_grasp 把握が無い／exam 試験／process 回し方／outage 本番の故障／other
--     状態: received 受けた → checked 点検済み → fixing 直し中 → exam_passed 試験で悪化0 → on → ready → closed
--     quote は竹内さんの言葉だけ（お客様の文・名前は入れない）。書くのはサーバーの鍵だけ（RLS 有効・ポリシーなし）。
--   owner_pointer_events … 状態の変わりと点検の記録（何を回して何が見つかったか）。
--   戻す: DROP TABLE IF EXISTS owner_pointer_events; DROP TABLE IF EXISTS owner_pointers;
CREATE TABLE IF NOT EXISTS owner_pointers (
  id BIGSERIAL PRIMARY KEY,
  said_at TIMESTAMPTZ NOT NULL,
  quote TEXT NOT NULL,
  kinds TEXT[] NOT NULL DEFAULT '{}',
  areas TEXT[] NOT NULL DEFAULT '{}',
  state TEXT NOT NULL DEFAULT 'received',
  work_item_ids BIGINT[] NOT NULL DEFAULT '{}',
  kb_ids TEXT[] NOT NULL DEFAULT '{}',
  owner_question_ids UUID[] NOT NULL DEFAULT '{}',
  kb_draft TEXT,
  learned_kb_id TEXT,
  checked_at TIMESTAMPTZ,
  checked_gaps INT,
  check_detail JSONB,
  exam_qids TEXT[] NOT NULL DEFAULT '{}',
  exam_candidates JSONB NOT NULL DEFAULT '[]',
  source TEXT,
  source_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ,
  CONSTRAINT owner_pointers_state_chk CHECK (state IN ('received', 'checked', 'fixing', 'exam_passed', 'on', 'ready', 'closed')),
  CONSTRAINT owner_pointers_kinds_chk CHECK (kinds <@ ARRAY['no_foundation', 'not_delivered', 'unread', 'link_broken', 'not_subdivided', 'no_measure', 'no_rule', 'left_off', 'no_grasp', 'exam', 'process', 'outage', 'other']::TEXT[]),
  CONSTRAINT owner_pointers_areas_chk CHECK (areas <@ ARRAY['reply', 'aix1', 'aix2', 'property_pick', 'image', 'route_map', 'foundation', 'exam', 'promise', 'conductor', 'search', 'other']::TEXT[]),
  CONSTRAINT owner_pointers_source_chk CHECK (source IS NULL OR source IN ('work_item', 'chat', 'screenshot', 'meeting', 'kb'))
);
CREATE INDEX IF NOT EXISTS idx_owner_pointers_state ON owner_pointers(state, said_at DESC);
-- 2026-12-23 作業員W1（竹内さんの決め 6b99087e・統括役の頼み）: 設計知見の口（kb-insert が竹内さんの決定を入れた時・帳面の掃き）の行は source=kb。もう作った表は CHECK を作り直す
ALTER TABLE owner_pointers DROP CONSTRAINT IF EXISTS owner_pointers_source_chk;
ALTER TABLE owner_pointers ADD CONSTRAINT owner_pointers_source_chk CHECK (source IS NULL OR source IN ('work_item', 'chat', 'screenshot', 'meeting', 'kb'));
-- 2026-11-21 作業員N（作業員G の頼み・統括役の決め）: 分野に search（物件検索・拡張・統括Pro）を足す。もう作った表は CHECK を作り直す
ALTER TABLE owner_pointers DROP CONSTRAINT IF EXISTS owner_pointers_areas_chk;
ALTER TABLE owner_pointers ADD CONSTRAINT owner_pointers_areas_chk CHECK (areas <@ ARRAY['reply', 'aix1', 'aix2', 'property_pick', 'image', 'route_map', 'foundation', 'exam', 'promise', 'conductor', 'search', 'other']::TEXT[]);
-- 2026-11-21 作業員N（芯① 土台が無い・統括役の頼み）: 型に no_foundation を足す。もう作った表は CHECK を作り直す
ALTER TABLE owner_pointers DROP CONSTRAINT IF EXISTS owner_pointers_kinds_chk;
ALTER TABLE owner_pointers ADD CONSTRAINT owner_pointers_kinds_chk CHECK (kinds <@ ARRAY['no_foundation', 'not_delivered', 'unread', 'link_broken', 'not_subdivided', 'no_measure', 'no_rule', 'left_off', 'no_grasp', 'exam', 'process', 'outage', 'other']::TEXT[]);
CREATE INDEX IF NOT EXISTS idx_owner_pointers_kinds ON owner_pointers USING GIN (kinds);
CREATE UNIQUE INDEX IF NOT EXISTS uq_owner_pointers_source ON owner_pointers(source, source_ref) WHERE source_ref IS NOT NULL;
ALTER TABLE owner_pointers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON owner_pointers FROM anon, authenticated;
REVOKE ALL ON SEQUENCE owner_pointers_id_seq FROM anon, authenticated;
CREATE TABLE IF NOT EXISTS owner_pointer_events (
  id BIGSERIAL PRIMARY KEY,
  pointer_id BIGINT NOT NULL REFERENCES owner_pointers(id) ON DELETE CASCADE,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  kind TEXT NOT NULL,
  from_state TEXT,
  to_state TEXT,
  actor TEXT,
  detail JSONB,
  note TEXT,
  CONSTRAINT owner_pointer_events_kind_chk CHECK (kind IN ('state', 'check', 'kb', 'exam', 'link'))
);
CREATE INDEX IF NOT EXISTS idx_owner_pointer_events_pointer ON owner_pointer_events(pointer_id, at DESC);
-- 2026-11-21 作業員N（自己改善の統括の土台・統括役の点検表 ④⑤）:
--   work_items.owner_question_uuid … owner_questions.id は UUID なのに、work_items.owner_question_id は BIGINT で結べなかった。新しい列で結ぶ（古い列は使わない）
--   work_item_events.kind … stage（段の変わり）／assign（作業員に渡した）／return（返ってきた）／note（経過）。割り振りの記録を同じ表で持つ
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS owner_question_uuid UUID;
ALTER TABLE work_item_events ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'stage';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'work_item_events_kind_chk') THEN
    ALTER TABLE work_item_events ADD CONSTRAINT work_item_events_kind_chk CHECK (kind IN ('stage', 'assign', 'return', 'note'));
  END IF;
END $$;
-- 2026-11-21 作業員N（自己改善の統括の土台 ①・台帳 #473）: quality_daily … 毎日の質の数を1つの表に（物差しの名前 × 範囲 × 日で1行）。
--   毎朝の1枚（scripts/self-improve.ts）が書き、前の日・前の週と比べて上がった・下がったを出す。数だけ（お客様の文・名前は入れない）。
--   範囲: takeuchi（竹内さんの番）・all（全体）・draft（下書き）・employee。戻す: DROP TABLE IF EXISTS quality_daily;
CREATE TABLE IF NOT EXISTS quality_daily (
  id BIGSERIAL PRIMARY KEY,
  day DATE NOT NULL,
  metric TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'all',
  value NUMERIC,
  n INT,
  source TEXT,
  detail JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT quality_daily_scope_chk CHECK (scope IN ('takeuchi', 'all', 'draft', 'employee')),
  CONSTRAINT quality_daily_uniq UNIQUE (day, metric, scope)
);
CREATE INDEX IF NOT EXISTS idx_quality_daily_metric ON quality_daily(metric, day DESC);
ALTER TABLE quality_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON quality_daily FROM anon, authenticated;
REVOKE ALL ON SEQUENCE quality_daily_id_seq FROM anon, authenticated;
ALTER TABLE owner_pointer_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON owner_pointer_events FROM anon, authenticated;
REVOKE ALL ON SEQUENCE owner_pointer_events_id_seq FROM anon, authenticated;

-- 2026-11-23 作業員P（竹内さん「この予測と今の部分と次の部分を把握するように連携するように」・台帳 #610）: 見込み・今・次を1つにつなぐ。
--   work_items.forecast_* … 作業1件の見込み（動かす数＝quality_daily の metric と同じ名前・書き手の選び方・地図の葉・前の値・幅・根拠）。
--   measured_* / forecast_checks … 本番に入って 7日・14日の実測（同じ数え方・同じ書き手の選び方）。forecast_gap_cause … 外れの原因の4つ（材料／読み違い／返信か AIX かの判断／数え方）。
--   forecast_exam … 試験での見込みの確かめ（葉ごとの前→後の○）。scripts/work-items.ts --forecast / --map / --forecast-check・自己改善の芯（self-improve）が読む。
--   戻す: ALTER TABLE work_items DROP COLUMN forecast_metric, ...（列を落とす）
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS forecast_metric TEXT;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS forecast_writer_select TEXT;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS forecast_leaf TEXT;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS forecast_window_days INT;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS forecast_before NUMERIC;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS forecast_before_n INT;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS forecast_low NUMERIC;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS forecast_high NUMERIC;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS forecast_basis TEXT;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS forecast_at TIMESTAMPTZ;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS forecast_start_at TIMESTAMPTZ;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS measured_after NUMERIC;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS measured_n INT;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS measured_at TIMESTAMPTZ;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS forecast_checks JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS forecast_verdict TEXT;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS forecast_gap_cause TEXT;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS forecast_gap_note TEXT;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS forecast_exam JSONB;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'work_items_forecast_writer_chk') THEN
    ALTER TABLE work_items ADD CONSTRAINT work_items_forecast_writer_chk CHECK (forecast_writer_select IS NULL OR forecast_writer_select IN ('style', 'device', 'all'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'work_items_forecast_verdict_chk') THEN
    ALTER TABLE work_items ADD CONSTRAINT work_items_forecast_verdict_chk CHECK (forecast_verdict IS NULL OR forecast_verdict IN ('pending', 'in', 'below', 'above'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'work_items_forecast_gap_cause_chk') THEN
    ALTER TABLE work_items ADD CONSTRAINT work_items_forecast_gap_cause_chk CHECK (forecast_gap_cause IS NULL OR forecast_gap_cause IN ('material', 'misread', 'aix_turn_as_reply', 'counting'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_work_items_forecast_metric ON work_items(forecast_metric) WHERE forecast_metric IS NOT NULL;
-- 2026-11-23 作業員N2（竹内さんの決定 KB 0f38f47f・統括役の頼み・名前は作業員P と揃えた）:
--   work_items.conductor_reach … 地図の穴（自動で足した行）が統括に届いているか（未確認／届いている／届いていない）。決め方は metric-map.leafReachOf
--   （conductor_lessons の現行の leaf_keys が穴の葉か上か下を指すか）。self-improve が穴を足す時に付け、週に1回 届いていない物を統括役に出す。
--   戻す: ALTER TABLE work_items DROP CONSTRAINT IF EXISTS work_items_conductor_reach_chk; ALTER TABLE work_items DROP COLUMN IF EXISTS conductor_reach;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS conductor_reach TEXT;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'work_items_conductor_reach_chk') THEN
    ALTER TABLE work_items ADD CONSTRAINT work_items_conductor_reach_chk CHECK (conductor_reach IS NULL OR conductor_reach IN ('未確認', '届いている', '届いていない'));
  END IF;
END $$;
-- 2026-12-26 統括役（竹内さん 12/26 1時「足して良い」・問い b318d2e7・柱8 #1783・KB f539dace・本番に流した: work_items_pillar_progress_1226）:
--   絶対リスト（【絶対・柱N】の行・KB 8a553342）の「今やる1つ」と「24時間進まない」を、題の文字でなく列で数える。
--   parent_id … この行がどの柱の子か（柱の行の id）。pillar_order … 柱の中の順（小さいほど前・今やる1つ＝済みでない子のうち一番前）。
--   progress_at … 本当に進んだ時刻。下のトリガーが、段が前に進んだ時（building・built_off・testing・passed・on・done へ）・commits・exam_labels・exam_result・
--     done_at・measured_after が変わった時だけ now() を入れる。next_step の注記・持ち主・順の変更・todo への戻しでは動かない（12/25 08:27 の一斉の注記で
--     更新の時刻が新しくなり、72時間の止まりが 0 に見えた）。呼ぶ側が progress_at を明示して入れた時はそのまま。読む所: ~/.claude/hooks/sync-sumora-memory.js（始めの表示の柱と赤）。
--   流した後に、既存の行は work_item_events の段の出来事（前へ進んだ物）の最後の時刻で progress_at を埋め、柱の子 42本に parent_id と pillar_order を付けた。
--   戻す: DROP TRIGGER IF EXISTS trg_work_items_progress_at ON work_items; DROP FUNCTION IF EXISTS public.work_items_set_progress_at();
--     DROP INDEX IF EXISTS idx_work_items_parent; ALTER TABLE work_items DROP COLUMN IF EXISTS parent_id, DROP COLUMN IF EXISTS pillar_order, DROP COLUMN IF EXISTS progress_at;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS parent_id BIGINT REFERENCES work_items(id) ON DELETE SET NULL;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS pillar_order INT;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS progress_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_work_items_parent ON work_items(parent_id, pillar_order) WHERE parent_id IS NOT NULL;
COMMENT ON COLUMN work_items.parent_id IS '柱の親: この行がどの【絶対・柱N】の行の子か（柱の行の id）。NULL＝柱の子でない（竹内さん 12/26「足して良い」・b318d2e7）';
COMMENT ON COLUMN work_items.pillar_order IS '柱の中の順: 小さいほど前。今やる1つ＝済みでない子のうち一番前';
COMMENT ON COLUMN work_items.progress_at IS '本当に進んだ時刻: 段が前に進んだ時（building・built_off・testing・passed・on・done へ）・commits・exam_labels・exam_result・done_at・measured_after が変わった時だけトリガーが付ける（注記・持ち主・順の変更・todo への戻しでは動かない）';
CREATE OR REPLACE FUNCTION public.work_items_set_progress_at() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $func$
BEGIN
  IF NEW.progress_at IS DISTINCT FROM OLD.progress_at THEN
    RETURN NEW;
  END IF;
  IF (NEW.stage IS DISTINCT FROM OLD.stage AND NEW.stage IN ('building','built_off','testing','passed','on','done'))
     OR NEW.commits IS DISTINCT FROM OLD.commits
     OR NEW.exam_labels IS DISTINCT FROM OLD.exam_labels
     OR NEW.exam_result IS DISTINCT FROM OLD.exam_result
     OR NEW.done_at IS DISTINCT FROM OLD.done_at
     OR NEW.measured_after IS DISTINCT FROM OLD.measured_after THEN
    NEW.progress_at := now();
  END IF;
  RETURN NEW;
END
$func$;
-- 本体の引用符は func の形のドル引用（app/lib/sql-split.ts が中のセミコロンで分けないのは、ドル2つと func の形の2つだけ。この注釈にドルの字を書くと数え方が狂う）。トリガーは DROP せず CREATE OR REPLACE（間で止まって消えない）
CREATE OR REPLACE TRIGGER trg_work_items_progress_at BEFORE UPDATE ON work_items FOR EACH ROW EXECUTE FUNCTION public.work_items_set_progress_at();
-- 2026-12-29 統括役（竹内さん 12/29 12時台「たしてよい」・問い 042cebf9・柱8 #2063・KB 303df21a・ba65b366・本番に流した: work_items_return_to_1229）:
--   return_to … 割り込みで別の仕事に移った時の戻り先。この行（割り込みの仕事 S）が済む・夜待ちになったら戻る優先の仕事 P の id。
--   入れ子（S の途中で S2）は S2.return_to=S・S.return_to=P と積む。進みの印ではない（上の progress_at のトリガーは見ない）。
--   読む所: 手が空いた時の次を出す台本・始めの表示（~/.claude/hooks/sync-sumora-memory.js）・改善の流れの点検（#2063）。
--   戻す: DROP INDEX IF EXISTS idx_work_items_return_to; ALTER TABLE work_items DROP CONSTRAINT IF EXISTS work_items_return_to_not_self_chk; ALTER TABLE work_items DROP COLUMN IF EXISTS return_to;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS return_to BIGINT REFERENCES work_items(id) ON DELETE SET NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'work_items_return_to_not_self_chk') THEN
    ALTER TABLE work_items ADD CONSTRAINT work_items_return_to_not_self_chk CHECK (return_to IS NULL OR return_to <> id);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_work_items_return_to ON work_items(return_to) WHERE return_to IS NOT NULL;
COMMENT ON COLUMN work_items.return_to IS '戻り先: 割り込みで別の仕事に移った時、この行（割り込みの仕事）が済んだら戻る優先の仕事の id。NULL＝割り込みでない。入れ子は積む（S2.return_to=S・S.return_to=P）。進みの印ではない（竹内さん 12/29「たしてよい」・問い 042cebf9・#2063・KB 303df21a）';
-- 2027-01-01 作業員W1（台帳 #2235 問1・竹内さん 01/01 20時台「おすすめですすめていって」＝ア・本番に流した: 統括役の apply_migration 20:5x）:
--   root_keys … その行の根が説明する竹内さんとの一致の外れの根の鍵。形は scripts/lib/root-keys.ts の1つ（det:<検出器 B21・W05 等＝返信と AIX をまたいで1つ>・
--   root:<層>:<型>＝quality_daily の root_layer の型の鍵・aix:<層>:<型>＝aix_root の型の鍵・weak:<brain_weaknesses の key>）。
--   書く: 行を作る道具（work-items --add --root-keys・found-gap-ledger・weakness-bridge-run・audit-brain-direction-loss・audit-aix-takeuchi-root・pillar-intake の束）が
--   rootKeysMerge を通して。今ある行は scripts/root-keys-backfill.ts の案を統括役が読んでから。読む: 見立て係（scripts/backlog-st2.ts の missOfRow）と柱の並べ（外れの件数で並べる・題の語で当てない）。
--   進みの印ではない（上の progress_at のトリガーは見ない）。お客様の文・名前は入れない（鍵だけ）。
--   戻す: DROP INDEX IF EXISTS idx_work_items_root_keys; ALTER TABLE work_items DROP COLUMN IF EXISTS root_keys;
ALTER TABLE work_items ADD COLUMN IF NOT EXISTS root_keys TEXT[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS idx_work_items_root_keys ON work_items USING GIN (root_keys);
COMMENT ON COLUMN work_items.root_keys IS '根の鍵: この行の根が説明する外れの根（det:<検出器>・root:<層>:<型>・aix:<層>:<型>・weak:<弱い所の key>）。形は scripts/lib/root-keys.ts。行を作る道具と外れの根の数えが書き、見立て係と柱の並べが外れの件数を数える（#2235 問1）';
-- metric_map_nodes … 数ごとの地図（木）の1日分。根（数の名前）× 書き手の選び方 × 葉の鍵（<根>/<段>=<値>/…）で1行。
--   葉には伸びしろ・順位・動かす作業（work_items の id）・次の一手・止まっている理由・判断保留（n が小さい）・穴（作業の無い大きな葉）を持つ。数だけ（お客様の文・名前は入れない）。
--   戻す: DROP TABLE IF EXISTS metric_map_nodes;
CREATE TABLE IF NOT EXISTS metric_map_nodes (
  id BIGSERIAL PRIMARY KEY,
  day DATE NOT NULL,
  root_metric TEXT NOT NULL,
  writer_select TEXT NOT NULL DEFAULT 'style',
  window_days INT,
  node_key TEXT NOT NULL,
  parent_key TEXT,
  depth INT NOT NULL DEFAULT 0,
  dim TEXT,
  val TEXT,
  label TEXT,
  n INT NOT NULL DEFAULT 0,
  ok INT NOT NULL DEFAULT 0,
  misses INT NOT NULL DEFAULT 0,
  value NUMERIC,
  is_leaf BOOLEAN NOT NULL DEFAULT false,
  hold BOOLEAN NOT NULL DEFAULT false,
  hole BOOLEAN NOT NULL DEFAULT false,
  gain NUMERIC,
  score NUMERIC,
  rank INT,
  item_ids BIGINT[] NOT NULL DEFAULT '{}',
  next_step TEXT,
  blocker TEXT,
  exam_problems INT,
  detail JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT metric_map_nodes_writer_chk CHECK (writer_select IN ('style', 'device', 'all')),
  CONSTRAINT metric_map_nodes_uniq UNIQUE (day, root_metric, writer_select, node_key)
);
CREATE INDEX IF NOT EXISTS idx_metric_map_nodes_root ON metric_map_nodes(root_metric, writer_select, day DESC);
ALTER TABLE metric_map_nodes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON metric_map_nodes FROM anon, authenticated;
REVOKE ALL ON SEQUENCE metric_map_nodes_id_seq FROM anon, authenticated;
-- exam_leaf_links … 試験の問題（brain-exam の spec.json の id 等）を地図の葉に当てる表。当たらない問題・問題が0の葉は scripts/exam-leaf.ts が一覧に出す。
-- exam_leaf_results … 試験の結果を葉に戻す（試験の1本 × 葉で 前→後 の○）。本番の実測の前の「試験での見込みの確かめ」。
--   戻す: DROP TABLE IF EXISTS exam_leaf_results; DROP TABLE IF EXISTS exam_leaf_links;
CREATE TABLE IF NOT EXISTS exam_leaf_links (
  id BIGSERIAL PRIMARY KEY,
  problem_id TEXT NOT NULL,
  exam_set TEXT NOT NULL DEFAULT 'brain-exam',
  root_metric TEXT NOT NULL,
  leaf_key TEXT NOT NULL,
  how TEXT,
  tagged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT exam_leaf_links_uniq UNIQUE (problem_id, exam_set, root_metric)
);
CREATE INDEX IF NOT EXISTS idx_exam_leaf_links_leaf ON exam_leaf_links(root_metric, leaf_key);
ALTER TABLE exam_leaf_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON exam_leaf_links FROM anon, authenticated;
REVOKE ALL ON SEQUENCE exam_leaf_links_id_seq FROM anon, authenticated;
CREATE TABLE IF NOT EXISTS exam_leaf_results (
  id BIGSERIAL PRIMARY KEY,
  run_label TEXT NOT NULL,
  before_label TEXT,
  root_metric TEXT NOT NULL,
  leaf_key TEXT NOT NULL,
  n_problems INT NOT NULL DEFAULT 0,
  before_ok INT,
  after_ok INT,
  worse TEXT[] NOT NULL DEFAULT '{}',
  better TEXT[] NOT NULL DEFAULT '{}',
  at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT exam_leaf_results_uniq UNIQUE (run_label, root_metric, leaf_key)
);
CREATE INDEX IF NOT EXISTS idx_exam_leaf_results_leaf ON exam_leaf_results(root_metric, leaf_key, at DESC);
ALTER TABLE exam_leaf_results ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON exam_leaf_results FROM anon, authenticated;
REVOKE ALL ON SEQUENCE exam_leaf_results_id_seq FROM anon, authenticated;
-- conductor_lessons.leaf_keys … 試験の学び（exam-lessons・conductor_lessons）に地図の葉の印（同じ葉の学びを地図から引く・形だけ・書くのは exam-leaf.ts --lessons）
ALTER TABLE conductor_lessons ADD COLUMN IF NOT EXISTS leaf_keys TEXT[] NOT NULL DEFAULT '{}';

-- 2026-11-28 作業員L（統括役の決め: 試験の費用は llm_usage_logs の名札で数えるのを正にする）: 晩ごと（JST の日付を12時で切る）の試験の費用を 係の試験／手元の試験／ほか に分けて返す（読むだけ）。
--   単価は app/lib/llm-price.ts の ALT_PRICES と同じ（DeepSeek は混雑時間＝平日 UTC 01-04・06-10 に2倍）。Claude と test-blocked は数えない（試験は DeepSeek・OpenAI）。
--   係の試験＝route が script:brain-exam-main-*（基準）か、名札が exam_runs.label にある物（係が流した on の回）・手元の試験＝そのほかの script:brain-exam*（名札ごと）・ほか＝残り（名札ごと）
CREATE OR REPLACE FUNCTION exam_cost_by_night(p_from date, p_to date)
RETURNS TABLE(night date, cat text, route text, n bigint, usd numeric)
LANGUAGE sql STABLE AS $$
  WITH u AS (
    SELECT (l.created_at + interval '9 hours' - interval '12 hours')::date AS night,
      COALESCE(l.route, '-') AS route,
      ((COALESCE(l.input_uncached, 0) * pr.p_in + COALESCE(l.cache_read, 0) * pr.p_read + COALESCE(l.output_tokens, 0) * pr.p_out) / 1e6)
        * CASE WHEN pr.peak AND extract(isodow FROM l.created_at AT TIME ZONE 'UTC') BETWEEN 1 AND 5
                AND (extract(hour FROM l.created_at AT TIME ZONE 'UTC') BETWEEN 1 AND 3 OR extract(hour FROM l.created_at AT TIME ZONE 'UTC') BETWEEN 6 AND 9)
               THEN 2 ELSE 1 END AS usd
    FROM llm_usage_logs l
    CROSS JOIN LATERAL (SELECT
      CASE WHEN l.model ~ 'deepseek-v4-pro|deepseek-pro' THEN 0.66 WHEN l.model ~ 'deepseek' THEN 0.15 WHEN l.model ~ '^gpt-6[.]2-astra' THEN 8 WHEN l.model ~ '^gpt-6[.]2-sol' THEN 2
           WHEN l.model ~ '^gpt-6[.]1-terra' THEN 1 WHEN l.model ~ '^gpt-6-luna' THEN 0.1 WHEN l.model = 'text-embedding-3-small' THEN 0.02 WHEN l.model ~ '^jev:|jev-' THEN 0.042 ELSE 0 END AS p_in,
      CASE WHEN l.model ~ 'deepseek-v4-pro|deepseek-pro' THEN 0.022 WHEN l.model ~ 'deepseek' THEN 0.003 WHEN l.model ~ '^gpt-6[.]2-astra' THEN 0.4 WHEN l.model ~ '^gpt-6[.]2-sol' THEN 0.1
           WHEN l.model ~ '^gpt-6[.]1-terra' THEN 0.05 WHEN l.model ~ '^gpt-6-luna' THEN 0.01 WHEN l.model = 'text-embedding-3-small' THEN 0.02 WHEN l.model ~ '^jev:|jev-' THEN 0.042 ELSE 0 END AS p_read,
      CASE WHEN l.model ~ 'deepseek-v4-pro|deepseek-pro' THEN 1.98 WHEN l.model ~ 'deepseek' THEN 0.6 WHEN l.model ~ '^gpt-6[.]2-astra' THEN 40 WHEN l.model ~ '^gpt-6[.]2-sol' THEN 10
           WHEN l.model ~ '^gpt-6[.]1-terra' THEN 5 WHEN l.model ~ '^gpt-6-luna' THEN 0.5 ELSE 0 END AS p_out,
      (l.model ~ 'deepseek') AS peak) pr
    WHERE l.env LIKE 'local%'
      -- 2026-11-29 作業員L（統括役の頼み）: 拡張の学び（learn_supervisor_pro 等・名札 learn_*）は手元で流すが試験ではない＝試験の費用から外す
      AND COALESCE(l.action, '') !~ '^learn_'
      AND l.created_at >= (p_from::timestamp + interval '12 hours' - interval '9 hours')
      AND l.created_at < ((p_to + 1)::timestamp + interval '12 hours' - interval '9 hours')
  ), er AS (
    SELECT DISTINCT e.label FROM exam_runs e WHERE e.created_at >= (p_from::timestamp - interval '14 days')
  ), c AS (
    SELECT u.night,
      CASE WHEN u.route ~ '^script:brain-exam-main-' OR er.label IS NOT NULL THEN 'main' WHEN u.route ~ '^script:brain-exam' THEN 'own' ELSE 'other' END AS cat,
      u.route, u.usd
    FROM u LEFT JOIN er ON er.label = substring(u.route FROM '^script:brain-exam-(.*)$')
  )
  SELECT c.night, c.cat, CASE WHEN c.cat = 'main' THEN NULL ELSE c.route END AS route, count(*)::bigint AS n, round(sum(c.usd)::numeric, 4) AS usd
  FROM c WHERE c.usd > 0
  GROUP BY 1, 2, 3
$$;
REVOKE ALL ON FUNCTION exam_cost_by_night(date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION exam_cost_by_night(date, date) TO service_role;
-- 2026-11-29 作業員L（#670・竹内さん 11/29「本番のブレインと書き手もちゃんと分析して切り替えれるように」）: 本番の影の比べ（PROVIDER_SHADOW・既定 off）の OpenAI の答え。送らない・記録だけ
CREATE TABLE IF NOT EXISTS provider_shadow_logs (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  conversation_id UUID,
  action TEXT NOT NULL,
  model TEXT NOT NULL,
  output TEXT NOT NULL DEFAULT '',
  usd NUMERIC NOT NULL DEFAULT 0,
  ms INTEGER NOT NULL DEFAULT 0,
  ok BOOLEAN NOT NULL DEFAULT false,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_provider_shadow_logs_conv ON provider_shadow_logs(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_provider_shadow_logs_at ON provider_shadow_logs(created_at DESC);
ALTER TABLE provider_shadow_logs ENABLE ROW LEVEL SECURITY;
-- 2026-11-30 作業員L（統括役の決め・12/4 に all の前に）: 組の鍵（要求の system のハッシュ＝llm_usage_logs.sys_key_full と同じ・お客様の番の時刻）
ALTER TABLE provider_shadow_logs ADD COLUMN IF NOT EXISTS req_key TEXT;
ALTER TABLE provider_shadow_logs ADD COLUMN IF NOT EXISTS turn_at TIMESTAMPTZ;
-- 2026-11-30 作業員L: 影の費用の控え（今月の OpenAI の型ごとのトークンの合計）を rpc 1回で（5万行の読みをやめる・値段はアプリの表で掛ける）
CREATE OR REPLACE FUNCTION llm_usage_tokens_by_model(p_since timestamptz, p_model_like text)
RETURNS TABLE(model text, input_uncached bigint, cache_read bigint, output_tokens bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT l.model, SUM(COALESCE(l.input_uncached, 0))::bigint, SUM(COALESCE(l.cache_read, 0))::bigint, SUM(COALESCE(l.output_tokens, 0))::bigint
  FROM llm_usage_logs l WHERE l.created_at >= p_since AND l.model LIKE p_model_like GROUP BY l.model
$fn$;
REVOKE ALL ON FUNCTION llm_usage_tokens_by_model(timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION llm_usage_tokens_by_model(timestamptz, text) TO service_role;

-- 2026-12-06 作業員A（竹内さんの決め「本番の会話で影の比べ」・BRAIN_SHADOW_COMPARE 既定 off）: 影に回す直しの表（統括役が決める）と影の記録（1番×1スイッチ＝1行）
CREATE TABLE IF NOT EXISTS shadow_targets (
  switch_name TEXT PRIMARY KEY,
  stage TEXT NOT NULL DEFAULT 'off',
  priority INTEGER NOT NULL DEFAULT 5,
  max_per_day INTEGER NOT NULL DEFAULT 10,
  target_mark TEXT,
  note TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE shadow_targets ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS shadow_brain_runs (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  conversation_id TEXT NOT NULL,
  analyzed_msg_ts TIMESTAMPTZ,
  switch_name TEXT NOT NULL,
  marked BOOLEAN NOT NULL DEFAULT false,
  off_action TEXT,
  off_reply_mode TEXT,
  off_check_pattern TEXT,
  on_action TEXT,
  on_reply_mode TEXT,
  on_check_pattern TEXT,
  differs BOOLEAN,
  on_marks JSONB,
  usd NUMERIC NOT NULL DEFAULT 0,
  ms INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  staff_actions JSONB,
  off_hit BOOLEAN,
  on_hit BOOLEAN,
  outcome TEXT,
  scored_at TIMESTAMPTZ,
  question_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_shadow_brain_runs_switch_at ON shadow_brain_runs(switch_name, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_shadow_brain_runs_turn ON shadow_brain_runs(conversation_id, analyzed_msg_ts);
CREATE INDEX IF NOT EXISTS idx_shadow_brain_runs_at ON shadow_brain_runs(created_at DESC);
ALTER TABLE shadow_brain_runs ENABLE ROW LEVEL SECURITY;
-- 2026-12-06 21時台 作業員A（竹内さんの決め「影の比べを DeepSeek で回す」・BRAIN_SHADOW_PROVIDER 既定 off）: 行の provider（claude＝本番の Claude の off と比べる・deepseek＝off と on の両方を DeepSeek で）と、段上げの前の Claude の確かめ（pending／pass／fail）
ALTER TABLE shadow_brain_runs ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'claude';
ALTER TABLE shadow_targets ADD COLUMN IF NOT EXISTS claude_check TEXT;
ALTER TABLE shadow_targets ADD COLUMN IF NOT EXISTS claude_check_at TIMESTAMPTZ;
ALTER TABLE shadow_targets ADD COLUMN IF NOT EXISTS claude_check_note TEXT;
-- 2026-12-24 作業員W1（竹内さんの決め KB 20a19fea「第2の竹内」・台帳 #1613・統括役の確かめ）: 竹内さんの言葉と行動を1か所に持つ表3つ。
--   takeuchi_records … ①記録。言葉（決め・指示・訂正・問いの答え・打ち合わせ・スクショへの指摘・記憶の注）と行動（送った LINE・押した AIX・直した下書き・手本）。
--     文は伏せ字済み（お客様の名前・連絡先・住所・申込の書類の値）。元が退役しても消さない（retired_at）。origin_ref（kb:・op:・oq:・mem:・msg:・aix:・turn:・tx:・st2:）で二重を防ぐ
--   takeuchi_thoughts … ②考え（軸・原則・順番・重点・書き方）。id は ax:｜pr:｜or:｜em:｜st: ＋英小文字（試験の問題の thoughts 欄と同じ形）。根拠の記録が1つも無い行は入らない（CHECK）
--   takeuchi_predictions … ③予想と当たり。竹内さんが答える・送る前の材料だけで予想し、当たり／外れ／はみ出しと外れた層（軸・原則・順番・重点・書き方・材料）を残す
--   書くのはサーバーの鍵だけ（RLS 有効・ポリシーなし・anon と authenticated から REVOKE）。4つ目の takeuchi_thought_problems（考え⇔試験の問題）は下（竹内さん 12/24 15:45「4つにする」）
CREATE TABLE IF NOT EXISTS takeuchi_records (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  origin_ref TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('decision','instruction','correction','answer','meeting','pointer','memory_note','sent_line','pressed_aix','edited_draft','exemplar')),
  said_at TIMESTAMPTZ NOT NULL,
  scene TEXT,
  scene_raw TEXT,
  source_table TEXT NOT NULL,
  source_id TEXT NOT NULL,
  also_in TEXT[] NOT NULL DEFAULT '{}',
  quote TEXT NOT NULL,
  context TEXT,
  verbatim BOOLEAN NOT NULL DEFAULT false,
  axis_values JSONB NOT NULL DEFAULT '{}'::jsonb,
  axis_values_by TEXT,
  conversation_id TEXT,
  turn_id BIGINT,
  kb_ids UUID[] NOT NULL DEFAULT '{}',
  mask_version TEXT NOT NULL,
  retired_at TIMESTAMPTZ,
  retired_reason TEXT,
  ingested_by TEXT NOT NULL,
  ingested_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_takeuchi_records_kind ON takeuchi_records(kind, said_at DESC);
CREATE INDEX IF NOT EXISTS idx_takeuchi_records_scene ON takeuchi_records(scene, said_at DESC);
CREATE INDEX IF NOT EXISTS idx_takeuchi_records_kb ON takeuchi_records USING GIN (kb_ids);
ALTER TABLE takeuchi_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON takeuchi_records FROM anon, authenticated;
CREATE TABLE IF NOT EXISTS takeuchi_thoughts (
  id TEXT PRIMARY KEY CHECK (id ~ '^(ax|pr|or|em|st):[a-z][a-z0-9_]{1,39}$'),
  kind TEXT NOT NULL CHECK (kind IN ('axis','principle','order','emphasis','style')),
  name TEXT NOT NULL,
  statement TEXT NOT NULL,
  when_yes TEXT,
  when_no TEXT,
  axis_values JSONB,
  rank SMALLINT,
  scenes TEXT[] NOT NULL DEFAULT '{}',
  readers TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'hypothesis' CHECK (status IN ('hypothesis','confirmed','retired')),
  confirmed_by TEXT,
  confirmed_at TIMESTAMPTZ,
  evidence_record_ids BIGINT[] NOT NULL CHECK (cardinality(evidence_record_ids) >= 1),
  counter_record_ids BIGINT[] NOT NULL DEFAULT '{}',
  kb_ids UUID[] NOT NULL DEFAULT '{}',
  hit_n INTEGER NOT NULL DEFAULT 0,
  miss_n INTEGER NOT NULL DEFAULT 0,
  outside_n INTEGER NOT NULL DEFAULT 0,
  last_scored_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  supersedes TEXT,
  retired_by TEXT,
  retired_reason TEXT,
  embedding vector(1536),
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_takeuchi_thoughts_kind ON takeuchi_thoughts(kind, status);
ALTER TABLE takeuchi_thoughts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON takeuchi_thoughts FROM anon, authenticated;
CREATE TABLE IF NOT EXISTS takeuchi_predictions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  target_kind TEXT NOT NULL CHECK (target_kind IN ('owner_question','send','decision')),
  target_ref TEXT NOT NULL,
  basis_at TIMESTAMPTZ NOT NULL,
  predicted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  made_before BOOLEAN NOT NULL,
  predicted TEXT NOT NULL,
  predicted_option TEXT,
  confidence TEXT CHECK (confidence IN ('高','中','低')),
  elements JSONB,
  thought_ids TEXT[] NOT NULL DEFAULT '{}',
  thought_versions JSONB,
  predicted_by TEXT NOT NULL,
  model TEXT,
  cost_usd NUMERIC NOT NULL DEFAULT 0,
  actual TEXT,
  actual_record_id BIGINT REFERENCES takeuchi_records(id),
  resolved_at TIMESTAMPTZ,
  verdict TEXT CHECK (verdict IN ('当たり','外れ','はみ出し')),
  miss_layer TEXT CHECK (miss_layer IN ('axis','principle','order','emphasis','style','material')),
  miss_thought_id TEXT REFERENCES takeuchi_thoughts(id),
  new_axis TEXT,
  verdict_by TEXT,
  verdict_at TIMESTAMPTZ,
  note TEXT,
  UNIQUE (target_kind, target_ref, predicted_by)
);
CREATE INDEX IF NOT EXISTS idx_takeuchi_predictions_open ON takeuchi_predictions(predicted_at) WHERE resolved_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_takeuchi_predictions_verdict ON takeuchi_predictions(verdict, verdict_at DESC);
ALTER TABLE takeuchi_predictions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON takeuchi_predictions FROM anon, authenticated;
-- 2026-12-24 作業員W1（竹内さんの決め KB 4d192a1b・台帳 #1624 (a)・竹内さんの答え owner_questions 95dac0f2「4つにする」12/24 15:45）: takeuchi_thought_problems … ②考え⇔試験の問題（両方向に引く）。
--   problem_id は q### か作る前の種 'seed:<n>'。正解の出どころ（gold_source）は竹内さんの送った文・決めの文・竹内さんの答えだけ（スタッフの番は正解にしない・CHECK）。
--   決めが退役したら kb_id で引いた問題をまとめて正解の見直しに回す。problems.json の thoughts 欄はこの表の写し（W2 の夜の作り直しが書く）
CREATE TABLE IF NOT EXISTS takeuchi_thought_problems (
  thought_id TEXT NOT NULL REFERENCES takeuchi_thoughts(id),
  problem_id TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('yes','no','guard')),
  value TEXT,
  kb_id UUID,
  move TEXT,
  polarity TEXT CHECK (polarity IN ('must','must_not')),
  gold_source TEXT NOT NULL CHECK (gold_source IN ('owner_send','decision_text','owner_answer')),
  gold_record_id BIGINT REFERENCES takeuchi_records(id),
  origin TEXT NOT NULL CHECK (origin IN ('new_decision','miss_seed','backfill','manual')),
  prediction_id BIGINT REFERENCES takeuchi_predictions(id),
  status TEXT NOT NULL DEFAULT 'seed' CHECK (status IN ('seed','built','in_exam','retired')),
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  built_at TIMESTAMPTZ,
  retired_at TIMESTAMPTZ,
  PRIMARY KEY (thought_id, problem_id)
);
CREATE INDEX IF NOT EXISTS idx_takeuchi_thought_problems_problem ON takeuchi_thought_problems(problem_id);
CREATE INDEX IF NOT EXISTS idx_takeuchi_thought_problems_kb ON takeuchi_thought_problems(kb_id);
ALTER TABLE takeuchi_thought_problems ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON takeuchi_thought_problems FROM anon, authenticated;
-- 2026-12-27 作業員W1（台帳 #1771・柱6・竹内さん d9c1b1f7「つくってよい（基本竹内で）」・KB f79e159e）: AIX をデータベースで管理する表。
--   aix_registry＝画面のボタン×ピッカーに1行（名前・形・生まれた日／意味・使う時・境目・決めの id／竹内さんと全スタッフの押した数／ブレインの知り方・おすすめ・当たり／
--   送った後の記録・次・結末／赤の理由）。aix_press_whys＝竹内さんの押した番に1行（その時の地図の駅・分かれ道・下の段・ブレインの読み AIX-META・押した後）。
--   aix_press_whys は source_key で conductor_turn_vectors とつなぐ（状況の文は写さない）。書くのは scripts/aix-registry-build.ts だけ（毎回上書き・今回書かなかった古い行は is_current=false＝消さない）。
--   正本はコード（aix-catalog・aix-map・now-button）と元の表（aix_usage_logs・conductor_turn_vectors・brain_decision_logs）。サーバーの鍵だけ（RLS 有効・ポリシーなし・anon と authenticated から REVOKE）
CREATE TABLE IF NOT EXISTS aix_registry (
  key TEXT PRIMARY KEY,
  aix_type TEXT NOT NULL,
  button TEXT NOT NULL,
  picker_field TEXT,
  picker_value TEXT,
  picker_label TEXT,
  row_kind TEXT NOT NULL CHECK (row_kind IN ('catalog','button_only','extra')),
  born_on DATE,
  born_by TEXT,
  first_press_on DATE,
  meaning TEXT,
  when_use TEXT,
  boundary TEXT,
  brain_selectable BOOLEAN,
  scenes TEXT[] NOT NULL DEFAULT '{}',
  has_learned BOOLEAN NOT NULL DEFAULT FALSE,
  needs_owner_gold BOOLEAN,
  decision_ids TEXT[] NOT NULL DEFAULT '{}',
  owner_n INTEGER NOT NULL DEFAULT 0,
  owner_n30 INTEGER NOT NULL DEFAULT 0,
  staff_n INTEGER NOT NULL DEFAULT 0,
  staff_n30 INTEGER NOT NULL DEFAULT 0,
  brain_knows TEXT,
  brain_recommend TEXT,
  brain_n INTEGER NOT NULL DEFAULT 0,
  brain_type_hit INTEGER NOT NULL DEFAULT 0,
  brain_picker_n INTEGER NOT NULL DEFAULT 0,
  brain_picker_hit INTEGER NOT NULL DEFAULT 0,
  miss_brain_top JSONB NOT NULL DEFAULT '{}'::jsonb,
  miss_source_top JSONB NOT NULL DEFAULT '{}'::jsonb,
  result_ledger TEXT,
  result_records TEXT[] NOT NULL DEFAULT '{}',
  result_material TEXT,
  result_in_material BOOLEAN,
  sub_not_in_material TEXT[] NOT NULL DEFAULT '{}',
  next_top JSONB NOT NULL DEFAULT '{}'::jsonb,
  outcome_top JSONB NOT NULL DEFAULT '{}'::jsonb,
  red TEXT[] NOT NULL DEFAULT '{}',
  v TEXT NOT NULL,
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  built_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_aix_registry_type ON aix_registry(aix_type) WHERE is_current;
ALTER TABLE aix_registry ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON aix_registry FROM anon, authenticated;
CREATE TABLE IF NOT EXISTS aix_press_whys (
  source_key TEXT PRIMARY KEY,
  key TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  turn_at TIMESTAMPTZ NOT NULL,
  station TEXT,
  branch TEXT,
  substate TEXT,
  existed BOOLEAN,
  decision_id UUID,
  decided_at TIMESTAMPTZ,
  decision_source TEXT,
  aix_meta JSONB,
  brain_key TEXT,
  brain_type_hit BOOLEAN,
  brain_picker_hit BOOLEAN,
  next_kind TEXT,
  next_at TIMESTAMPTZ,
  outcome_stage TEXT,
  v TEXT NOT NULL,
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  built_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_aix_press_whys_key ON aix_press_whys(key, turn_at DESC);
CREATE INDEX IF NOT EXISTS idx_aix_press_whys_conv ON aix_press_whys(conversation_id, turn_at DESC);
ALTER TABLE aix_press_whys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON aix_press_whys FROM anon, authenticated;
-- 2026-12-28 作業員W1（台帳 #2004 ⑦・柱4・竹内さん 12/28 13時台「作ってよい（オススメ）」・当てるのは統括役 今夜22時以降）: 地図の木の1節1行。
--   竹内さん本人の全部の記録から毎晩作る 駅 > 場面 > お客様の通 > 一手 の木（scripts/lib/map-tree.ts・節の型は app/lib/map-tree-key.ts の MapTreeNode）。
--   数だけ（お客様の名前・本文・会話 id は入れない）。日ごとに1組（day＝作った晩の JST の日）＝節ごとの数と履歴が残る（AIX の表 #1771 とつなぐ）。
--   一番新しい組が is_current（前の組は false にするだけ＝消さない）。thick＝番も会話も足りる節（ブレインが読むのは quality_daily route:map_tree の厚い節・#2004 ④）。
--   枝 branch: reply＝お客様の通に答える番（本線）・followup＝お客様が黙った時の追客の枝（W2 #2002 (a)・2段目の場面が「（黙った時）」・W2 の晩の json を同じ書き手が入れる）。
--   書くのは scripts/map-tree-build.ts の writeMapTree だけ（JST 22〜8時・表が無い晩は晩の json と quality_daily の1行だけ）。
--   サーバーの鍵だけ（RLS 有効・ポリシーなし・anon と authenticated から REVOKE）。
CREATE TABLE IF NOT EXISTS map_tree_nodes (
  day DATE NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('takeuchi','polished_staff')),
  key TEXT NOT NULL,
  branch TEXT NOT NULL CHECK (branch IN ('reply','followup')),
  depth SMALLINT NOT NULL CHECK (depth BETWEEN 1 AND 4),
  station TEXT NOT NULL,
  scene TEXT,
  ck TEXT,
  act TEXT,
  parent TEXT,
  read_key TEXT NOT NULL,
  thick BOOLEAN NOT NULL,
  n INTEGER NOT NULL,
  convs INTEGER NOT NULL,
  advanced INTEGER NOT NULL,
  reached INTEGER NOT NULL,
  finished INTEGER NOT NULL,
  ap30 INTEGER NOT NULL,
  ap30_n INTEGER NOT NULL,
  next_stations JSONB NOT NULL DEFAULT '{}'::jsonb,
  next_reply JSONB NOT NULL DEFAULT '{}'::jsonb,
  goal_act TEXT,
  v TEXT NOT NULL,
  map_fp TEXT,
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  built_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (day, origin, key)
);
CREATE INDEX IF NOT EXISTS idx_map_tree_nodes_current ON map_tree_nodes(station, depth) WHERE is_current;
CREATE INDEX IF NOT EXISTS idx_map_tree_nodes_key_day ON map_tree_nodes(key, day DESC);
ALTER TABLE map_tree_nodes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON map_tree_nodes FROM anon, authenticated;
-- 2026-12-28 作業員W1（台帳 #2003・柱5・竹内さんの OK 問い 5a11a98c「足す（オススメ）」・KB 008d55cd・当てるのは統括役）: 会話で数えた申込（逆算の道の「申込まで N会話」）。
--   形は {"reached": 節の会話のうち申込まで行った会話, "next": {次の駅: その枝を通って申込まで行った会話}}（scripts/lib/map-tree.ts の MapTreeByConv・数だけ）。
--   NULL＝会話で数えていない節（追客の枝・列を足す前の晩）。書き手は writeMapTreeNodes の1か所（列が無い晩は外して書く）・読み手は app/lib/map-tree-server.ts。
ALTER TABLE map_tree_nodes ADD COLUMN IF NOT EXISTS by_conv JSONB;
-- スキーマキャッシュ再読込（新カラム追加後に必須・末尾で再実行）
SELECT pg_notify('pgrst', 'reload schema');

`.trim();

export const maxDuration = 300;

// 2026-10-18 弱い所A-1: 文をまとめて流す（app/lib/migrate-runner.ts）・結果を cron_run_logs（migrate-schema）に残す・
//   SQL の指紋が前回の最後まで流した夜と同じなら流さない（MIGRATE_FULL_EVERY_DAYS 日ごとには必ず流す）。
//   旧に戻す: MIGRATE_BATCH=off（1文ずつ）／MIGRATE_SKIP_UNCHANGED=off（毎晩流す）。?force=1 と POST はいつも流す。
const DEADLINE_MS = 270_000; // maxDuration 300秒の手前で新しい呼び出しをやめる（どこで止まったかを残す）

async function runMigration(req: Request, force: boolean) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const t0 = Date.now();
  const { supabase } = await import("@/app/lib/supabase-server");
  const { startCronLog, finishCronLog } = await import("@/app/lib/cron-logger");
  const fingerprint = sqlFingerprint(SQL);
  const batchOn = (process.env.MIGRATE_BATCH ?? "").toLowerCase() !== "off";
  const skipOn = (process.env.MIGRATE_SKIP_UNCHANGED ?? "").toLowerCase() !== "off";
  const fullEveryDays = Math.max(1, Number(process.env.MIGRATE_FULL_EVERY_DAYS) || 3);

  if (!force && skipOn) {
    try {
      const { data } = await supabase.from("cron_run_logs")
        .select("started_at, result_json")
        .eq("cron_name", "migrate-schema").eq("ok", true)
        .is("result_json->>skipped", null) // 2027-01-01 統括役（#2190 ③）: 飛ばした回の行は外す＝前の全部の回の指紋と時刻で決める（飛ばしの行で3日の窓を延ばさない）
        .order("started_at", { ascending: false }).limit(1).maybeSingle();
      const rj = (data?.result_json ?? null) as { fingerprint?: unknown; completed?: unknown } | null;
      // 毎朝の見張り（schema-objects-check・morning-report）が「要る関数・トリガーが無い」と言った後は、指紋が同じでも流す（直すのを3日待たない）
      const { data: chk } = await supabase.from("cron_run_logs")
        .select("ok").eq("cron_name", "schema-objects-check")
        .order("started_at", { ascending: false }).limit(1).maybeSingle();
      if (chk?.ok !== false && shouldSkipUnchanged(rj ? { ...rj, started_at: data?.started_at ?? null } : null, fingerprint, Date.now(), fullEveryDays)) {
        // 2027-01-01 統括役（#2190 ③・#2188 の偽の赤）: 飛ばした回も cron_run_logs に1行残す。前は記録を書かずに返したので、全部を流す回の間（3日）は
        //   流れの点検（cronCadence）に「回っていない」と見え、12/31・01/01 の 00:10 は回っていたのに 12/30 から止まったと赤になった
        const skipLog = await startCronLog("migrate-schema");
        await finishCronLog(skipLog, true, { skipped: "unchanged", fingerprint, lastFullAt: data?.started_at ?? null });
        return NextResponse.json({ ok: true, skipped: "unchanged", fingerprint, lastFullAt: data?.started_at ?? null });
      }
    } catch { /* 読めなければ流す（安全側） */ }
  }

  const runId = await startCronLog("migrate-schema");
  const statements = splitSql(SQL);
  const r = await runStatementsBatched(
    statements,
    async (sql) => {
      const { error } = await supabase.rpc("exec_sql", { sql });
      return { error: error ? error.message : null };
    },
    { batchSize: batchOn ? 50 : 1, deadlineAt: t0 + DEADLINE_MS },
  );
  // PostgREST スキーマキャッシュ再読込（新カラム追加後に必須・途中で止まった時の保険で必ず1回）
  try {
    await supabase.rpc("exec_sql", { sql: "SELECT pg_notify('pgrst', 'reload schema');" });
  } catch (e) {
    console.warn("[migrate-schema] pgrst reload notify failed:", e instanceof Error ? e.message : String(e));
  }
  const summary = {
    fingerprint, completed: r.completed, mode: batchOn ? "batch50" : "single", force,
    total: r.total, calls: r.calls, batches: r.batches, batchFailures: r.batchFailures,
    errorCount: r.errors.length, errors: r.errors.slice(0, 30), stoppedAt: r.stoppedAt, ms: r.ms,
  };
  // ok＝最後まで流した（毎晩決まって失敗する文があっても ok。中身は errors に残す）
  await finishCronLog(runId, r.completed, summary,
    r.completed ? (r.errors.length ? `errors ${r.errors.length}: ${r.errors.map((e) => `#${e.index} ${e.message}`).join(" / ").slice(0, 450)}` : undefined)
      : `stopped at #${r.stoppedAt} (deadline ${DEADLINE_MS}ms)`);
  return NextResponse.json({ ok: r.completed && r.errors.length === 0, ...summary, errors: r.errors.map((e) => `#${e.index} ${e.head}: ${e.message}`), appliedAt: new Date().toISOString() });
}

// GET: Vercel Cron は GET しか送れないため、GET でも POST と同じマイグレーションを実行する（CRON_SECRET 認証必須）
export async function GET(req: Request) {
  const force = new URL(req.url).searchParams.get("force") === "1";
  return runMigration(req, force);
}

// SQL をステートメント単位に分割する（ドル引用符内のセミコロンでは分けない・@atomic-begin〜end は1回の呼び出し）→ app/lib/sql-split.ts
// まとめて流す・失敗したまとまりだけ1文ずつ → app/lib/migrate-runner.ts

// POST: 手で叩く（デプロイ後に一度）。指紋が同じでもいつも流す
export async function POST(req: Request) {
  return runMigration(req, true);
}
