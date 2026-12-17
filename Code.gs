# Generate the revised Code.gs (v1.1.0) for A02_かんたん家計簿
code_gs_content = r'''/**
 * ============================================================================
 * LINEで送るだけ かんたん家計簿アプリ
 * ============================================================================
 * Version          : 1.1.0
 * Last Revised     : 2026-12-17
 * Revision History :
 *   - v1.1.0 (2026-12-17) : universal-code-architect v1.4.1準拠。基準モデルを gemini-3.5-flash-lite へ変更し、gemini-3.8-flash との二段構え定数化（コスト最適化）
 *   - v1.0.1 (2026-12-08) : GitHub Public公開向けにクレジット表記を屋号（NEW STEP SWITCH）へ統一・MIT License（セルフホスト型）整合
 *   - v1.0.0 (2026-12-08) : 初版リリース（3シート自動生成、10/11項目自動分類・複数カテゴリ分解＆税/割引按分整合、外食費ON/OFF切替、支払い方法6区分、親レシート単位の2段階重複防止、gemini-3.8-flash標準搭載、LINE完了通知3モード）
 * ----------------------------------------------------------------------------
 * 開発元・ブランド : NEW STEP SWITCH（愛知県愛知郡東郷町）
 * 配布形態         : セルフホスト型（利用者自身のGoogle/LINE環境で稼働 / MIT License）
 * 外部ライブラリ   : なし（Google Apps Script 標準サービスのみ）
 *
 * 【セキュリティ方針】
 * 本コード内にはAPIキー・アクセストークン等の秘密情報を一切記述しません。
 * 認証情報は「スクリプトプロパティ（推奨）」または「設定」シートから動的に読み込みます。
 * ============================================================================
 */

// ============================================================================
// 1. 定数定義
// ============================================================================

const APP_CONFIG = Object.freeze({
  BRAND_NAME: 'NEW STEP SWITCH',
  APP_NAME: 'LINEで送るだけ かんたん家計簿アプリ',
  VERSION: '1.1.0',
  TIMEZONE: 'Asia/Tokyo',

  SHEETS: {
    SETTINGS: '設定',
    LEDGER: '家計簿',
    SUMMARY: '月次サマリー'
  },

  DEFAULTS: {
    AI_MODEL: 'gemini-3.5-flash-lite',           // 基準モデル（定常・レシートOCR・抽出・分類用）
    AI_MODEL_REASONING: 'gemini-3.8-flash',      // 上位モデル（推論・仮説検証・高度分析が必要な処理用）
    ROOT_FOLDER_NAME: 'かんたん家計簿_レシート保管',
    SEPARATE_DINING_OUT: 'OFF',
    LINE_NOTIFY_MODE: '毎回通知する',
    DUPLICATE_CHECK_MODE: '重複時はブロック（記帳せず警告通知・推奨）'
  },

  // 設定シートのラベル定義（ラベル名で検索するため行ズレに強い構造）
  SETTING_LABELS: {
    GEMINI_API_KEY: 'Gemini APIキー',
    LINE_ACCESS_TOKEN: 'LINE チャネルアクセストークン',
    AI_MODEL: '使用AIモデル',
    ROOT_FOLDER_NAME: '証憑保存先親フォルダ名',
    SEPARATE_DINING_OUT: '外食費を分離する',
    LINE_NOTIFY_MODE: 'LINE完了通知モード',
    DUPLICATE_CHECK_MODE: '重複レシート検知モード'
  },

  // スクリプトプロパティキー（設定シートより優先して読み込み）
  PROP_KEYS: {
    GEMINI_API_KEY: 'GEMINI_API_KEY',
    LINE_ACCESS_TOKEN: 'LINE_CHANNEL_ACCESS_TOKEN',
    AI_MODEL: 'GEMINI_MODEL',
    ROOT_FOLDER_NAME: 'RECEIPT_ROOT_FOLDER_NAME',
    SEPARATE_DINING_OUT: 'SEPARATE_DINING_OUT',
    LINE_NOTIFY_MODE: 'LINE_NOTIFY_MODE',
    DUPLICATE_CHECK_MODE: 'DUPLICATE_CHECK_MODE'
  },

  SECRET_MASK_TEXT: '***（スクリプトプロパティに安全移行済）***',

  ON_OFF_LIST: ['OFF', 'ON'],

  // LINE完了通知モード（LINE無料枠200通/月対策・サイレント運用対応）
  LINE_NOTIFY_MODES: {
    ALWAYS: '毎回通知する',
    ERROR_ONLY: 'エラー時のみ通知',
    SILENT: '通知しない（完全サイレント）'
  },

  LINE_NOTIFY_MODE_LIST: [
    '毎回通知する',
    'エラー時のみ通知',
    '通知しない（完全サイレント）'
  ],

  // 重複レシート検知モード（3パターン）
  DUPLICATE_CHECK_MODES: {
    BLOCK: '重複時はブロック（記帳せず警告通知・推奨）',
    WARN_RECORD: '警告付きで記帳する（ステータス要確認）',
    OFF: 'チェックしない'
  },

  DUPLICATE_CHECK_MODE_LIST: [
    '重複時はブロック（記帳せず警告通知・推奨）',
    '警告付きで記帳する（ステータス要確認）',
    'チェックしない'
  ],

  // 支出区分（2区分）
  EXPENSE_TYPES: {
    FIXED: '固定費',
    VARIABLE: '変動費'
  },

  EXPENSE_TYPE_LIST: ['固定費', '変動費'],

  // 固定費カテゴリ（5項目）
  FIXED_CATEGORIES: [
    '住居費',
    '水道光熱費',
    '通信費',
    '保険料・税金',
    '教育費・車両費'
  ],

  // 変動費カテゴリ（標準5項目＋オプション「外食費」）
  VARIABLE_CATEGORIES_WITHOUT_DINING: [
    '食費',
    '日用品費',
    '交通費・交際費',
    '娯楽費・美容費・医療費',
    '特別費'
  ],

  DINING_OUT_CATEGORY: '外食費',

  // 全11カテゴリ定義（月次サマリー・プルダウン・区分判定の単一正本）
  CATEGORY_DEFINITIONS: [
    { type: '固定費', name: '住居費', desc: '家賃、住宅ローン、管理費など' },
    { type: '固定費', name: '水道光熱費', desc: '電気、ガス、水道' },
    { type: '固定費', name: '通信費', desc: 'スマホ、ネット回線、サブスク' },
    { type: '固定費', name: '保険料・税金', desc: '生命保険、医療保険、住民税など' },
    { type: '固定費', name: '教育費・車両費', desc: '学費・習い事、駐車場・車関連など' },
    { type: '変動費', name: '食費', desc: '食材、スーパー・コンビニ等の日頃の買い物' },
    { type: '変動費', name: '外食費', desc: '外食・カフェ等（※「外食費を分離する」ON時に独立集計）' },
    { type: '変動費', name: '日用品費', desc: '洗剤、ティッシュ、消耗品など' },
    { type: '変動費', name: '交通費・交際費', desc: '電車・バス、プレゼント、ご祝儀など' },
    { type: '変動費', name: '娯楽費・美容費・医療費', desc: 'レジャー・趣味、美容院・コスメ、病院・薬代など' },
    { type: '変動費', name: '特別費', desc: '旅行、家電購入、帰省など年数回の大きな出費' }
  ],

  // 支払い方法区分（6区分）
  PAYMENT_METHODS: {
    CASH: '現金',
    CARD: 'クレジットカード',
    EMONEY: '電子マネー',
    QR: 'QR決済',
    BANK: '銀行振込',
    UNKNOWN: '不明'
  },

  PAYMENT_METHOD_LIST: [
    '現金',
    'クレジットカード',
    '電子マネー',
    'QR決済',
    '銀行振込',
    '不明'
  ],

  LINE: {
    CONTENT_API_BASE: 'https://api-data.line.me/v2/bot/message/',
    REPLY_API_URL: 'https://api.line.me/v2/bot/message/reply',
    LOADING_API_URL: 'https://api.line.me/v2/bot/chat/loading/start',
    NON_IMAGE_GUIDE_MESSAGE:
      '📸 レシートの写真を送信してください。自動で品目を読み取り、カテゴリごとに仕分けて「家計簿」への記帳とGoogleドライブ保存を行います。\n（※写真の直前に「現金」「カード」「電子マネー」「PayPay」「振込」「重複許可」等のメモを送ると優先反映できます）',
    NON_RECEIPT_RETRY_MESSAGE:
      '📸 レシートとして認識できませんでした。\n文字や金額がはっきり写るように撮り直して、もう一度お送りください。\n（※家計簿への記帳およびGoogleドライブへの保存は行っていません）',
    WELCOME_MESSAGE:
      '友だち追加ありがとうございます！\n' +
      '📸 レシートの写真をそのまま送信するだけで、AIが自動で品目を読み取り、固定費・変動費のカテゴリごとに仕分けてスプレッドシート「家計簿」へ記帳＆Googleドライブへ保存します。'
  },

  GEMINI: {
    API_BASE_URL: 'https://generativelanguage.googleapis.com/v1beta/models/',
    MAX_OUTPUT_TOKENS: 3072, // 思考トークン＋複数カテゴリ分解JSONに十分な余裕を確保
    MAX_RETRIES: 2, // 初回 + 最大2回リトライ = 計3回試行
    RETRY_DELAY_MS: 2000
  },

  CACHE_TTL_SECONDS: 600,        // 重複イベント防止キャッシュ保持期間（10分）
  PAYMENT_MEMO_TTL_SECONDS: 180, // 直前の「一言メモ」保持期間（3分）
  LOCK_TIMEOUT_MS: 15000
});
'''

with open("Code.gs", "w", encoding="utf-8") as f:
    f.write(code_gs_content)

print("Saved Code.gs")
