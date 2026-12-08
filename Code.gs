/**
 * ============================================================================
 * LINEで送るだけ かんたん家計簿アプリ
 * ============================================================================
 * Version          : 1.0.1
 * Last Revised     : 2026-12-08
 * Revision History :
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
  VERSION: '1.0.1',
  TIMEZONE: 'Asia/Tokyo',

  SHEETS: {
    SETTINGS: '設定',
    LEDGER: '家計簿',
    SUMMARY: '月次サマリー'
  },

  DEFAULTS: {
    AI_MODEL: 'gemini-3.8-flash',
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
    MAX_OUTPUT_TOKENS: 3072, // gemini-3.8-flashの思考トークン＋複数カテゴリ分解JSONに十分な余裕を確保
    MAX_RETRIES: 2, // 初回 + 最大2回リトライ = 計3回試行
    RETRY_DELAY_MS: 2000
  },

  CACHE_TTL_SECONDS: 600,        // 重複イベント防止キャッシュ保持期間（10分）
  PAYMENT_MEMO_TTL_SECONDS: 180, // 直前の「一言メモ」保持期間（3分）
  LOCK_TIMEOUT_MS: 15000
});

// カテゴリ名 → 区分（固定費 / 変動費）の高速参照マップ
const CATEGORY_TO_TYPE_MAP = (function () {
  const map = {};
  for (let i = 0; i < APP_CONFIG.CATEGORY_DEFINITIONS.length; i++) {
    const def = APP_CONFIG.CATEGORY_DEFINITIONS[i];
    map[def.name] = def.type;
  }
  return Object.freeze(map);
})();

const ALL_CATEGORY_NAMES = Object.freeze(
  APP_CONFIG.CATEGORY_DEFINITIONS.map(function (d) {
    return d.name;
  })
);

// ============================================================================
// 2. スプレッドシート カスタムメニュー & 初回セットアップ（3シート自動生成）
// ============================================================================

/**
 * スプレッドシートを開いた際にカスタムメニューを追加します。
 */
function onOpen() {
  const ui = SpreadsheetApp.getUi();
  ui.createMenu('📒 かんたん家計簿')
    .addItem('① 初回セットアップ（3シート作成・初期化）', 'setupSpreadsheet')
    .addItem('② 接続・設定チェック', 'checkConfiguration')
    .addSeparator()
    .addItem('🔒 APIキー等をスクリプトプロパティへ安全移行', 'migrateSecretsToScriptProperties')
    .addToUi();
}

/**
 * 「設定」「家計簿」「月次サマリー」の3シートを自動生成・初期化します。
 * 既に設定値や記帳データが存在する場合は既存データを保持します。
 */
function setupSpreadsheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  setupSettingsSheet_(ss);
  setupLedgerSheet_(ss);
  setupSummarySheet_(ss);

  // デフォルトの空シート（「シート1」や「Sheet1」）があれば整理
  cleanupEmptyDefaultSheet_(ss);

  // 「設定」シートをアクティブにして入力を促す
  const settingsSheet = ss.getSheetByName(APP_CONFIG.SHEETS.SETTINGS);
  if (settingsSheet) {
    ss.setActiveSheet(settingsSheet);
  }

  showAlertIfUiAvailable_(
    '初回セットアップ完了',
    '「設定」「家計簿」「月次サマリー」の3シートの準備が完了しました！\n\n' +
      '【次のステップ】\n' +
      '1. 「設定」シートの黄色セルに Gemini APIキー と LINE チャネルアクセストークン を入力してください。\n' +
      '   （※セキュリティ重視の場合は、入力後にメニューから「スクリプトプロパティへ安全移行」を実行できます）\n' +
      '2. 外食・カフェを「食費」と分けたい場合は、「外食費を分離する」を ON に変更してください。\n' +
      '3. 「拡張機能 ＞ Apps Script」からウェブアプリとしてデプロイし、発行されたURLをLINE DevelopersのWebhook URLに登録してください。'
  );
}

/**
 * 「設定」シートを作成・整形します（既存入力値は可能な限り保持）。
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 */
function setupSettingsSheet_(ss) {
  const sheetName = APP_CONFIG.SHEETS.SETTINGS;
  let sheet = ss.getSheetByName(sheetName);
  const existingValues = {};

  if (sheet) {
    const lastRow = sheet.getLastRow();
    if (lastRow >= 1) {
      const data = sheet.getRange(1, 1, lastRow, 2).getValues();
      for (let i = 0; i < data.length; i++) {
        const key = String(data[i][0] || '').trim();
        if (key) {
          existingValues[key] = data[i][1];
        }
      }
    }
    sheet.clear();
  } else {
    sheet = ss.insertSheet(sheetName, 0);
  }

  const L = APP_CONFIG.SETTING_LABELS;
  const D = APP_CONFIG.DEFAULTS;

  const getValueOrDefault = function (label, defaultValue) {
    if (
      Object.prototype.hasOwnProperty.call(existingValues, label) &&
      existingValues[label] !== '' &&
      existingValues[label] !== null &&
      existingValues[label] !== undefined
    ) {
      return existingValues[label];
    }
    return defaultValue;
  };

  // タイトルバナー
  sheet.getRange('A1:C1').merge();
  sheet
    .getRange('A1')
    .setValue('📒 ' + APP_CONFIG.APP_NAME + ' — 設定シート（' + APP_CONFIG.BRAND_NAME + '）')
    .setBackground('#1F4E5F')
    .setFontColor('#FFFFFF')
    .setFontWeight('bold')
    .setFontSize(13)
    .setVerticalAlignment('middle');
  sheet.setRowHeight(1, 36);

  // 注意書き
  sheet.getRange('A2:C2').merge();
  sheet
    .getRange('A2')
    .setValue(
      '※ 黄色セルに必要事項を入力してください。APIキーやトークンはスクリプトプロパティ（GEMINI_API_KEY / LINE_CHANNEL_ACCESS_TOKEN）が設定されている場合、そちらが優先されます。'
    )
    .setBackground('#EDF6F9')
    .setFontColor('#1F4E5F')
    .setFontSize(9.5)
    .setWrap(true);
  sheet.setRowHeight(2, 34);

  // テーブルヘッダー
  const headerRow = 4;
  sheet
    .getRange(headerRow, 1, 1, 3)
    .setValues([['設定項目', '設定値（黄色セルに入力）', '説明・入力ガイド']])
    .setBackground('#2D6A7B')
    .setFontColor('#FFFFFF')
    .setFontWeight('bold')
    .setHorizontalAlignment('center');
  sheet.setRowHeight(headerRow, 28);

  const rows = [
    {
      type: 'section',
      title: '【必須】基本連携設定（AI・LINE・レシート画像保管）'
    },
    {
      type: 'input',
      label: L.GEMINI_API_KEY,
      value: getValueOrDefault(L.GEMINI_API_KEY, ''),
      guide: 'Google AI Studioで取得したGemini APIキー（スクリプトプロパティ GEMINI_API_KEY が優先）'
    },
    {
      type: 'input',
      label: L.LINE_ACCESS_TOKEN,
      value: getValueOrDefault(L.LINE_ACCESS_TOKEN, ''),
      guide: 'LINE DevelopersのMessaging APIチャネルアクセストークン（スクリプトプロパティ LINE_CHANNEL_ACCESS_TOKEN が優先）'
    },
    {
      type: 'input',
      label: L.AI_MODEL,
      value: getValueOrDefault(L.AI_MODEL, D.AI_MODEL),
      guide: '使用するGeminiモデル名（推奨・デフォルト：gemini-3.8-flash）'
    },
    {
      type: 'input',
      label: L.ROOT_FOLDER_NAME,
      value: getValueOrDefault(L.ROOT_FOLDER_NAME, D.ROOT_FOLDER_NAME),
      guide: 'Googleドライブのマイドライブ直下に自動作成される親フォルダ名（配下に YYYY-MM フォルダを作成）'
    },
    {
      type: 'section',
      title: '【カスタマイズ】家計簿の仕分け・LINE通知・重複防止ルール'
    },
    {
      type: 'input',
      label: L.SEPARATE_DINING_OUT,
      value: getValueOrDefault(L.SEPARATE_DINING_OUT, D.SEPARATE_DINING_OUT),
      guide: 'プルダウンから選択：OFF＝外食・カフェも「食費」にまとめる ／ ON＝外食・カフェを「外食費」として独立分類する（途中切替しても過去行は書き換わりません）',
      validationList: APP_CONFIG.ON_OFF_LIST,
      allowInvalid: false,
      asText: true
    },
    {
      type: 'input',
      label: L.LINE_NOTIFY_MODE,
      value: getValueOrDefault(L.LINE_NOTIFY_MODE, D.LINE_NOTIFY_MODE),
      guide: 'プルダウンから選択：「毎回通知する」（標準）／「エラー時のみ通知」（無料枠節約）／「通知しない（完全サイレント）」',
      validationList: APP_CONFIG.LINE_NOTIFY_MODE_LIST,
      allowInvalid: false
    },
    {
      type: 'input',
      label: L.DUPLICATE_CHECK_MODE,
      value: getValueOrDefault(L.DUPLICATE_CHECK_MODE, D.DUPLICATE_CHECK_MODE),
      guide: 'プルダウンから選択：日付・店名・合計額＋時刻/受付Noで2段階照合します（複数行に分解されたレシートも親レシート合計で正確に判定）',
      validationList: APP_CONFIG.DUPLICATE_CHECK_MODE_LIST,
      allowInvalid: false
    }
  ];

  let currentRow = headerRow + 1;
  for (let i = 0; i < rows.length; i++) {
    const item = rows[i];
    if (item.type === 'section') {
      sheet.getRange(currentRow, 1, 1, 3).merge();
      sheet
        .getRange(currentRow, 1)
        .setValue(item.title)
        .setBackground('#DCEEF2')
        .setFontColor('#1F4E5F')
        .setFontWeight('bold');
      sheet.setRowHeight(currentRow, 26);
    } else {
      sheet.getRange(currentRow, 1).setValue(item.label).setFontWeight('bold').setBackground('#F8FAFC');
      const valueCell = sheet.getRange(currentRow, 2);
      if (item.asText) {
        valueCell.setNumberFormat('@');
      }
      valueCell.setValue(item.value).setWrap(true);
      valueCell.setBackground('#FFF9C4'); // 入力用黄色セル
      if (Array.isArray(item.validationList) && item.validationList.length > 0) {
        const listRule = SpreadsheetApp.newDataValidation()
          .requireValueInList(item.validationList, true)
          .setAllowInvalid(item.allowInvalid === true)
          .build();
        valueCell.setDataValidation(listRule);
      }
      sheet
        .getRange(currentRow, 3)
        .setValue(item.guide)
        .setBackground('#FFFFFF')
        .setFontColor('#475569')
        .setWrap(true);
      sheet.setRowHeight(
        currentRow,
        item.label === L.SEPARATE_DINING_OUT ||
          item.label === L.LINE_NOTIFY_MODE ||
          item.label === L.DUPLICATE_CHECK_MODE
          ? 44
          : 32
      );
    }
    currentRow++;
  }

  const tableRange = sheet.getRange(headerRow, 1, currentRow - headerRow, 3);
  tableRange.setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);
  tableRange.setVerticalAlignment('middle');

  sheet.setColumnWidth(1, 250);
  sheet.setColumnWidth(2, 380);
  sheet.setColumnWidth(3, 500);
  sheet.setFrozenRows(headerRow);
}

/**
 * 「家計簿」シートを作成・整形します（シンプル10列構成・既存レコードは保持）。
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 */
function setupLedgerSheet_(ss) {
  const sheetName = APP_CONFIG.SHEETS.LEDGER;
  let sheet = ss.getSheetByName(sheetName);
  const isNew = !sheet;

  if (isNew) {
    sheet = ss.insertSheet(sheetName);
  }

  const headers = [
    '記帳日時',
    '利用日',
    '区分',
    '項目',
    '支払先（店名）',
    '金額（税込）',
    '支払い方法',
    '品目メモ（内訳）',
    'レシート画像リンク',
    'ステータス'
  ];

  // ヘッダー行の設定
  const headerRange = sheet.getRange(1, 1, 1, headers.length);
  headerRange
    .setValues([headers])
    .setBackground('#1F4E5F')
    .setFontColor('#FFFFFF')
    .setFontWeight('bold')
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle');
  sheet.setRowHeight(1, 32);
  sheet.setFrozenRows(1);

  // 列幅の最適化（10列）
  const columnWidths = [
    155, // A: 記帳日時
    110, // B: 利用日
    95,  // C: 区分
    180, // D: 項目
    200, // E: 支払先（店名）
    125, // F: 金額（税込）
    140, // G: 支払い方法
    280, // H: 品目メモ（内訳）
    260, // I: レシート画像リンク
    160  // J: ステータス
  ];
  for (let i = 0; i < columnWidths.length; i++) {
    sheet.setColumnWidth(i + 1, columnWidths[i]);
  }

  // 書式・データ入力規則（2行目〜1000行目）
  const maxRows = Math.max(sheet.getMaxRows(), 1000);
  const dataRowCount = maxRows - 1;

  sheet.getRange(2, 1, dataRowCount, 1).setNumberFormat('yyyy/mm/dd hh:mm:ss');
  sheet.getRange(2, 2, dataRowCount, 1).setNumberFormat('yyyy/mm/dd');
  sheet.getRange(2, 6, dataRowCount, 1).setNumberFormat('#,##0').setHorizontalAlignment('right');

  // C列：区分ドロップダウン（固定費 / 変動費）
  const typeRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(APP_CONFIG.EXPENSE_TYPE_LIST, true)
    .setAllowInvalid(false)
    .build();
  sheet.getRange(2, 3, dataRowCount, 1).setDataValidation(typeRule);

  // D列：項目ドロップダウン（全11項目、独自項目の自由入力も許可）
  const categoryRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(ALL_CATEGORY_NAMES.slice(), true)
    .setAllowInvalid(true)
    .build();
  sheet.getRange(2, 4, dataRowCount, 1).setDataValidation(categoryRule);

  // G列：支払い方法ドロップダウン（6区分厳密選択）
  const paymentMethodRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(APP_CONFIG.PAYMENT_METHOD_LIST, true)
    .setAllowInvalid(false)
    .build();
  sheet.getRange(2, 7, dataRowCount, 1).setDataValidation(paymentMethodRule);

  // オートフィルタ設定（10列）
  const existingFilter = sheet.getFilter();
  if (existingFilter && typeof existingFilter.remove === 'function') {
    existingFilter.remove();
  }
  if (!sheet.getFilter()) {
    sheet.getRange(1, 1, Math.max(sheet.getLastRow(), 1), headers.length).createFilter();
  }
}

/**
 * 「月次サマリー」シートを自動生成します。
 * 対象年月（B4セル：YYYY/MM）を変更するだけで、固定費・変動費合計・項目別・支払方法別の月間集計がSUMIFS等で自動計算されます。
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 */
function setupSummarySheet_(ss) {
  const sheetName = APP_CONFIG.SHEETS.SUMMARY;
  let sheet = ss.getSheetByName(sheetName);
  let preservedMonth = '';

  if (sheet) {
    try {
      const existingVal = sheet.getRange('B4').getValues()[0][0];
      if (existingVal instanceof Date) {
        preservedMonth = Utilities.formatDate(existingVal, APP_CONFIG.TIMEZONE, 'yyyy/MM');
      } else if (String(existingVal || '').trim()) {
        preservedMonth = String(existingVal).trim();
      }
    } catch (err) {
      preservedMonth = '';
    }
    sheet.clear();
  } else {
    sheet = ss.insertSheet(sheetName);
  }

  const defaultMonth =
    preservedMonth || Utilities.formatDate(new Date(), APP_CONFIG.TIMEZONE, 'yyyy/MM');
  const ledgerRef = "'" + APP_CONFIG.SHEETS.LEDGER + "'";
  const monthStartExpr = 'DATEVALUE(SUBSTITUTE(TEXT($B$4,"yyyy/mm"),"-","/")&"/01")';
  const nextMonthStartExpr = 'EDATE(' + monthStartExpr + ',1)';
  const dateRangeFilter =
    ledgerRef + '!$B$2:$B,">="&' + monthStartExpr + ',' +
    ledgerRef + '!$B$2:$B,"<"&' + nextMonthStartExpr;

  // タイトルバナー
  sheet.getRange('A1:F1').merge();
  sheet
    .getRange('A1')
    .setValue('📊 かんたん家計簿 — 月次サマリー（自動集計）')
    .setBackground('#1F4E5F')
    .setFontColor('#FFFFFF')
    .setFontWeight('bold')
    .setFontSize(13)
    .setVerticalAlignment('middle');
  sheet.setRowHeight(1, 36);

  // 使い方ガイド
  sheet.getRange('A2:F2').merge();
  sheet
    .getRange('A2')
    .setValue('※ 下の黄色セル（B4）に集計したい年月を「2026/12」のように入力すると、固定費・変動費および項目別の月間合計が自動計算されます。')
    .setBackground('#EDF6F9')
    .setFontColor('#1F4E5F')
    .setFontSize(9.5)
    .setWrap(true);
  sheet.setRowHeight(2, 28);

  // 対象年月指定エリア（4行目）
  sheet.getRange('A4').setValue('集計対象年月').setFontWeight('bold').setBackground('#DCEEF2');
  sheet
    .getRange('B4')
    .setNumberFormat('@')
    .setValue(defaultMonth)
    .setBackground('#FFF9C4')
    .setFontWeight('bold')
    .setFontSize(12)
    .setHorizontalAlignment('center');
  sheet.getRange('C4:F4').merge();
  sheet
    .getRange('C4')
    .setValue('← 例：2026/12（半角 YYYY/MM 形式で入力）')
    .setFontColor('#475569')
    .setBackground('#F8FAFC');
  sheet.setRowHeight(4, 32);

  // 1. 区分別サマリー（固定費・変動費・総合計） 6〜9行目
  sheet.getRange('A6:F6').setValues([['支出区分サマリー', '月間合計（税込）', '記帳行数', '構成比', 'メモ', '']])
    .setBackground('#2D6A7B')
    .setFontColor('#FFFFFF')
    .setFontWeight('bold')
    .setHorizontalAlignment('center');
  sheet.getRange('E6:F6').merge();
  sheet.setRowHeight(6, 26);

  const summaryRows = [
    [
      '固定費 合計',
      '=IFERROR(SUMIFS(' + ledgerRef + '!$F$2:$F,' + ledgerRef + '!$C$2:$C,"固定費",' + dateRangeFilter + '),0)',
      '=IFERROR(COUNTIFS(' + ledgerRef + '!$C$2:$C,"固定費",' + dateRangeFilter + '),0)',
      '=IF($B$9>0,B7/$B$9,0)',
      '住居・水道光熱・通信・保険税金・教育車両'
    ],
    [
      '変動費 合計',
      '=IFERROR(SUMIFS(' + ledgerRef + '!$F$2:$F,' + ledgerRef + '!$C$2:$C,"変動費",' + dateRangeFilter + '),0)',
      '=IFERROR(COUNTIFS(' + ledgerRef + '!$C$2:$C,"変動費",' + dateRangeFilter + '),0)',
      '=IF($B$9>0,B8/$B$9,0)',
      '食費・外食費・日用品・交通交際・娯楽美容医療・特別費'
    ],
    [
      '当月 支出総合計',
      '=B7+B8',
      '=C7+C8',
      '=IF($B$9>0,1,0)',
      '固定費＋変動費の月間トータル'
    ]
  ];

  for (let i = 0; i < summaryRows.length; i++) {
    const r = 7 + i;
    sheet.getRange(r, 1, 1, 5).setValues([summaryRows[i]]);
    sheet.getRange(r, 5, 1, 2).merge();
    sheet.getRange(r, 2).setNumberFormat('¥#,##0').setHorizontalAlignment('right');
    sheet.getRange(r, 3).setNumberFormat('#,##0"件"').setHorizontalAlignment('right');
    sheet.getRange(r, 4).setNumberFormat('0.0%').setHorizontalAlignment('right');
    sheet.setRowHeight(r, 28);
    if (i === 2) {
      sheet.getRange(r, 1, 1, 6).setBackground('#DCFCE7').setFontWeight('bold');
    } else {
      sheet.getRange(r, 1).setFontWeight('bold').setBackground('#F8FAFC');
    }
  }
  sheet
    .getRange('A6:F9')
    .setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID)
    .setVerticalAlignment('middle');

  // 2. 項目別の月間集計テーブル（11行目〜23行目）
  const catHeaderRow = 11;
  sheet
    .getRange(catHeaderRow, 1, 1, 6)
    .setValues([['区分', '項目', '月間合計（税込）', '記帳行数', '構成比', '主な対象例']])
    .setBackground('#2D6A7B')
    .setFontColor('#FFFFFF')
    .setFontWeight('bold')
    .setHorizontalAlignment('center');
  sheet.setRowHeight(catHeaderRow, 26);

  const defs = APP_CONFIG.CATEGORY_DEFINITIONS;
  const catStartRow = catHeaderRow + 1; // 12
  for (let i = 0; i < defs.length; i++) {
    const r = catStartRow + i;
    const def = defs[i];
    sheet.getRange(r, 1, 1, 6).setValues([[
      def.type,
      def.name,
      '=IFERROR(SUMIFS(' + ledgerRef + '!$F$2:$F,' + ledgerRef + '!$D$2:$D,B' + r + ',' + dateRangeFilter + '),0)',
      '=IFERROR(COUNTIFS(' + ledgerRef + '!$D$2:$D,B' + r + ',' + dateRangeFilter + '),0)',
      '=IF($B$9>0,C' + r + '/$B$9,0)',
      def.desc
    ]]);
    sheet.getRange(r, 1).setHorizontalAlignment('center').setBackground(def.type === '固定費' ? '#E0F2FE' : '#FEF9C3');
    sheet.getRange(r, 2).setFontWeight('bold');
    sheet.getRange(r, 3).setNumberFormat('¥#,##0').setHorizontalAlignment('right');
    sheet.getRange(r, 4).setNumberFormat('#,##0"件"').setHorizontalAlignment('right');
    sheet.getRange(r, 5).setNumberFormat('0.0%').setHorizontalAlignment('right');
    sheet.getRange(r, 6).setFontColor('#475569');
    sheet.setRowHeight(r, 26);
  }

  const catEndRow = catStartRow + defs.length - 1; // 22
  const catTotalRow = catEndRow + 1; // 23
  sheet.getRange(catTotalRow, 1, 1, 6).setValues([[
    '合計',
    '全項目合計',
    '=SUM(C' + catStartRow + ':C' + catEndRow + ')',
    '=SUM(D' + catStartRow + ':D' + catEndRow + ')',
    '=IF($B$9>0,C' + catTotalRow + '/$B$9,0)',
    '※上段「当月 支出総合計」と一致します'
  ]]);
  sheet.getRange(catTotalRow, 1, 1, 6).setBackground('#DCFCE7').setFontWeight('bold');
  sheet.getRange(catTotalRow, 3).setNumberFormat('¥#,##0').setHorizontalAlignment('right');
  sheet.getRange(catTotalRow, 4).setNumberFormat('#,##0"件"').setHorizontalAlignment('right');
  sheet.getRange(catTotalRow, 5).setNumberFormat('0.0%').setHorizontalAlignment('right');
  sheet.setRowHeight(catTotalRow, 28);

  sheet
    .getRange(catHeaderRow, 1, catTotalRow - catHeaderRow + 1, 6)
    .setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID)
    .setVerticalAlignment('middle');

  // 3. 支払い方法別の月間集計テーブル（25行目〜32行目）
  const pmHeaderRow = catTotalRow + 2; // 25
  sheet
    .getRange(pmHeaderRow, 1, 1, 6)
    .setValues([['支払い方法別集計', '月間合計（税込）', '記帳行数', '構成比', '活用メモ', '']])
    .setBackground('#2D6A7B')
    .setFontColor('#FFFFFF')
    .setFontWeight('bold')
    .setHorizontalAlignment('center');
  sheet.getRange(pmHeaderRow, 5, 1, 2).merge();
  sheet.setRowHeight(pmHeaderRow, 26);

  const pmGuides = {
    '現金': '財布からの現金払い',
    'クレジットカード': '翌月以降の引き落とし予定把握に便利',
    '電子マネー': 'Suica・WAON・nanaco・iD・QUICPay 等',
    'QR決済': 'PayPay・楽天ペイ・d払い・au PAY 等',
    '銀行振込': '口座振替・銀行振込・デビット等',
    '不明': '必要に応じて「家計簿」シートで修正'
  };

  const pmStartRow = pmHeaderRow + 1;
  const pmList = APP_CONFIG.PAYMENT_METHOD_LIST;
  for (let i = 0; i < pmList.length; i++) {
    const r = pmStartRow + i;
    const pmName = pmList[i];
    sheet.getRange(r, 1, 1, 5).setValues([[
      pmName,
      '=IFERROR(SUMIFS(' + ledgerRef + '!$F$2:$F,' + ledgerRef + '!$G$2:$G,A' + r + ',' + dateRangeFilter + '),0)',
      '=IFERROR(COUNTIFS(' + ledgerRef + '!$G$2:$G,A' + r + ',' + dateRangeFilter + '),0)',
      '=IF($B$9>0,B' + r + '/$B$9,0)',
      pmGuides[pmName] || ''
    ]]);
    sheet.getRange(r, 5, 1, 2).merge();
    sheet.getRange(r, 1).setFontWeight('bold').setBackground('#F8FAFC');
    sheet.getRange(r, 2).setNumberFormat('¥#,##0').setHorizontalAlignment('right');
    sheet.getRange(r, 3).setNumberFormat('#,##0"件"').setHorizontalAlignment('right');
    sheet.getRange(r, 4).setNumberFormat('0.0%').setHorizontalAlignment('right');
    sheet.getRange(r, 5).setFontColor('#475569');
    sheet.setRowHeight(r, 26);
  }
  const pmEndRow = pmStartRow + pmList.length - 1;
  sheet
    .getRange(pmHeaderRow, 1, pmEndRow - pmHeaderRow + 1, 6)
    .setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID)
    .setVerticalAlignment('middle');

  // 列幅設定
  sheet.setColumnWidth(1, 150);
  sheet.setColumnWidth(2, 190);
  sheet.setColumnWidth(3, 145);
  sheet.setColumnWidth(4, 95);
  sheet.setColumnWidth(5, 95);
  sheet.setColumnWidth(6, 330);
  sheet.setFrozenRows(4);
}

/**
 * 初期作成された空の「シート1」/「Sheet1」を削除します（データがあれば削除しません）。
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 */
function cleanupEmptyDefaultSheet_(ss) {
  const defaultNames = ['シート1', 'Sheet1'];
  for (let i = 0; i < defaultNames.length; i++) {
    const candidate = ss.getSheetByName(defaultNames[i]);
    if (
      candidate &&
      ss.getSheets().length > 3 &&
      candidate.getLastRow() === 0 &&
      candidate.getLastColumn() === 0
    ) {
      ss.deleteSheet(candidate);
    }
  }
}

// ============================================================================
// 3. 設定読み込み・セキュリティ管理・接続テスト
// ============================================================================

/**
 * ON/OFF フラグ文字列や真偽値を boolean に正規化します。
 * @param {*} value
 * @return {boolean}
 */
function parseOnOffFlag_(value) {
  if (value === true) {
    return true;
  }
  const normalized = String(value || '').trim().toLowerCase();
  return (
    normalized === 'on' ||
    normalized === 'true' ||
    normalized === '1' ||
    normalized === 'はい' ||
    normalized === '分離する'
  );
}

/**
 * スクリプトプロパティを優先し、未設定の場合は「設定」シートから設定値を取得します。
 * @return {Object} 設定オブジェクト
 */
function getAppSettings_() {
  const props = PropertiesService.getScriptProperties();
  const sheetMap = readSettingsSheetMap_();
  const L = APP_CONFIG.SETTING_LABELS;
  const P = APP_CONFIG.PROP_KEYS;
  const D = APP_CONFIG.DEFAULTS;

  const resolveSecret = function (propKey, sheetLabel) {
    const propVal = String(props.getProperty(propKey) || '').trim();
    if (propVal) {
      return propVal;
    }
    const sheetVal = String(sheetMap[sheetLabel] || '').trim();
    if (!sheetVal || sheetVal === APP_CONFIG.SECRET_MASK_TEXT) {
      return '';
    }
    return sheetVal;
  };

  const resolveValue = function (propKey, sheetLabel, defaultValue) {
    const propVal = String(props.getProperty(propKey) || '').trim();
    if (propVal) {
      return propVal;
    }
    const sheetVal = String(sheetMap[sheetLabel] || '').trim();
    if (sheetVal) {
      return sheetVal;
    }
    return defaultValue;
  };

  const separateDiningOutRaw = resolveValue(
    P.SEPARATE_DINING_OUT,
    L.SEPARATE_DINING_OUT,
    D.SEPARATE_DINING_OUT
  );

  return {
    geminiApiKey: resolveSecret(P.GEMINI_API_KEY, L.GEMINI_API_KEY),
    lineAccessToken: resolveSecret(P.LINE_ACCESS_TOKEN, L.LINE_ACCESS_TOKEN),
    aiModel: resolveValue(P.AI_MODEL, L.AI_MODEL, D.AI_MODEL),
    rootFolderName: resolveValue(P.ROOT_FOLDER_NAME, L.ROOT_FOLDER_NAME, D.ROOT_FOLDER_NAME),
    separateDiningOut: parseOnOffFlag_(separateDiningOutRaw),
    separateDiningOutLabel: parseOnOffFlag_(separateDiningOutRaw) ? 'ON' : 'OFF',
    lineNotifyMode: resolveValue(P.LINE_NOTIFY_MODE, L.LINE_NOTIFY_MODE, D.LINE_NOTIFY_MODE),
    duplicateCheckMode: resolveValue(
      P.DUPLICATE_CHECK_MODE,
      L.DUPLICATE_CHECK_MODE,
      D.DUPLICATE_CHECK_MODE
    )
  };
}

/**
 * 「設定」シートのA列（項目名）とB列（設定値）をマップとして読み込みます。
 * @return {Object<string, *>}
 */
function readSettingsSheetMap_() {
  const map = {};
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(APP_CONFIG.SHEETS.SETTINGS);
  if (!sheet) {
    return map;
  }
  const lastRow = sheet.getLastRow();
  if (lastRow < 1) {
    return map;
  }
  const values = sheet.getRange(1, 1, lastRow, 2).getValues();
  for (let i = 0; i < values.length; i++) {
    const key = String(values[i][0] || '').trim();
    if (key) {
      map[key] = values[i][1];
    }
  }
  return map;
}

/**
 * 「設定」シート上の特定ラベルのB列を更新します。
 * @param {string} label
 * @param {string} value
 */
function updateSettingCellByLabel_(label, value) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(APP_CONFIG.SHEETS.SETTINGS);
  if (!sheet) {
    return;
  }
  const lastRow = sheet.getLastRow();
  if (lastRow < 1) {
    return;
  }
  const labels = sheet.getRange(1, 1, lastRow, 1).getValues();
  for (let i = 0; i < labels.length; i++) {
    if (String(labels[i][0] || '').trim() === label) {
      sheet.getRange(i + 1, 2).setValue(value);
      return;
    }
  }
}

/**
 * 「設定」シートに入力された秘密情報（APIキー・トークン）をスクリプトプロパティへ移行し、
 * シート上の平文をマスク表示に置き換えます（共有・画面録画時の漏洩防止）。
 */
function migrateSecretsToScriptProperties() {
  const sheetMap = readSettingsSheetMap_();
  const props = PropertiesService.getScriptProperties();
  const L = APP_CONFIG.SETTING_LABELS;
  const P = APP_CONFIG.PROP_KEYS;

  const targets = [
    { label: L.GEMINI_API_KEY, propKey: P.GEMINI_API_KEY },
    { label: L.LINE_ACCESS_TOKEN, propKey: P.LINE_ACCESS_TOKEN }
  ];

  const migrated = [];
  for (let i = 0; i < targets.length; i++) {
    const raw = String(sheetMap[targets[i].label] || '').trim();
    if (raw && raw !== APP_CONFIG.SECRET_MASK_TEXT) {
      props.setProperty(targets[i].propKey, raw);
      updateSettingCellByLabel_(targets[i].label, APP_CONFIG.SECRET_MASK_TEXT);
      migrated.push(targets[i].label);
    }
  }

  if (migrated.length === 0) {
    showAlertIfUiAvailable_(
      '移行対象なし',
      '「設定」シートに未移行のAPIキー／トークンは見つかりませんでした。\nすでにスクリプトプロパティに移行済みの可能性があります。'
    );
    return;
  }

  showAlertIfUiAvailable_(
    '安全移行完了',
    '以下の認証情報をスクリプトプロパティへ移行し、シート上の表示をマスクしました：\n\n・' +
      migrated.join('\n・')
  );
}

/**
 * 現在の設定内容・3シート構成・証憑保存先フォルダの作成可能性を診断します。
 */
function checkConfiguration() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const settings = getAppSettings_();
  const lines = [];

  lines.push('【シート構成（3シート）】');
  lines.push('・設定シート：' + (ss.getSheetByName(APP_CONFIG.SHEETS.SETTINGS) ? '✅ OK' : '❌ 未作成（初回セットアップを実行）'));
  lines.push('・家計簿シート：' + (ss.getSheetByName(APP_CONFIG.SHEETS.LEDGER) ? '✅ OK' : '❌ 未作成（初回セットアップを実行）'));
  lines.push('・月次サマリーシート：' + (ss.getSheetByName(APP_CONFIG.SHEETS.SUMMARY) ? '✅ OK' : '❌ 未作成（初回セットアップを実行）'));

  lines.push('\n【必須認証・設定】');
  lines.push('・Gemini APIキー：' + (settings.geminiApiKey ? '✅ 設定済' : '❌ 未設定'));
  lines.push('・LINE アクセストークン：' + (settings.lineAccessToken ? '✅ 設定済' : '❌ 未設定'));
  lines.push('・使用AIモデル：' + settings.aiModel);
  lines.push('・証憑保存先親フォルダ名：' + settings.rootFolderName);
  lines.push('・外食費を分離する：' + settings.separateDiningOutLabel);
  lines.push('・LINE完了通知モード：' + settings.lineNotifyMode);
  lines.push('・重複レシート検知モード：' + settings.duplicateCheckMode);

  try {
    const folder = getOrCreateFolder_(DriveApp.getRootFolder(), settings.rootFolderName);
    lines.push('・ドライブ保存先確認：✅ OK（' + folder.getName() + '）');
  } catch (err) {
    lines.push('・ドライブ保存先確認：❌ エラー（' + err.message + '）');
  }

  showAlertIfUiAvailable_('接続・設定チェック結果', lines.join('\n'));
}

// ============================================================================
// 4. LINE Messaging API Webhook 受信処理（doGet / doPost）
// ============================================================================

/**
 * デプロイURLへのGET疎通確認用エンドポイント。
 * 秘密情報は一切返しません。
 */
function doGet() {
  const payload = {
    status: 'ok',
    app: APP_CONFIG.APP_NAME,
    brand: APP_CONFIG.BRAND_NAME,
    version: APP_CONFIG.VERSION
  };
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON
  );
}

/**
 * LINE Messaging API からのWebhook POSTリクエストを受信・処理します。
 * @param {GoogleAppsScript.Events.DoPost} e
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return createJsonResponse_({ status: 'ok', message: 'empty payload' });
    }

    const body = JSON.parse(e.postData.contents);
    const events = Array.isArray(body.events) ? body.events : [];

    // LINE DevelopersのWebhook検証（eventsが空配列）の場合は即座に200応答
    if (events.length === 0) {
      return createJsonResponse_({ status: 'ok', processed: 0 });
    }

    const settings = getAppSettings_();
    const batchMemoCache = {}; // 同一doPost内の同時送信画像で一言メモを共有しつつキャッシュからは1回で消費
    let processedCount = 0;

    for (let i = 0; i < events.length; i++) {
      const event = events[i];
      if (handleLineEvent_(event, settings, batchMemoCache)) {
        processedCount++;
      }
    }

    return createJsonResponse_({ status: 'ok', processed: processedCount });
  } catch (err) {
    console.error('[doPost Error]', err && err.stack ? err.stack : err);
    // LINEサーバーからの無限リトライを避けるため200で応答し、詳細はログに記録
    return createJsonResponse_({ status: 'error', message: 'internal error' });
  }
}

/**
 * 単一のLINE Webhookイベントを処理します。
 * @param {Object} event LINE Webhookイベント
 * @param {Object} settings アプリ設定
 * @param {Object=} batchMemoCache 同一doPost内で消費した一言メモの共有マップ
 * @return {boolean} 処理を実行した場合 true
 */
function handleLineEvent_(event, settings, batchMemoCache) {
  if (!event) {
    return false;
  }

  // 1. 重複リトライ配信（isRedelivery === true）は無視して二重記帳を防止
  if (event.deliveryContext && event.deliveryContext.isRedelivery === true) {
    console.log('[Skip] Redelivered LINE event ignored.');
    return false;
  }

  // 2. キャッシュによる同一イベント／メッセージIDの重複処理防止
  const dedupId =
    (event.message && event.message.id) || event.webhookEventId || '';
  if (dedupId && isDuplicateEvent_(dedupId)) {
    console.log('[Skip] Duplicate event ignored: ' + dedupId);
    return false;
  }

  const replyToken = event.replyToken;

  // 3. 友だち追加イベント時は使い方を案内
  if (event.type === 'follow' && replyToken && settings.lineAccessToken) {
    sendLineReplyIfAllowed_(replyToken, APP_CONFIG.LINE.WELCOME_MESSAGE, settings, 'guide');
    return true;
  }

  // 4. メッセージイベント以外は無視
  if (event.type !== 'message' || !event.message) {
    return false;
  }

  // 必須設定チェック
  if (!settings.lineAccessToken) {
    console.error('[Config Error] LINE_CHANNEL_ACCESS_TOKEN is not configured.');
    return false;
  }

  const senderKey = getLineSenderKey_(event);

  // 5. 画像以外のメッセージ処理（支払い方法・重複許可「一言メモ」受付 or 案内文返信）
  if (event.message.type !== 'image') {
    if (event.message.type === 'text' && event.message.text) {
      const paymentMemo = parsePaymentMemoFromText_(event.message.text);
      if (paymentMemo) {
        const mergedMemo = savePaymentMemo_(senderKey, paymentMemo);
        if (replyToken) {
          const memoPrefix =
            mergedMemo.paymentMethod && mergedMemo.allowDuplicate
              ? '📝 支払い方法・重複許可メモ'
              : mergedMemo.allowDuplicate
                ? '📝 重複許可メモ'
                : '📝 支払い方法メモ';
          const memoAck =
            memoPrefix +
            '（' +
            mergedMemo.label +
            '）を受け付けました。続けてレシート写真を送信してください。（3分間有効）';
          sendLineReplyIfAllowed_(replyToken, memoAck, settings, 'guide');
        }
        return true;
      }
    }

    if (replyToken) {
      sendLineReplyIfAllowed_(
        replyToken,
        APP_CONFIG.LINE.NON_IMAGE_GUIDE_MESSAGE,
        settings,
        'guide'
      );
    }
    return true;
  }

  // 6. 画像メッセージの処理（取得 → Gemini解析＆項目分解 → メモ優先反映 → 親レシート2段階重複照合 → ドライブ保存 → 家計簿記帳 → LINE返信）
  if (!settings.geminiApiKey) {
    console.error('[Config Error] GEMINI_API_KEY is not configured.');
    if (replyToken) {
      sendLineReplyIfAllowed_(
        replyToken,
        '⚠️ Gemini APIキーが未設定です。スプレッドシートの「設定」シート（またはスクリプトプロパティ）を確認してください。',
        settings,
        'error'
      );
    }
    return false;
  }

  try {
    // 1対1チャット時はローディング表示を出してAI解析中であることをユーザーに伝える（完全サイレント時は省略）
    if (
      settings.lineNotifyMode !== APP_CONFIG.LINE_NOTIFY_MODES.SILENT &&
      event.source &&
      event.source.type === 'user' &&
      event.source.userId
    ) {
      showLineLoadingAnimation_(event.source.userId, settings.lineAccessToken);
    }

    // 直前（3分以内）の一言メモがあれば取得（同一doPost内の同時送信画像は共有し、次回送信時はリセット）
    const memoStore = batchMemoCache || {};
    if (!Object.prototype.hasOwnProperty.call(memoStore, senderKey)) {
      memoStore[senderKey] = consumePaymentMemo_(senderKey);
    }
    const paymentMemo = memoStore[senderKey];

    const result = processReceiptImageMessage_(event.message.id, settings, paymentMemo);

    if (replyToken) {
      if (result.isReceipt === false) {
        sendLineReplyIfAllowed_(
          replyToken,
          APP_CONFIG.LINE.NON_RECEIPT_RETRY_MESSAGE,
          settings,
          'non_receipt'
        );
      } else if (result.isDuplicateBlocked === true) {
        // 重複ブロック時は「毎回通知する」「エラー時のみ通知」どちらでも警告通知（完全サイレントのみスキップ）
        const dupReplyText = buildDuplicateBlockedReplyMessage_(result);
        sendLineReplyIfAllowed_(replyToken, dupReplyText, settings, 'error');
      } else {
        // 正常記帳完了時：「エラー時のみ通知」または「通知しない（完全サイレント）」ならReply APIをスキップ
        // ※ただし「警告付きで記帳」で重複疑いが出た場合は、エラー時のみ通知でも気づけるよう 'error' 扱い
        const replyCategory = result.duplicateWarning ? 'error' : 'success';
        const replyText = buildSuccessReplyMessage_(result);
        sendLineReplyIfAllowed_(replyToken, replyText, settings, replyCategory);
      }
    }
    return true;
  } catch (err) {
    console.error('[Receipt Processing Error]', err && err.stack ? err.stack : err);
    if (replyToken) {
      const errorMessage =
        '⚠️ レシートの読み取りまたは記帳中にエラーが発生しました。\n' +
        '写真が鮮明に写っているかご確認のうえ、少し時間をおいて再度送信してください。\n' +
        '（繰り返し発生する場合は、スプレッドシート「設定」のAPIキーやモデル名をご確認ください）';
      sendLineReplyIfAllowed_(replyToken, errorMessage, settings, 'error');
    }
    return false;
  }
}

/**
 * レシート画像1件のエンドツーエンド処理を実行します。
 * @param {string} messageId LINEメッセージID
 * @param {Object} settings アプリ設定
 * @param {Object|null=} paymentMemo 直前3分以内のユーザー一言メモ（支払い方法最優先・重複許可）
 * @return {Object} 記帳・保存結果
 */
function processReceiptImageMessage_(messageId, settings, paymentMemo) {
  // 1. LINE Content API から画像バイナリを取得
  const imageBlob = fetchLineImageBlob_(messageId, settings.lineAccessToken);

  // 2. Gemini API でマルチモーダル解析＆カテゴリ分解（503/429は自動リトライ）
  const rawParsed = analyzeReceiptWithGemini_(imageBlob, settings);

  // 非レシート画像（風景・人物等）の場合は記帳もドライブ保存も行わず終了
  if (rawParsed && rawParsed.isReceipt === false) {
    return {
      isReceipt: false
    };
  }

  const receipt = normalizeReceiptData_(
    rawParsed,
    new Date(),
    Boolean(settings.separateDiningOut),
    paymentMemo
  );

  // 3. 親レシート単位の「同じ / NOT同じ」2段階精密照合（ドライブ保存・家計簿記帳の前に実行）
  const dupMode = settings.duplicateCheckMode || APP_CONFIG.DEFAULTS.DUPLICATE_CHECK_MODE;
  const DM = APP_CONFIG.DUPLICATE_CHECK_MODES;
  const bypassDuplicate = !!(paymentMemo && paymentMemo.allowDuplicate === true);
  let duplicateMatch = null;

  if (dupMode !== DM.OFF && !bypassDuplicate) {
    duplicateMatch = findDuplicateLedgerEntry_(receipt);
    if (duplicateMatch && dupMode === DM.BLOCK) {
      console.log(
        '[Duplicate Blocked] rows=' +
          duplicateMatch.rowLabel +
          ' type=' +
          duplicateMatch.matchType +
          ' vendor=' +
          receipt.vendor
      );
      return {
        isReceipt: true,
        isDuplicateBlocked: true,
        duplicateInfo: duplicateMatch,
        receipt: receipt
      };
    }
  }

  // 4. Googleドライブの年月別フォルダへレシート画像を1ファイル保存
  const savedFile = saveReceiptImageToDrive_(imageBlob, receipt, settings.rootFolderName);

  // 5. スプレッドシート「家計簿」へカテゴリ数分を一括記帳（排他ロック付き）
  const recordedAt = new Date();
  let status = receipt.needsReview ? '要確認（AI自動記帳）' : 'AI自動記帳済';
  let duplicateWarning = null;

  if (duplicateMatch && dupMode === DM.WARN_RECORD) {
    status = '⚠️ 重複疑い（' + duplicateMatch.rowLabel + 'と一致）';
    duplicateWarning = duplicateMatch;
  }

  const writtenRowNumbers = appendReceiptToLedger_(recordedAt, receipt, savedFile.url, status);

  return {
    isReceipt: true,
    isDuplicateBlocked: false,
    duplicateBypassed: bypassDuplicate,
    duplicateWarning: duplicateWarning,
    recordedAt: recordedAt,
    receipt: receipt,
    writtenRowNumbers: writtenRowNumbers,
    fileName: savedFile.name,
    fileUrl: savedFile.url,
    folderPath: savedFile.folderPath,
    status: status
  };
}

/**
 * LINEイベントから送信者識別キー（ユーザー単位でメモを分離）を取得します。
 * @param {Object} event
 * @return {string}
 */
function getLineSenderKey_(event) {
  const src = event && event.source;
  if (!src) {
    return 'default';
  }
  if (src.userId) {
    return 'u_' + src.userId;
  }
  if (src.groupId) {
    return 'g_' + src.groupId;
  }
  if (src.roomId) {
    return 'r_' + src.roomId;
  }
  return 'default';
}

/**
 * テキストメッセージから支払い方法（6区分）および重複許可の「一言メモ」を解析します。
 * 単独指定（「重複許可」「現金」「PayPay」「Suica」）および併用指定（「カード 重複許可」等）に対応します。
 * 該当キーワードがない場合は null を返します。
 * @param {string} text
 * @return {{paymentMethod: string, allowDuplicate: boolean, label: string}|null}
 */
function parsePaymentMemoFromText_(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 60) {
    return null;
  }

  // 全角英数字を半角化・小文字化してキーワード判定
  const normalized = raw
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (s) {
      return String.fromCharCode(s.charCodeAt(0) - 0xfee0);
    })
    .toLowerCase();

  const PM = APP_CONFIG.PAYMENT_METHODS;
  const allowDuplicate = /(重複許可|強制登録|別レシート|重複ok|重複オッケー|別取引)/.test(normalized);

  const hasQr = /(paypay|ペイペイ|楽天ペイ|d払い|au\s*pay|aupay|メルペイ|qr|コード決済|バーコード決済|famipay|ファミペイ)/.test(
    normalized
  );
  const hasEmoney = /(電子マネー|suica|スイカ|pasmo|パスモ|icoca|イコカ|manaca|マナカ|toica|トイカ|交通系|quicpay|クイックペイ|waon|ワオン|nanaco|ナナコ|edy|エディ|\bid\b)/.test(
    normalized
  );
  const hasCard = /(カード|クレジット|クレカ|visa|master|jcb|amex|diners)/.test(normalized);
  const hasBank = /(振込|振り込み|口座|引落|引き落とし|銀行|デビット)/.test(normalized);
  const hasCash = /(現金|キャッシュ|cash)/.test(normalized);

  let paymentMethod = '';
  if (hasQr) {
    paymentMethod = PM.QR;
  } else if (hasEmoney) {
    paymentMethod = PM.EMONEY;
  } else if (hasCard) {
    paymentMethod = PM.CARD;
  } else if (hasBank) {
    paymentMethod = PM.BANK;
  } else if (hasCash) {
    paymentMethod = PM.CASH;
  }

  if (!paymentMethod && !allowDuplicate) {
    return null;
  }

  let label = paymentMethod;
  if (allowDuplicate) {
    label = paymentMethod ? paymentMethod + ' ＋ 重複許可' : '重複許可（強制登録）';
  }

  return {
    paymentMethod: paymentMethod,
    allowDuplicate: allowDuplicate,
    label: label
  };
}

/**
 * ユーザーの一言メモを CacheService へ一時保存します（3分間有効）。
 * 3分以内に「カード」→「重複許可」と2通連続送信された場合は設定をマージ保持します。
 * @param {string} senderKey
 * @param {Object} memo
 * @return {Object} 保存された最終メモ
 */
function savePaymentMemo_(senderKey, memo) {
  let merged = {
    paymentMethod: memo.paymentMethod || '',
    allowDuplicate: !!memo.allowDuplicate,
    label: memo.label || ''
  };

  try {
    const cache = CacheService.getScriptCache();
    const key = 'pay_memo_' + senderKey;
    const prevRaw = cache.get(key);
    if (prevRaw) {
      const prev = JSON.parse(prevRaw);
      if (!merged.paymentMethod && prev.paymentMethod) {
        merged.paymentMethod = prev.paymentMethod;
      }
      if (!merged.allowDuplicate && prev.allowDuplicate) {
        merged.allowDuplicate = true;
      }
      if (merged.allowDuplicate) {
        merged.label = merged.paymentMethod
          ? merged.paymentMethod + ' ＋ 重複許可'
          : '重複許可（強制登録）';
      } else {
        merged.label = merged.paymentMethod || memo.label;
      }
    }

    cache.put(key, JSON.stringify(merged), APP_CONFIG.PAYMENT_MEMO_TTL_SECONDS);
  } catch (err) {
    console.warn('[Payment Memo Save Warning]', err.message);
  }

  return merged;
}

/**
 * 保存済みの決済方法メモを取得し、キャッシュから消費（削除）します。
 * @param {string} senderKey
 * @return {Object|null}
 */
function consumePaymentMemo_(senderKey) {
  try {
    const cache = CacheService.getScriptCache();
    const key = 'pay_memo_' + senderKey;
    const raw = cache.get(key);
    if (!raw) {
      return null;
    }
    if (typeof cache.remove === 'function') {
      cache.remove(key);
    }
    return JSON.parse(raw);
  } catch (err) {
    console.warn('[Payment Memo Consume Warning]', err.message);
    return null;
  }
}

/**
 * CacheServiceを利用して同一イベントの二重実行を防止します。
 * @param {string} eventKey
 * @return {boolean} 既に処理済みの場合 true
 */
function isDuplicateEvent_(eventKey) {
  try {
    const cache = CacheService.getScriptCache();
    const key = 'line_evt_' + eventKey;
    if (cache.get(key)) {
      return true;
    }
    cache.put(key, '1', APP_CONFIG.CACHE_TTL_SECONDS);
    return false;
  } catch (err) {
    console.warn('[Cache Warning]', err.message);
    return false;
  }
}

// ============================================================================
// 5. LINE Content API & Reply API 通信
// ============================================================================

/**
 * LINE Content API から画像Blobを取得します。
 * @param {string} messageId
 * @param {string} accessToken
 * @return {GoogleAppsScript.Base.Blob}
 */
function fetchLineImageBlob_(messageId, accessToken) {
  const url = APP_CONFIG.LINE.CONTENT_API_BASE + encodeURIComponent(messageId) + '/content';
  const response = UrlFetchApp.fetch(url, {
    method: 'get',
    headers: {
      Authorization: 'Bearer ' + accessToken
    },
    muteHttpExceptions: true
  });

  const code = response.getResponseCode();
  if (code !== 200) {
    throw new Error('LINE Content API エラー (HTTP ' + code + ')');
  }

  const blob = response.getBlob();
  const contentType = blob.getContentType() || 'image/jpeg';
  if (contentType.indexOf('image/') !== 0) {
    blob.setContentType('image/jpeg');
  }
  return blob;
}

/**
 * 「LINE完了通知モード」と通知種別に基づき、LINE Reply APIを送信すべきか判定します。
 * @param {string} notifyMode 設定値
 * @param {'success'|'error'|'non_receipt'|'guide'} replyCategory 通知種別
 * @return {boolean} 返信すべき場合 true
 */
function shouldSendLineReply_(notifyMode, replyCategory) {
  const M = APP_CONFIG.LINE_NOTIFY_MODES;
  const mode = String(notifyMode || M.ALWAYS).trim();

  if (mode === M.SILENT) {
    return false;
  }
  if (mode === M.ERROR_ONLY) {
    return replyCategory === 'error' || replyCategory === 'non_receipt';
  }
  return true;
}

/**
 * 通知モードを判定し、許可された場合のみ LINE Reply API で返信します。
 * @param {string} replyToken
 * @param {string} messageText
 * @param {Object} settings
 * @param {'success'|'error'|'non_receipt'|'guide'} replyCategory
 * @return {boolean} 実際にReply APIを送信した場合 true
 */
function sendLineReplyIfAllowed_(replyToken, messageText, settings, replyCategory) {
  const mode = (settings && settings.lineNotifyMode) || APP_CONFIG.DEFAULTS.LINE_NOTIFY_MODE;
  if (!shouldSendLineReply_(mode, replyCategory)) {
    console.log(
      '[Skip Reply] LINE完了通知モード="' +
        mode +
        '" / 種別="' +
        replyCategory +
        '" のためReply API送信をスキップしました。'
    );
    return false;
  }
  replyLineMessage_(replyToken, messageText, settings.lineAccessToken);
  return true;
}

/**
 * LINE Reply API でテキストメッセージを返信します。
 * @param {string} replyToken
 * @param {string} messageText
 * @param {string} accessToken
 */
function replyLineMessage_(replyToken, messageText, accessToken) {
  const payload = {
    replyToken: replyToken,
    messages: [
      {
        type: 'text',
        text: String(messageText).slice(0, 4900)
      }
    ]
  };

  const response = UrlFetchApp.fetch(APP_CONFIG.LINE.REPLY_API_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: {
      Authorization: 'Bearer ' + accessToken
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  const code = response.getResponseCode();
  if (code !== 200) {
    console.error('[LINE Reply API Error] HTTP ' + code + ': ' + response.getContentText());
  }
}

/**
 * 1対1トーク画面にLINEのローディングアニメーションを表示します（失敗しても本処理は継続）。
 * @param {string} userId
 * @param {string} accessToken
 */
function showLineLoadingAnimation_(userId, accessToken) {
  try {
    UrlFetchApp.fetch(APP_CONFIG.LINE.LOADING_API_URL, {
      method: 'post',
      contentType: 'application/json',
      headers: {
        Authorization: 'Bearer ' + accessToken
      },
      payload: JSON.stringify({
        chatId: userId,
        loadingSeconds: 20
      }),
      muteHttpExceptions: true
    });
  } catch (err) {
    console.warn('[LINE Loading Animation Warning]', err.message);
  }
}

/**
 * LINE返信用の記帳完了メッセージを生成します（単一カテゴリ／複数カテゴリ分解の両方に対応）。
 * @param {Object} result
 * @return {string}
 */
function buildSuccessReplyMessage_(result) {
  const r = result.receipt;
  const formattedTotal = formatCurrencyYen_(r.totalAmount);
  const memoTag = r.paymentMemoApplied ? ' ※メモ優先' : '';
  const isSplit = Array.isArray(r.items) && r.items.length > 1;

  const headerLine = isSplit
    ? '✅ 家計簿への記帳が完了しました！（' + r.items.length + '項目に自動分解）'
    : '✅ 家計簿への記帳が完了しました！';

  const lines = [
    headerLine,
    '',
    '📅 利用日：' + r.date,
    '🏪 支払先：' + r.vendor,
    '💰 合計金額：¥' + formattedTotal,
    '💳 支払方法：' + r.paymentMethod + memoTag
  ];

  if (isSplit) {
    lines.push('');
    lines.push('📋 項目別の内訳：');
    for (let i = 0; i < r.items.length; i++) {
      const it = r.items[i];
      lines.push(
        '・【' +
          it.expenseType +
          '】' +
          it.category +
          '：¥' +
          formatCurrencyYen_(it.amount) +
          '（' +
          it.displayMemo +
          '）'
      );
    }
    if (r.receiptIdentifier) {
      lines.push('🔖 識別情報：' + r.receiptIdentifier);
    }
  } else if (r.items && r.items.length === 1) {
    const single = r.items[0];
    lines.push('📂 分類：【' + single.expenseType + '】' + single.category);
    lines.push('📝 品目：' + single.memo);
  }

  lines.push('');
  lines.push('📁 保存先：' + result.folderPath + '/' + result.fileName);
  lines.push('📎 レシート画像：' + result.fileUrl);

  if (result.duplicateWarning) {
    lines.push('');
    lines.push(
      '⚠️ 重複の可能性があります（家計簿の【' +
        result.duplicateWarning.rowLabel +
        '】と一致）。ステータスを要確認で記帳しましたので内容をご確認ください。'
    );
  } else if (r.needsReview) {
    lines.push('');
    lines.push('⚠️ 一部の項目が読み取りにくかった可能性があります。スプレッドシート「家計簿」で内容をご確認ください。');
  } else if (r.paymentMethod === APP_CONFIG.PAYMENT_METHODS.UNKNOWN) {
    lines.push('');
    lines.push('ℹ️ 支払い方法の印字が確認できなかったため「不明」で記帳しました。必要に応じて「家計簿」で修正してください。');
  }

  return lines.join('\n');
}

/**
 * 重複ブロック時にLINEへ返信する警告メッセージを生成します。
 * @param {Object} result
 * @return {string}
 */
function buildDuplicateBlockedReplyMessage_(result) {
  const r = result.receipt;
  const dup = result.duplicateInfo || {};
  const formattedAmount = formatCurrencyYen_(r.totalAmount);
  const identifierDisplay =
    r.receiptIdentifier ||
    dup.existingIdentifier ||
    'なし（日付・店名・合計金額の一致による重複疑い）';
  const recordedAtDisplay = dup.recordedAt || '（不明）';
  const rowLabel = dup.rowLabel || dup.rowNumber + '行目';

  const lines = [
    '⚠️ 同じレシート（重複）のため記帳をスキップしました！',
    '',
    'すでに家計簿の【' + rowLabel + '】に同じ取引が記録されています。',
    '📅 利用日：' + r.date,
    '🏪 支払先：' + r.vendor,
    '💰 合計金額：¥' + formattedAmount,
    '🔖 識別情報：' + identifierDisplay,
    '🕒 記帳日時：' + recordedAtDisplay,
    '',
    '※別取引として強制登録したい場合は、「重複許可」と送信してからもう一度写真を送ってください。'
  ];

  return lines.join('\n');
}

// ============================================================================
// 6. Gemini API マルチモーダル解析＆カテゴリ分解（503/429 自動リトライ対応）
// ============================================================================

/**
 * 設定に応じてGeminiに許可する項目リストを返します。
 * @param {boolean} separateDiningOut
 * @return {string[]}
 */
function getAllowedCategories_(separateDiningOut) {
  const list = APP_CONFIG.FIXED_CATEGORIES.slice();
  if (separateDiningOut) {
    list.push('食費', APP_CONFIG.DINING_OUT_CATEGORY, '日用品費', '交通費・交際費', '娯楽費・美容費・医療費', '特別費');
  } else {
    list.push('食費', '日用品費', '交通費・交際費', '娯楽費・美容費・医療費', '特別費');
  }
  return list;
}

/**
 * レシート画像をGemini APIへ送信し、カテゴリ分解された構造化JSONデータとして解析結果を取得します。
 * HTTP 503 / 429 エラー時は2秒待機して最大2回自動リトライします。
 *
 * @param {GoogleAppsScript.Base.Blob} imageBlob
 * @param {Object} settings
 * @return {Object} 解析結果JSONオブジェクト
 */
function analyzeReceiptWithGemini_(imageBlob, settings) {
  const model = settings.aiModel || APP_CONFIG.DEFAULTS.AI_MODEL;
  const endpoint =
    APP_CONFIG.GEMINI.API_BASE_URL + encodeURIComponent(model) + ':generateContent';

  const mimeType = imageBlob.getContentType() || 'image/jpeg';
  const base64Image = Utilities.base64Encode(imageBlob.getBytes());

  const separateDiningOut = Boolean(settings.separateDiningOut);
  const allowedCategories = getAllowedCategories_(separateDiningOut);
  const prompt = buildGeminiReceiptPrompt_(separateDiningOut);

  const requestBody = {
    contents: [
      {
        role: 'user',
        parts: [
          { text: prompt },
          {
            inline_data: {
              mime_type: mimeType,
              data: base64Image
            }
          }
        ]
      }
    ],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: APP_CONFIG.GEMINI.MAX_OUTPUT_TOKENS,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          isReceipt: {
            type: 'BOOLEAN',
            description: '画像がレシート・領収書・利用明細であれば true、風景・人物・無関係な写真であれば false'
          },
          date: {
            type: 'STRING',
            description: '利用日（YYYY/MM/DD形式の西暦）'
          },
          vendor: {
            type: 'STRING',
            description: '支払先（店名・サービス名）'
          },
          totalAmount: {
            type: 'INTEGER',
            description: 'レシート全体の税込支払合計金額（半角整数のみ、記号・カンマ不要）'
          },
          paymentMethod: {
            type: 'STRING',
            enum: APP_CONFIG.PAYMENT_METHOD_LIST,
            description: '支払い方法（現金 / クレジットカード / 電子マネー / QR決済 / 銀行振込 / 不明 のいずれか）'
          },
          receiptIdentifier: {
            type: 'STRING',
            description: '取引時刻（HH:MM または HH:MM:SS）およびレシート番号・取引No・受付No・伝票番号等の固有識別情報（例：10:27:31 / 受付No:92）。両方ない手書き領収書等は空文字 ""'
          },
          items: {
            type: 'ARRAY',
            description: 'カテゴリ別に合算した購入明細リスト。1カテゴリのみなら要素1件、複数カテゴリ混在ならカテゴリ数分に分けて出力し、金額合計がtotalAmountと一致するようにすること',
            items: {
              type: 'OBJECT',
              properties: {
                category: {
                  type: 'STRING',
                  enum: allowedCategories,
                  description: '家計簿の項目カテゴリ名'
                },
                amount: {
                  type: 'INTEGER',
                  description: 'このカテゴリに属する税込金額の合計（割引・値引き・消費税も含めて整合させた半角整数）'
                },
                memo: {
                  type: 'STRING',
                  description: 'このカテゴリに含まれる主な購入品目メモ（例：牛乳・卵・鶏むね肉）'
                }
              },
              required: ['category', 'amount', 'memo']
            }
          }
        },
        required: [
          'isReceipt',
          'date',
          'vendor',
          'totalAmount',
          'paymentMethod',
          'receiptIdentifier',
          'items'
        ]
      }
    }
  };

  const maxAttempts = 1 + APP_CONFIG.GEMINI.MAX_RETRIES;
  let lastErrorMessage = '';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const response = UrlFetchApp.fetch(endpoint, {
      method: 'post',
      contentType: 'application/json',
      headers: {
        'x-goog-api-key': settings.geminiApiKey
      },
      payload: JSON.stringify(requestBody),
      muteHttpExceptions: true
    });

    const code = response.getResponseCode();
    const bodyText = response.getContentText();

    if (code === 200) {
      return extractJsonFromGeminiResponse_(bodyText);
    }

    lastErrorMessage = 'Gemini API エラー (HTTP ' + code + ')';

    // HTTP 503 / 429 の場合は2秒待機してリトライ
    if ((code === 503 || code === 429) && attempt < maxAttempts) {
      console.warn(
        '[Gemini Retry] HTTP ' +
          code +
          ' received. Waiting ' +
          APP_CONFIG.GEMINI.RETRY_DELAY_MS +
          'ms before retry ' +
          attempt +
          '/' +
          APP_CONFIG.GEMINI.MAX_RETRIES
      );
      Utilities.sleep(APP_CONFIG.GEMINI.RETRY_DELAY_MS);
      continue;
    }

    throw new Error(lastErrorMessage);
  }

  throw new Error(lastErrorMessage || 'Gemini API 解析に失敗しました');
}

/**
 * Gemini API へ送る家計簿解析用プロンプトを構築します。
 * @param {boolean} separateDiningOut 外食費を独立分類するか
 * @return {string}
 */
function buildGeminiReceiptPrompt_(separateDiningOut) {
  const diningRule = separateDiningOut
    ? '   - "食費"（スーパー・八百屋・コンビニ等の食材・日頃の買い物）\n' +
      '   - "外食費"（レストラン・ファミレス・食堂・ファストフード・カフェ［スターバックス・コメダ珈琲等］・ラーメン店・居酒屋などの外食・喫茶は必ず "外食費" に分類すること）'
    : '   - "食費"（食材・スーパー等の買い物に加え、レストラン・カフェ等の外食もすべて "食費" に含めること。※"外食費" は使わない）';

  return [
    'あなたは日本の一般家庭向け家計簿アプリ専属のレシート読み取りアシスタントです。',
    '添付されたレシート画像を正確に読み取り、指定されたJSON形式のみで出力してください。',
    '',
    '【抽出・分類ルール】',
    '0. isReceipt: 画像がレシート・領収書・利用明細であれば true、風景・自撮り・動物・無関係な写真であれば false にしてください。false の場合、他項目は空文字や0・空配列で構いません。',
    '1. date: 利用日を西暦の "YYYY/MM/DD" 形式で出力してください。和暦（例：令和6年/R6=2024、令和7年/R7=2025、令和8年/R8=2026）は必ず西暦へ変換してください。読み取れない場合は空文字 "" にしてください。',
    '2. vendor: 店名・サービス名を簡潔かつ正確に出力してください（支店名があれば含めて可）。',
    '3. totalAmount: 支払った税込の最終合計金額を半角整数（例：2180）で出力してください。お釣りや預かり金ではなく、値引き・クーポン適用後の「合計金額」を採用してください。',
    '4. paymentMethod: レシート下部の決済印字を読み取り、必ず次の6区分のいずれかを出力してください：',
    '   - "現金"（「お預り」「お釣り」「現金」「現計」等）',
    '   - "クレジットカード"（「クレジット」「VISA」「Master」「JCB」「AMEX」「Diners」「一括」等）',
    '   - "電子マネー"（「Suica」「PASMO」「ICOCA」「manaca」「TOICA」「交通系IC」「WAON」「nanaco」「Edy」「iD」「QUICPay」「電子マネー」等）',
    '   - "QR決済"（「PayPay」「楽天ペイ」「d払い」「au PAY」「メルペイ」「FamiPay」「コード決済」「QR決済」等）',
    '   - "銀行振込"（「振込」「口座振替」「口座引落」「銀行振込」「デビット」等）',
    '   - "不明"（決済印字が切れている、または記載がない手書き領収書等は無理に推測せず必ずこれを返すこと）',
    '5. receiptIdentifier: レシートに印字されている取引時刻（HH:MM または HH:MM:SS）およびレシート番号・取引No・受付No・伝票番号・チェックNo等の固有識別情報を抽出し、例："10:27:31 / 受付No:92" のように簡潔にまとめてください（両方ない手書き領収書等は空文字 ""）。',
    '6. items（最重要・カテゴリ分解ルール）:',
    '   レシート内の全購入品目を以下のカテゴリへ分類し、同一カテゴリごとに税込金額を合算して配列で出力してください。',
    '   1枚のレシートに複数カテゴリが混在する場合（例：スーパーで食料品と洗剤を購入）は、必ずカテゴリごとに分けて複数要素にしてください。',
    '   割引・値引き・外税（8%/10%）・レジ袋代なども各カテゴリへ適切に反映または按分し、items 全体の amount 合計が必ず totalAmount と一致するようにしてください。',
    '   【固定費カテゴリ】',
    '   - "住居費"（家賃、住宅ローン、管理費など）',
    '   - "水道光熱費"（電気、ガス、水道）',
    '   - "通信費"（スマホ、ネット回線、サブスク）',
    '   - "保険料・税金"（生命保険、医療保険、住民税など）',
    '   - "教育費・車両費"（学費・習い事、駐車場・ガソリン・車関連など）',
    '   【変動費カテゴリ】',
    diningRule,
    '   - "日用品費"（洗剤、ティッシュ、シャンプー、キッチン雑貨、文房具等の消耗品）',
    '   - "交通費・交際費"（電車・バス・タクシー、プレゼント、手土産、ご祝儀など）',
    '   - "娯楽費・美容費・医療費"（レジャー・趣味・書籍、美容院・コスメ、病院・薬局・医薬品など）',
    '   - "特別費"（旅行、大型家電、家具、帰省、冠婚葬祭など年数回の大きな出費）'
  ].join('\n');
}

/**
 * Gemini API レスポンスJSONから構造化データを安全に抽出・パースします。
 * @param {string} responseText
 * @return {Object}
 */
function extractJsonFromGeminiResponse_(responseText) {
  const parsedResp = JSON.parse(responseText);
  const candidates = parsedResp && parsedResp.candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) {
    throw new Error('Gemini API から候補レスポンスが返されませんでした');
  }

  const parts =
    candidates[0] && candidates[0].content && Array.isArray(candidates[0].content.parts)
      ? candidates[0].content.parts
      : [];

  // thinkingパート（part.thought === true）を除外して最終出力テキストを結合
  const textChunks = [];
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] && parts[i].thought !== true && typeof parts[i].text === 'string') {
      textChunks.push(parts[i].text);
    }
  }

  let rawText = textChunks.join('').trim();
  if (!rawText) {
    throw new Error('Gemini API の解析テキストが空でした');
  }

  rawText = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

  const firstBrace = rawText.indexOf('{');
  const lastBrace = rawText.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    rawText = rawText.slice(firstBrace, lastBrace + 1);
  }

  return JSON.parse(rawText);
}

/**
 * カテゴリ文字列を標準11項目のいずれかへ正規化します。
 * separateDiningOut が false の場合、「外食費」は自動的に「食費」へ統合します。
 * @param {*} rawCategory
 * @param {string} memoText
 * @param {boolean} separateDiningOut
 * @return {{category: string, expenseType: string, recognized: boolean}}
 */
function normalizeCategory_(rawCategory, memoText, separateDiningOut) {
  let cat = String(rawCategory || '').trim();
  const memo = String(memoText || '').trim();

  // 外食費分離OFF時は「外食費」を「食費」へ強制統合
  if (cat === APP_CONFIG.DINING_OUT_CATEGORY) {
    cat = separateDiningOut ? APP_CONFIG.DINING_OUT_CATEGORY : '食費';
  }

  if (Object.prototype.hasOwnProperty.call(CATEGORY_TO_TYPE_MAP, cat)) {
    return {
      category: cat,
      expenseType: CATEGORY_TO_TYPE_MAP[cat],
      recognized: true
    };
  }

  // 表記揺れ・略称・品目ヒントからの安全なマッピング
  const combined = (cat + ' ' + memo).toLowerCase();
  let mapped = '';
  if (/(住居|家賃|管理費|住宅ローン)/.test(combined)) {
    mapped = '住居費';
  } else if (/(水道|光熱|電気|ガス)/.test(combined)) {
    mapped = '水道光熱費';
  } else if (/(通信|携帯|スマホ|ネット回線|wi-fi|wifi|サブスク)/.test(combined)) {
    mapped = '通信費';
  } else if (/(保険|税金|住民税|固定資産税|自動車税)/.test(combined)) {
    mapped = '保険料・税金';
  } else if (/(教育|学費|習い事|塾|車両|駐車場|ガソリン|車検|洗車)/.test(combined)) {
    mapped = '教育費・車両費';
  } else if (/(外食|カフェ|レストラン|ランチ|ディナー|居酒屋|喫茶|スターバックス|マック|マクドナルド)/.test(combined)) {
    mapped = separateDiningOut ? APP_CONFIG.DINING_OUT_CATEGORY : '食費';
  } else if (/(食費|食料|食品|食材|弁当|パン|牛乳|野菜|肉|魚|お菓子|飲料)/.test(combined)) {
    mapped = '食費';
  } else if (/(日用品|洗剤|ティッシュ|トイレットペーパー|シャンプー|歯ブラシ|消耗品|雑貨)/.test(combined)) {
    mapped = '日用品費';
  } else if (/(交通|電車|バス|タクシー|切符|交際|プレゼント|手土産|ご祝儀)/.test(combined)) {
    mapped = '交通費・交際費';
  } else if (/(娯楽|レジャー|趣味|書籍|映画|美容|理容|コスメ|医療|病院|薬局|処方箋|医薬品)/.test(combined)) {
    mapped = '娯楽費・美容費・医療費';
  } else if (/(特別費|旅行|ホテル|家電|家具|帰省|冠婚葬祭)/.test(combined)) {
    mapped = '特別費';
  }

  if (mapped) {
    return {
      category: mapped,
      expenseType: CATEGORY_TO_TYPE_MAP[mapped],
      recognized: true
    };
  }

  return {
    category: '日用品費',
    expenseType: APP_CONFIG.EXPENSE_TYPES.VARIABLE,
    recognized: false
  };
}

/**
 * カテゴリ別明細配列を正規化・同一カテゴリ合算し、レシート合計金額と1円もズレないよう按分整合します。
 * @param {Array} rawItems
 * @param {number} totalAmount
 * @param {boolean} separateDiningOut
 * @param {string} receiptIdentifier
 * @param {string=} fallbackSummary
 * @return {{items: Array, totalAmount: number, needsReview: boolean, wasReconciled: boolean}}
 */
function normalizeAndReconcileItems_(
  rawItems,
  totalAmount,
  separateDiningOut,
  receiptIdentifier,
  fallbackSummary
) {
  let needsReview = false;
  let wasReconciled = false;
  let finalTotal = normalizeAmount_(totalAmount);

  const sourceList = Array.isArray(rawItems) ? rawItems : [];
  const mergedMap = {};
  const mergedOrder = [];

  for (let i = 0; i < sourceList.length; i++) {
    const rawItem = sourceList[i] || {};
    const memoText = String(rawItem.memo || '').replace(/\s+/g, ' ').trim();
    const catInfo = normalizeCategory_(rawItem.category, memoText, separateDiningOut);
    if (!catInfo.recognized) {
      needsReview = true;
    }

    const itemAmount = normalizeAmount_(rawItem.amount);
    if (!Object.prototype.hasOwnProperty.call(mergedMap, catInfo.category)) {
      mergedMap[catInfo.category] = {
        expenseType: catInfo.expenseType,
        category: catInfo.category,
        amount: 0,
        memos: []
      };
      mergedOrder.push(catInfo.category);
    }

    mergedMap[catInfo.category].amount += itemAmount;
    if (memoText && mergedMap[catInfo.category].memos.indexOf(memoText) === -1) {
      mergedMap[catInfo.category].memos.push(memoText);
    }
  }

  // 有効な明細リストを構築（金額0円のみのノイズ行は、他に正額行がある場合は除外）
  let items = mergedOrder.map(function (catKey) {
    const entry = mergedMap[catKey];
    return {
      expenseType: entry.expenseType,
      category: entry.category,
      amount: entry.amount,
      displayMemo: entry.memos.join('・') || '（品目記載なし）'
    };
  });

  const positiveItems = items.filter(function (it) {
    return it.amount > 0;
  });
  if (positiveItems.length > 0) {
    items = positiveItems;
  }

  // 明細が空の場合のフォールバック
  if (items.length === 0) {
    const fbMemo = String(fallbackSummary || '').replace(/\s+/g, ' ').trim() || '（品目記載なし）';
    const fbCat = normalizeCategory_('', fbMemo, separateDiningOut);
    items = [
      {
        expenseType: fbCat.expenseType,
        category: fbCat.category,
        amount: finalTotal,
        displayMemo: fbMemo
      }
    ];
    needsReview = true;
  }

  // レシート合計金額と明細合計金額の整合チェック＆最大残余法による整数按分
  let sumItems = 0;
  for (let i = 0; i < items.length; i++) {
    sumItems += items[i].amount;
  }

  if (finalTotal <= 0 && sumItems > 0) {
    finalTotal = sumItems;
    needsReview = true;
  } else if (finalTotal > 0 && sumItems !== finalTotal) {
    wasReconciled = true;
    const diff = Math.abs(finalTotal - sumItems);

    if (items.length === 1) {
      items[0].amount = finalTotal;
    } else if (sumItems <= 0) {
      // 全明細が0円だった場合は均等按分＋余りを先頭へ
      const base = Math.floor(finalTotal / items.length);
      let rem = finalTotal - base * items.length;
      for (let i = 0; i < items.length; i++) {
        items[i].amount = base + (rem > 0 ? 1 : 0);
        if (rem > 0) rem--;
      }
      needsReview = true;
    } else {
      // 最大残余法（Largest Remainder Method）で外税・割引・端数を構成比按分し合計完全一致を保証
      const quotas = items.map(function (it, idx) {
        const exact = (finalTotal * it.amount) / sumItems;
        const floored = Math.floor(exact);
        return {
          idx: idx,
          original: it.amount,
          floored: floored,
          fraction: exact - floored
        };
      });

      let allocatedSum = 0;
      for (let i = 0; i < quotas.length; i++) {
        allocatedSum += quotas[i].floored;
      }

      let remainder = finalTotal - allocatedSum;
      const sortedForRem = quotas.slice().sort(function (a, b) {
        if (b.fraction !== a.fraction) {
          return b.fraction - a.fraction;
        }
        return b.original - a.original;
      });

      for (let i = 0; i < sortedForRem.length && remainder > 0; i++) {
        sortedForRem[i].floored += 1;
        remainder -= 1;
      }

      // 元金額が正だったカテゴリが0円に潰れた場合の最低1円保証（合計がカテゴリ数以上の場合）
      if (finalTotal >= quotas.length) {
        for (let i = 0; i < quotas.length; i++) {
          if (quotas[i].floored === 0 && quotas[i].original > 0) {
            let donor = null;
            for (let j = 0; j < quotas.length; j++) {
              if (quotas[j].floored > 1 && (!donor || quotas[j].floored > donor.floored)) {
                donor = quotas[j];
              }
            }
            if (donor) {
              donor.floored -= 1;
              quotas[i].floored += 1;
            }
          }
        }
      }

      for (let i = 0; i < quotas.length; i++) {
        items[quotas[i].idx].amount = quotas[i].floored;
      }

      // 通常の消費税8〜10%按分や小額割引を超える大きな矛盾（15%超かつ100円超）のみ要確認フラグ
      if (diff > Math.max(100, Math.round(finalTotal * 0.15))) {
        needsReview = true;
      }
    }
  }

  if (finalTotal <= 0) {
    needsReview = true;
  }

  // 各行のH列「品目メモ（内訳）」に固有識別情報（時刻・受付No等）を重複なく付与
  const finalItems = items.map(function (it) {
    const memoWithId = receiptIdentifier
      ? appendIdentifierToSummary_(it.displayMemo, receiptIdentifier)
      : it.displayMemo;
    return {
      expenseType: it.expenseType,
      category: it.category,
      amount: it.amount,
      displayMemo: it.displayMemo,
      memo: memoWithId
    };
  });

  return {
    items: finalItems,
    totalAmount: finalTotal,
    needsReview: needsReview,
    wasReconciled: wasReconciled
  };
}

/**
 * Geminiから返された生データをバリデーション・正規化し、
 * ユーザー一言メモ優先・カテゴリ分解＆金額整合・固有識別子補足を適用します。
 * @param {Object} raw
 * @param {Date} fallbackDate
 * @param {boolean} separateDiningOut 外食費を分離するか
 * @param {Object|null=} paymentMemo ユーザー一言メモ（最優先）
 * @return {Object}
 */
function normalizeReceiptData_(raw, fallbackDate, separateDiningOut, paymentMemo) {
  const data = raw || {};
  let needsReview = false;

  // 1. 利用日（YYYY/MM/DD）
  const normalizedDate = normalizeDateString_(data.date);
  let finalDate = normalizedDate;
  if (!finalDate) {
    finalDate = formatDateYmdSlash_(fallbackDate || new Date());
    needsReview = true;
  }

  // 2. 支払先（店名）
  let vendor = String(data.vendor || '').replace(/\s+/g, ' ').trim();
  if (!vendor) {
    vendor = '不明（要確認）';
    needsReview = true;
  }

  // 3. 支払い方法（6区分：ユーザー一言メモがあればAI判定より最優先で上書き）
  let paymentMethod = normalizePaymentMethod_(data.paymentMethod);
  let paymentMemoApplied = false;
  if (paymentMemo && paymentMemo.paymentMethod) {
    paymentMethod = normalizePaymentMethod_(paymentMemo.paymentMethod);
    paymentMemoApplied = true;
  }

  // 4. 固有識別情報（取引時刻・受付No等）の正規化
  const receiptIdentifier = normalizeReceiptIdentifier_(data.receiptIdentifier);

  // 5. カテゴリ別明細の正規化・合算・合計金額整合
  const reconciled = normalizeAndReconcileItems_(
    data.items,
    data.totalAmount,
    Boolean(separateDiningOut),
    receiptIdentifier,
    data.summary
  );
  if (reconciled.needsReview) {
    needsReview = true;
  }

  const summaryJoined = reconciled.items
    .map(function (it) {
      return it.memo;
    })
    .join(' / ');

  return {
    date: finalDate,
    vendor: vendor,
    totalAmount: reconciled.totalAmount,
    paymentMethod: paymentMethod,
    paymentMemoApplied: paymentMemoApplied,
    receiptIdentifier: receiptIdentifier,
    items: reconciled.items,
    summary: summaryJoined,
    wasReconciled: reconciled.wasReconciled,
    needsReview: needsReview
  };
}

/**
 * 固有識別情報（取引時刻・受付No・伝票番号等）を正規化します。
 * @param {*} value
 * @return {string}
 */
function normalizeReceiptIdentifier_(value) {
  const str = String(value || '')
    .replace(/[０-９Ａ-Ｚａ-ｚ]/g, function (s) {
      return String.fromCharCode(s.charCodeAt(0) - 0xfee0);
    })
    .replace(/[：]/g, ':')
    .replace(/[／]/g, '/')
    .replace(/\s+/g, ' ')
    .trim();

  if (!str || /^(なし|無し|未記載|不明|none|null|-)$/i.test(str)) {
    return '';
  }
  return str;
}

/**
 * 品目メモの末尾へ時刻・受付番号等の固有識別情報を括弧書きで補足します（重複付与を防止）。
 * @param {string} summary
 * @param {string} receiptIdentifier
 * @return {string}
 */
function appendIdentifierToSummary_(summary, receiptIdentifier) {
  const idStr = String(receiptIdentifier || '').trim();
  if (!idStr) {
    return summary;
  }

  // 秒部分を簡潔化（10:27:31 → 10:27）
  const compactId = idStr.replace(/\b(\d{1,2}:\d{2}):\d{2}\b/g, '$1');

  const summaryHalf = summary
    .replace(/[０-９Ａ-Ｚａ-ｚ]/g, function (s) {
      return String.fromCharCode(s.charCodeAt(0) - 0xfee0);
    })
    .replace(/[：]/g, ':');

  if (summaryHalf.indexOf(compactId) !== -1 || summaryHalf.indexOf(idStr) !== -1) {
    return summary;
  }

  const existingTokens = extractReceiptTokens_(summaryHalf, false);
  const incomingTokens = extractReceiptTokens_(compactId, true);
  const allTimesPresent =
    incomingTokens.times.length > 0 &&
    incomingTokens.times.every(function (t) {
      return existingTokens.times.indexOf(t) !== -1;
    });
  const allNumsPresent =
    incomingTokens.numbers.length > 0 &&
    incomingTokens.numbers.every(function (n) {
      return existingTokens.numbers.indexOf(n) !== -1;
    });

  if (
    (incomingTokens.times.length > 0 || incomingTokens.numbers.length > 0) &&
    (incomingTokens.times.length === 0 || allTimesPresent) &&
    (incomingTokens.numbers.length === 0 || allNumsPresent)
  ) {
    return summary;
  }

  return summary + '（' + compactId + '）';
}

// ============================================================================
// 6-B. 親レシート単位の「同じ / NOT同じ」2段階精密照合エンジン（分解行対応）
// ============================================================================

/**
 * 既存の「家計簿」シート（10列：2行目〜最終行）を親レシート単位にグルーピングし、
 * 単一行レシート・複数行分解レシートのいずれに対しても重複を2段階で精密照合します。
 * - グルーピング: I列（レシート画像リンク）が同一の行を1つの親レシートとして集約し、F列金額を合算
 * - 第1段階: 利用日（B列）・親レシート合計金額（F列合算）・支払先（E列）の一致チェック
 * - 第2段階: グループ全行の品目メモ（H列）から抽出した時刻・受付Noトークンと新規レシートの照合
 *
 * @param {Object} receipt 正規化済みレシートデータ
 * @return {{rowNumber: number, endRowNumber: number, rowNumbers: number[], rowLabel: string, matchType: 'EXACT_DUPLICATE'|'SUSPECTED_DUPLICATE', recordedAt: string, existingIdentifier: string}|null}
 */
function findDuplicateLedgerEntry_(receipt) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(APP_CONFIG.SHEETS.LEDGER);
  if (!sheet) {
    return null;
  }

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return null;
  }

  const colCount = Math.min(Math.max(sheet.getLastColumn(), 10), 10);
  const rows = sheet.getRange(2, 1, lastRow - 1, colCount).getValues();

  // 既存行を「親レシート単位」にグルーピングして合計金額と識別子トークンを再構築
  const groupsMap = {};
  const groupOrder = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowNumber = i + 2;

    const existingDate =
      row[1] instanceof Date
        ? formatDateYmdSlash_(row[1])
        : normalizeDateString_(row[1]);
    if (!existingDate) {
      continue;
    }

    const existingVendor = String(row[4] || '').replace(/^'/, '').trim();
    const existingAmount = normalizeAmount_(row[5]);
    const existingMemo = String(row[7] || '').replace(/^'/, '');
    const existingImageUrl = String(row[8] || '').replace(/^'/, '').trim();
    const existingRecordedAt =
      row[0] instanceof Date
        ? Utilities.formatDate(row[0], APP_CONFIG.TIMEZONE, 'yyyy/MM/dd HH:mm:ss')
        : String(row[0] || '').trim();

    let groupKey = '';
    if (existingImageUrl) {
      // 同一レシートから分解された行は同じGoogleドライブ画像URLを共有する
      groupKey = 'url:' + existingImageUrl;
    } else if (existingRecordedAt) {
      groupKey =
        'rec:' +
        existingRecordedAt +
        '|' +
        existingDate +
        '|' +
        normalizeVendorForComparison_(existingVendor);
    } else {
      groupKey = 'row:' + rowNumber;
    }

    if (!Object.prototype.hasOwnProperty.call(groupsMap, groupKey)) {
      groupsMap[groupKey] = {
        date: existingDate,
        vendor: existingVendor,
        groupTotalAmount: 0,
        recordedAt: existingRecordedAt,
        rowNumbers: [],
        memos: []
      };
      groupOrder.push(groupKey);
    }

    const group = groupsMap[groupKey];
    group.groupTotalAmount += existingAmount;
    group.rowNumbers.push(rowNumber);
    if (existingMemo) {
      group.memos.push(existingMemo);
    }
  }

  const incomingTokens = extractReceiptTokens_(
    (receipt.receiptIdentifier || '') + ' ' + (receipt.summary || ''),
    Boolean(receipt.receiptIdentifier)
  );

  let suspectedCandidate = null;

  for (let g = 0; g < groupOrder.length; g++) {
    const group = groupsMap[groupOrder[g]];

    // --- 第1段階：基本3条件の一致チェック（親レシート合計金額で比較） ---
    if (group.date !== receipt.date) {
      continue;
    }
    if (group.groupTotalAmount !== receipt.totalAmount) {
      continue;
    }
    if (!isVendorMatched_(group.vendor, receipt.vendor)) {
      continue;
    }

    // --- 第2段階：親レシート全行の品目メモから固有識別子（時刻・受付No等）を集約照合 ---
    const existingTokens = { times: [], numbers: [], rawNumbers: [] };
    for (let m = 0; m < group.memos.length; m++) {
      const memoText = group.memos[m];
      const lineTokens = extractReceiptTokens_(memoText, false);
      mergeReceiptTokens_(existingTokens, lineTokens);

      // 品目メモ末尾の括弧内（例：牛乳（0092））のラベルなし識別番号も補助抽出
      const trailingParenMatch = memoText.match(/[（(]([^）)]+)[）)]\s*$/);
      if (trailingParenMatch && lineTokens.numbers.length === 0) {
        const parenTokens = extractReceiptTokens_(trailingParenMatch[1], true);
        mergeReceiptTokens_(existingTokens, parenTokens);
      }
    }

    const judge = compareReceiptIdentifiers_(existingTokens, incomingTokens);
    if (judge === 'NOT_SAME') {
      continue;
    }

    const firstRow = group.rowNumbers[0];
    const lastRowNum = group.rowNumbers[group.rowNumbers.length - 1];
    const rowLabel =
      group.rowNumbers.length > 1
        ? firstRow + '〜' + lastRowNum + '行目'
        : firstRow + '行目';

    const existingIdentifierParts = [];
    if (existingTokens.times.length > 0) {
      existingIdentifierParts.push(existingTokens.times[0]);
    }
    if (existingTokens.rawNumbers.length > 0) {
      existingIdentifierParts.push(existingTokens.rawNumbers[0]);
    }

    const matchInfo = {
      rowNumber: firstRow,
      endRowNumber: lastRowNum,
      rowNumbers: group.rowNumbers.slice(),
      rowLabel: rowLabel,
      matchType: judge,
      recordedAt: group.recordedAt,
      existingIdentifier: existingIdentifierParts.join(' / ')
    };

    if (judge === 'EXACT_DUPLICATE') {
      return matchInfo;
    }

    if (!suspectedCandidate) {
      suspectedCandidate = matchInfo;
    }
  }

  return suspectedCandidate;
}

/**
 * 抽出済みトークン集合をターゲットへ重複なくマージします。
 * @param {{times: string[], numbers: string[], rawNumbers: string[]}} target
 * @param {{times: string[], numbers: string[], rawNumbers: string[]}} source
 */
function mergeReceiptTokens_(target, source) {
  for (let i = 0; i < source.times.length; i++) {
    if (target.times.indexOf(source.times[i]) === -1) {
      target.times.push(source.times[i]);
    }
  }
  for (let i = 0; i < source.numbers.length; i++) {
    if (target.numbers.indexOf(source.numbers[i]) === -1) {
      target.numbers.push(source.numbers[i]);
      target.rawNumbers.push(source.rawNumbers[i]);
    }
  }
}

/**
 * 支払先を比較用に正規化します（先頭クォート除去・全半角統一・空白＆記号除去・小文字化）。
 * @param {*} vendor
 * @return {string}
 */
function normalizeVendorForComparison_(vendor) {
  return String(vendor || '')
    .replace(/^'/, '')
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (s) {
      return String.fromCharCode(s.charCodeAt(0) - 0xfee0);
    })
    .toLowerCase()
    .replace(/[\s　・･\-－ー―_\/\\.,。、()（）\[\]「」『』【】'"!！?？&＆@#＃:：;；]+/g, '');
}

/**
 * 2つの支払先が一致または包含関係（短い方が4文字以上）にあるか判定します。
 * @param {*} vendorA
 * @param {*} vendorB
 * @return {boolean}
 */
function isVendorMatched_(vendorA, vendorB) {
  const normA = normalizeVendorForComparison_(vendorA);
  const normB = normalizeVendorForComparison_(vendorB);
  if (!normA || !normB) {
    return false;
  }
  if (normA === normB) {
    return true;
  }
  const minLen = Math.min(normA.length, normB.length);
  if (minLen >= 4 && (normA.indexOf(normB) !== -1 || normB.indexOf(normA) !== -1)) {
    return true;
  }
  return false;
}

/**
 * テキストから取引時刻（HH:MM）および固有番号（受付No・取引No・伝票番号等）を抽出します。
 * @param {string} text
 * @param {boolean} allowBareNumbers
 * @return {{times: string[], numbers: string[], rawNumbers: string[]}}
 */
function extractReceiptTokens_(text, allowBareNumbers) {
  const times = [];
  const numbers = [];
  const rawNumbers = [];

  const half = String(text || '')
    .replace(/[０-９Ａ-Ｚａ-ｚ]/g, function (s) {
      return String.fromCharCode(s.charCodeAt(0) - 0xfee0);
    })
    .replace(/[：]/g, ':')
    .replace(/[－ー―−]/g, '-');

  if (!half.trim()) {
    return { times: times, numbers: numbers, rawNumbers: rawNumbers };
  }

  let withoutDatesAndTimes = half.replace(/\b(?:19|20)\d{2}[\/\-\.年]\d{1,2}[\/\-\.月]\d{1,2}日?\b/g, ' ');
  withoutDatesAndTimes = withoutDatesAndTimes.replace(/\bT\d{13}\b/gi, ' ');

  const timeRegex = /(?:^|[^0-9])(\d{1,2})\s*(?::|時)\s*(\d{2})(?:\s*(?::|分)\s*\d{2}秒?|分)?/g;
  let tm;
  while ((tm = timeRegex.exec(withoutDatesAndTimes)) !== null) {
    const h = parseInt(tm[1], 10);
    const m = parseInt(tm[2], 10);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      const hhmm = pad2_(h) + ':' + pad2_(m);
      if (times.indexOf(hhmm) === -1) {
        times.push(hhmm);
      }
    }
  }

  const cleanedForNum = withoutDatesAndTimes.replace(
    /(\d{1,2})\s*(?::|時)\s*(\d{2})(?:\s*(?::|分)\s*\d{2}秒?|分)?/g,
    ' '
  );

  const labeledNumRegex =
    /(?:受付|取引|伝票|レシート|チェック|注文|照会|整理|発券|承認|管理|レジ|番号|No\.?|NO\.?|no\.?|#|＃)\s*(?:No\.?|NO\.?|no\.?|番号)?\s*[:#＃\-\s]*([A-Za-z0-9\-]{1,20})/g;
  let nm;
  while ((nm = labeledNumRegex.exec(cleanedForNum)) !== null) {
    const candidate = nm[1];
    if (!/\d/.test(candidate)) {
      continue;
    }
    const normNum = normalizeIdentifierToken_(candidate);
    if (normNum && numbers.indexOf(normNum) === -1) {
      numbers.push(normNum);
      rawNumbers.push(nm[0].trim());
    }
  }

  if (allowBareNumbers && numbers.length === 0) {
    const stripped = cleanedForNum.replace(/[¥￥]\s*[\d,]+|[\d,]+\s*(?:円|%)/g, ' ');
    const bareRegex = /(?:^|[\s\/（(])([A-Za-z0-9\-]{2,20})(?=$|[\s\/）)])/g;
    let bm;
    while ((bm = bareRegex.exec(stripped)) !== null) {
      const candidate = bm[1];
      if (!/\d/.test(candidate)) {
        continue;
      }
      const normNum = normalizeIdentifierToken_(candidate);
      if (normNum && numbers.indexOf(normNum) === -1) {
        numbers.push(normNum);
        rawNumbers.push(candidate);
      }
    }
  }

  return { times: times, numbers: numbers, rawNumbers: rawNumbers };
}

/**
 * 番号トークンを比較用に正規化します（先頭ゼロの揺らぎを吸収：0092 → 92）。
 * @param {string} token
 * @return {string}
 */
function normalizeIdentifierToken_(token) {
  const s = String(token || '')
    .toLowerCase()
    .replace(/[\-\s]/g, '');
  if (!s) {
    return '';
  }
  if (/^\d+$/.test(s)) {
    return String(parseInt(s, 10));
  }
  return s;
}

/**
 * 既存レシートと新規レシートの抽出トークン（時刻・番号）を比較し、3状態のいずれかを返します。
 * @param {{times: string[], numbers: string[]}} existingTokens
 * @param {{times: string[], numbers: string[]}} incomingTokens
 * @return {'EXACT_DUPLICATE'|'NOT_SAME'|'SUSPECTED_DUPLICATE'}
 */
function compareReceiptIdentifiers_(existingTokens, incomingTokens) {
  const hasBothNumbers =
    existingTokens.numbers.length > 0 && incomingTokens.numbers.length > 0;
  const hasBothTimes =
    existingTokens.times.length > 0 && incomingTokens.times.length > 0;

  let numbersMatch = false;
  let timesMatch = false;

  if (hasBothNumbers) {
    numbersMatch = existingTokens.numbers.some(function (n) {
      return incomingTokens.numbers.indexOf(n) !== -1;
    });
    if (!numbersMatch) {
      return 'NOT_SAME';
    }
  }

  if (hasBothTimes) {
    timesMatch = existingTokens.times.some(function (t) {
      return incomingTokens.times.indexOf(t) !== -1;
    });
    if (!timesMatch) {
      return 'NOT_SAME';
    }
  }

  if ((hasBothNumbers && numbersMatch) || (hasBothTimes && timesMatch)) {
    return 'EXACT_DUPLICATE';
  }

  return 'SUSPECTED_DUPLICATE';
}

/**
 * 支払い方法の文字列を6区分のいずれかへ正規化します。
 * @param {*} value
 * @return {string}
 */
function normalizePaymentMethod_(value) {
  const PM = APP_CONFIG.PAYMENT_METHODS;
  const str = String(value || '').trim();
  if (!str) {
    return PM.UNKNOWN;
  }

  if (APP_CONFIG.PAYMENT_METHOD_LIST.indexOf(str) !== -1) {
    return str;
  }

  const lower = str
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (s) {
      return String.fromCharCode(s.charCodeAt(0) - 0xfee0);
    })
    .toLowerCase();

  if (/(不明|要確認|未記載|なし)/.test(lower)) {
    return PM.UNKNOWN;
  }
  if (/(paypay|ペイペイ|楽天ペイ|d払い|au\s*pay|aupay|メルペイ|qr|コード決済|バーコード決済|famipay|ファミペイ)/.test(lower)) {
    return PM.QR;
  }
  if (/(電子マネー|suica|スイカ|pasmo|パスモ|icoca|イコカ|manaca|マナカ|toica|トイカ|交通系|quicpay|クイックペイ|waon|ワオン|nanaco|ナナコ|edy|エディ|\bid\b)/.test(lower)) {
    return PM.EMONEY;
  }
  if (/(クレジット|カード|クレカ|visa|master|jcb|amex|diners)/.test(lower)) {
    return PM.CARD;
  }
  if (/(振込|振り込み|口座|引落|引き落とし|銀行|デビット)/.test(lower)) {
    return PM.BANK;
  }
  if (/(現金|現計|キャッシュ|cash)/.test(lower)) {
    return PM.CASH;
  }

  return PM.UNKNOWN;
}

/**
 * 日付文字列（西暦・和暦各種表記）を YYYY/MM/DD 形式へ正規化します。不正な場合は空文字を返します。
 * @param {*} value
 * @return {string}
 */
function normalizeDateString_(value) {
  const str = String(value || '').trim();
  if (!str) {
    return '';
  }

  const half = str
    .replace(/[０-９Ａ-Ｚａ-ｚ]/g, function (s) {
      return String.fromCharCode(s.charCodeAt(0) - 0xfee0);
    })
    .replace(/[．。]/g, '.')
    .replace(/[／]/g, '/')
    .replace(/[－ー―−]/g, '-');

  let year = 0;
  let month = 0;
  let day = 0;

  const seirekiMatch = half.match(/(19\d{2}|20\d{2})\s*[\/\-\.年]\s*(\d{1,2})\s*[\/\-\.月]\s*(\d{1,2})/);
  if (seirekiMatch) {
    year = parseInt(seirekiMatch[1], 10);
    month = parseInt(seirekiMatch[2], 10);
    day = parseInt(seirekiMatch[3], 10);
  } else {
    const warekiMatch = half.match(
      /(令和|平成|昭和|[RrHhSs])\s*(元|\d{1,2})\s*[\/\-\.年]\s*(\d{1,2})\s*[\/\-\.月]\s*(\d{1,2})/
    );
    if (!warekiMatch) {
      return '';
    }
    const era = warekiMatch[1].toUpperCase();
    const eraYear = warekiMatch[2] === '元' ? 1 : parseInt(warekiMatch[2], 10);
    if (eraYear < 1) {
      return '';
    }

    if (era === '令和' || era === 'R') {
      year = 2018 + eraYear;
    } else if (era === '平成' || era === 'H') {
      year = 1988 + eraYear;
    } else if (era === '昭和' || era === 'S') {
      year = 1925 + eraYear;
    } else {
      return '';
    }

    month = parseInt(warekiMatch[3], 10);
    day = parseInt(warekiMatch[4], 10);
  }

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return '';
  }

  const check = new Date(year, month - 1, day);
  if (
    check.getFullYear() !== year ||
    check.getMonth() !== month - 1 ||
    check.getDate() !== day
  ) {
    return '';
  }

  return year + '/' + pad2_(month) + '/' + pad2_(day);
}

/**
 * 金額を安全な非負整数に正規化します（¥1,280- / "1280円" 等に対応）。
 * @param {*} value
 * @return {number}
 */
function normalizeAmount_(value) {
  if (typeof value === 'number' && isFinite(value)) {
    return Math.max(0, Math.round(value));
  }

  const half = String(value || '')
    .replace(/[０-９]/g, function (s) {
      return String.fromCharCode(s.charCodeAt(0) - 0xfee0);
    })
    .replace(/[，,]/g, '')
    .replace(/[－ー―−]/g, '-')
    .trim();

  if (!half) {
    return 0;
  }

  if (/^[¥￥\s]*-\s*\d/.test(half)) {
    return 0;
  }

  const match = half.match(/(\d+(?:\.\d+)?)/);
  if (!match) {
    return 0;
  }

  const parsed = Number(match[1]);
  if (!isFinite(parsed) || parsed < 0) {
    return 0;
  }
  return Math.round(parsed);
}

// ============================================================================
// 7. Googleドライブ 年月別レシート画像保存
// ============================================================================

/**
 * レシート画像をGoogleドライブの「親フォルダ / YYYY-MM」配下へ保存します。
 * @param {GoogleAppsScript.Base.Blob} imageBlob
 * @param {Object} receipt 正規化済みレシートデータ
 * @param {string} rootFolderName 親フォルダ名
 * @return {{id: string, name: string, url: string, folderPath: string}}
 */
function saveReceiptImageToDrive_(imageBlob, receipt, rootFolderName) {
  const parentName = rootFolderName || APP_CONFIG.DEFAULTS.ROOT_FOLDER_NAME;
  const yearMonth = extractYearMonth_(receipt.date);

  const rootFolder = getOrCreateFolder_(DriveApp.getRootFolder(), parentName);
  const ymFolder = getOrCreateFolder_(rootFolder, yearMonth);

  const ext = getExtensionFromMimeType_(imageBlob.getContentType());
  const baseFileName = buildReceiptFileName_(receipt.date, receipt.vendor, receipt.totalAmount, ext);
  const uniqueFileName = resolveUniqueFileName_(ymFolder, baseFileName);

  const blobToSave = imageBlob.copyBlob().setName(uniqueFileName);
  const file = ymFolder.createFile(blobToSave);

  return {
    id: file.getId(),
    name: file.getName(),
    url: file.getUrl(),
    folderPath: parentName + '/' + yearMonth
  };
}

/**
 * レシートファイル名（YYYYMMDD_支払先_金額円.ext）を生成します。
 * @param {string} dateStr YYYY/MM/DD
 * @param {string} vendor 支払先
 * @param {number} amount 金額
 * @param {string} ext 拡張子（例：.jpg）
 * @return {string}
 */
function buildReceiptFileName_(dateStr, vendor, amount, ext) {
  const yyyymmdd = String(dateStr || '').replace(/\D/g, '').slice(0, 8) || '00000000';
  const safeVendor = sanitizeFileNamePart_(vendor, 30) || '支払先不明';
  const safeAmount = Math.max(0, Math.round(Number(amount) || 0));
  const safeExt = ext || '.jpg';
  return yyyymmdd + '_' + safeVendor + '_' + safeAmount + '円' + safeExt;
}

/**
 * ファイル名に利用できない禁止文字を除去・正規化します。
 * @param {string} text
 * @param {number} maxLength
 * @return {string}
 */
function sanitizeFileNamePart_(text, maxLength) {
  const cleaned = String(text || '')
    .replace(/[\\\/:\*\?"<>\|]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/\s+/g, '_')
    .replace(/^[\._]+|[\._]+$/g, '');
  if (!maxLength || cleaned.length <= maxLength) {
    return cleaned;
  }
  return cleaned.slice(0, maxLength).replace(/[\._]+$/g, '');
}

/**
 * 同一フォルダ内に同名ファイルが存在する場合、末尾に _2, _3 ... を付与して一意化します。
 * @param {GoogleAppsScript.Drive.Folder} folder
 * @param {string} fileName
 * @return {string}
 */
function resolveUniqueFileName_(folder, fileName) {
  if (!folder.getFilesByName(fileName).hasNext()) {
    return fileName;
  }

  const dotIdx = fileName.lastIndexOf('.');
  const stem = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
  const ext = dotIdx > 0 ? fileName.slice(dotIdx) : '';

  for (let seq = 2; seq <= 99; seq++) {
    const candidate = stem + '_' + seq + ext;
    if (!folder.getFilesByName(candidate).hasNext()) {
      return candidate;
    }
  }

  const stamp = Utilities.formatDate(new Date(), APP_CONFIG.TIMEZONE, 'HHmmss');
  return stem + '_' + stamp + ext;
}

/**
 * 指定親フォルダ配下から名前一致のフォルダを取得し、無ければ新規作成します。
 * @param {GoogleAppsScript.Drive.Folder} parentFolder
 * @param {string} folderName
 * @return {GoogleAppsScript.Drive.Folder}
 */
function getOrCreateFolder_(parentFolder, folderName) {
  const iterator = parentFolder.getFoldersByName(folderName);
  if (iterator.hasNext()) {
    return iterator.next();
  }
  return parentFolder.createFolder(folderName);
}

/**
 * YYYY/MM/DD から YYYY-MM を抽出します。
 * @param {string} dateStr
 * @return {string}
 */
function extractYearMonth_(dateStr) {
  const match = String(dateStr || '').match(/^(\d{4})[\/\-](\d{2})/);
  if (match) {
    return match[1] + '-' + match[2];
  }
  return Utilities.formatDate(new Date(), APP_CONFIG.TIMEZONE, 'yyyy-MM');
}

/**
 * MIMEタイプから適切な画像拡張子を返します。
 * @param {string} mimeType
 * @return {string}
 */
function getExtensionFromMimeType_(mimeType) {
  const lower = String(mimeType || '').toLowerCase();
  if (lower.indexOf('png') !== -1) {
    return '.png';
  }
  if (lower.indexOf('webp') !== -1) {
    return '.webp';
  }
  if (lower.indexOf('gif') !== -1) {
    return '.gif';
  }
  return '.jpg';
}

// ============================================================================
// 8. スプレッドシート「家計簿」への自動記帳（単一・複数行一括追記）
// ============================================================================

/**
 * スクリプトロックを取得し、「家計簿」シートの最終行へカテゴリ数分（1〜N行）を一括追記します。
 * @param {Date} recordedAt 記帳日時
 * @param {Object} receipt 正規化済みレシートデータ
 * @param {string} imageUrl Googleドライブのレシート画像URL
 * @param {string} status ステータス文字列
 * @return {number[]} 書き込んだ行番号の配列
 */
function appendReceiptToLedger_(recordedAt, receipt, imageUrl, status) {
  const lock = LockService.getScriptLock();
  lock.waitLock(APP_CONFIG.LOCK_TIMEOUT_MS);

  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName(APP_CONFIG.SHEETS.LEDGER);
    if (!sheet) {
      setupLedgerSheet_(ss);
      sheet = ss.getSheetByName(APP_CONFIG.SHEETS.LEDGER);
    }

    const formattedRecordedAt = Utilities.formatDate(
      recordedAt,
      APP_CONFIG.TIMEZONE,
      'yyyy/MM/dd HH:mm:ss'
    );

    const paymentMethod = receipt.paymentMethod || APP_CONFIG.PAYMENT_METHODS.UNKNOWN;
    const items = Array.isArray(receipt.items) && receipt.items.length > 0 ? receipt.items : [];

    const rowsToWrite = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      rowsToWrite.push([
        formattedRecordedAt,                         // A: 記帳日時
        receipt.date,                                // B: 利用日
        escapeSpreadsheetFormula_(it.expenseType),   // C: 区分（固定費 / 変動費）
        escapeSpreadsheetFormula_(it.category),      // D: 項目
        escapeSpreadsheetFormula_(receipt.vendor),   // E: 支払先（店名）
        it.amount,                                   // F: 金額（税込）
        escapeSpreadsheetFormula_(paymentMethod),    // G: 支払い方法
        escapeSpreadsheetFormula_(it.memo),          // H: 品目メモ（内訳）
        escapeSpreadsheetFormula_(imageUrl),         // I: レシート画像リンク
        escapeSpreadsheetFormula_(status)            // J: ステータス
      ]);
    }

    const startRow = sheet.getLastRow() + 1;
    const targetRange = sheet.getRange(startRow, 1, rowsToWrite.length, 10);
    targetRange.setValues(rowsToWrite);

    const writtenRowNumbers = [];
    for (let i = 0; i < rowsToWrite.length; i++) {
      const rowNum = startRow + i;
      writtenRowNumbers.push(rowNum);
      const rowRange = sheet.getRange(rowNum, 1, 1, 10);

      sheet.getRange(rowNum, 6).setNumberFormat('#,##0').setHorizontalAlignment('right');
      if (rowNum % 2 === 1) {
        rowRange.setBackground('#F8FAFC');
      }
      if (paymentMethod === APP_CONFIG.PAYMENT_METHODS.UNKNOWN) {
        sheet.getRange(rowNum, 7).setBackground('#FEF3C7').setFontColor('#92400E');
      }
      if (receipt.needsReview || String(status).indexOf('重複疑い') !== -1) {
        sheet.getRange(rowNum, 10).setBackground('#FEF3C7').setFontColor('#92400E').setFontWeight('bold');
      } else {
        sheet.getRange(rowNum, 10).setBackground('#DCFCE7').setFontColor('#166534');
      }
    }

    SpreadsheetApp.flush();
    return writtenRowNumbers;
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// 9. ユーティリティ関数
// ============================================================================

/**
 * スプレッドシート数式インジェクション対策として、
 * 先頭（または先頭空白直後）が =, +, -, @, タブ, 改行 の文字列にシングルクォートを付与します。
 * @param {*} value
 * @return {string}
 */
function escapeSpreadsheetFormula_(value) {
  const str = String(value === null || value === undefined ? '' : value);
  if (!str) {
    return '';
  }
  if (/^[\t\r\n ]*[=+\-@]/.test(str) || /^[\t\r]/.test(str)) {
    return "'" + str;
  }
  return str;
}

/**
 * JSON形式のWebアプリ応答を作成します。
 * @param {Object} obj
 * @return {GoogleAppsScript.Content.TextOutput}
 */
function createJsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

/**
 * Dateオブジェクトを YYYY/MM/DD 形式でフォーマットします。
 * @param {Date} date
 * @return {string}
 */
function formatDateYmdSlash_(date) {
  return Utilities.formatDate(date, APP_CONFIG.TIMEZONE, 'yyyy/MM/dd');
}

/**
 * 数値を3桁カンマ区切り文字列へ変換します。
 * @param {number} amount
 * @return {string}
 */
function formatCurrencyYen_(amount) {
  const num = Math.round(Number(amount) || 0);
  return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * 2桁ゼロ埋め。
 * @param {number} n
 * @return {string}
 */
function pad2_(n) {
  return n < 10 ? '0' + n : String(n);
}

/**
 * UIコンテキストが利用可能な場合のみアラートを表示します。
 * @param {string} title
 * @param {string} message
 */
function showAlertIfUiAvailable_(title, message) {
  try {
    const ui = SpreadsheetApp.getUi();
    ui.alert(title, message, ui.ButtonSet.OK);
  } catch (err) {
    console.log('[' + title + '] ' + message);
  }
}
