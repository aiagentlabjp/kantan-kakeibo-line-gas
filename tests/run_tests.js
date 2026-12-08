/**
 * かんたん家計簿アプリ 厳格ストレステスト＆単体・結合テストスイート
 * Version          : 1.0.0
 * Last Revised     : 2026-12-08
 * Revision History :
 *   - v1.0.0 (2026-12-08) : 初版作成（3シート自動生成、単一/複数カテゴリ分解＆税・割引按分整合、外食費ON/OFF、分解レシート対応2段階重複照合、非レシート・和暦・末尾ハイフン・インジェクション防御・LINE通知3モード・秘密情報ゼロ監査）
 *
 * Code.gs をサンドボックス（vm）上で実行し、GAS標準サービスをモック化して
 * 全機能・異常系・境界値・インジェクション防衛・セキュリティ監査を自動検証します。
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT_DIR = path.join(__dirname, '..');
const CODE_PATH = path.join(ROOT_DIR, 'Code.gs');
const MANIFEST_PATH = path.join(ROOT_DIR, 'appsscript.json');
const README_PATH = path.join(ROOT_DIR, 'README.md');
const MANUAL_PATH = path.join(ROOT_DIR, '導入セットアップマニュアル.md');

const codeSource = fs.readFileSync(CODE_PATH, 'utf8');

// ============================================================================
// GAS 環境モックファクトリ
// ============================================================================
function createGasSandbox(overrides = {}) {
  const state = {
    scriptProps: { ...(overrides.scriptProps || {}) },
    cache: {},
    cacheTtl: {},
    sheets: {},
    activeSheetName: null,
    driveFolders: {
      __root__: { name: 'My Drive', folders: {}, files: {} }
    },
    driveCreateFileCount: 0,
    fetchCalls: [],
    replies: [],
    loadingCalls: [],
    alerts: [],
    sleeps: [],
    lockAcquired: 0,
    lockReleased: 0,
    flushed: 0
  };

  function makeSheet(name) {
    const grid = [];
    const validations = {};
    let filterObj = null;

    function ensureCell(r, c) {
      while (grid.length <= r) grid.push([]);
      while (grid[r].length <= c) grid[r].push('');
    }

    function makeRange(row, col, numRows = 1, numCols = 1) {
      const rangeApi = {
        merge() { return rangeApi; },
        setValue(val) {
          ensureCell(row - 1, col - 1);
          grid[row - 1][col - 1] = val;
          return rangeApi;
        },
        setValues(vals) {
          for (let r = 0; r < vals.length; r++) {
            for (let c = 0; c < vals[r].length; c++) {
              ensureCell(row - 1 + r, col - 1 + c);
              grid[row - 1 + r][col - 1 + c] = vals[r][c];
            }
          }
          return rangeApi;
        },
        getValues() {
          const out = [];
          for (let r = 0; r < numRows; r++) {
            const rowArr = [];
            for (let c = 0; c < numCols; c++) {
              ensureCell(row - 1 + r, col - 1 + c);
              rowArr.push(grid[row - 1 + r][col - 1 + c]);
            }
            out.push(rowArr);
          }
          return out;
        },
        getDisplayValues() {
          return rangeApi.getValues().map((r) =>
            r.map((v) => {
              const s = String(v === undefined || v === null ? '' : v);
              return s.startsWith("'") ? s.slice(1) : s;
            })
          );
        },
        setBackground() { return rangeApi; },
        setFontColor() { return rangeApi; },
        setFontWeight() { return rangeApi; },
        setFontSize() { return rangeApi; },
        setVerticalAlignment() { return rangeApi; },
        setHorizontalAlignment() { return rangeApi; },
        setWrap() { return rangeApi; },
        setBorder() { return rangeApi; },
        setNumberFormat() { return rangeApi; },
        setDataValidation(rule) {
          validations[`${row}:${col}`] = rule;
          return rangeApi;
        },
        getDataValidation() {
          return validations[`${row}:${col}`] || null;
        },
        createFilter() {
          filterObj = {
            active: true,
            remove() {
              filterObj = null;
            }
          };
          return filterObj;
        }
      };
      return rangeApi;
    }

    function parseA1(a1) {
      const m = a1.match(/^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/);
      if (!m) throw new Error('Invalid A1: ' + a1);
      const col1 = m[1].charCodeAt(0) - 64;
      const row1 = parseInt(m[2], 10);
      const col2 = m[3] ? m[3].charCodeAt(0) - 64 : col1;
      const row2 = m[4] ? parseInt(m[4], 10) : row1;
      return [row1, col1, row2 - row1 + 1, col2 - col1 + 1];
    }

    return {
      _grid: grid,
      _validations: validations,
      getName() { return name; },
      clear() { grid.length = 0; },
      getLastRow() {
        for (let r = grid.length - 1; r >= 0; r--) {
          if (grid[r].some((v) => v !== '' && v !== null && v !== undefined)) {
            return r + 1;
          }
        }
        return 0;
      },
      getLastColumn() {
        let maxC = 0;
        for (const row of grid) {
          for (let c = row.length - 1; c >= 0; c--) {
            if (row[c] !== '' && row[c] !== null && row[c] !== undefined) {
              maxC = Math.max(maxC, c + 1);
              break;
            }
          }
        }
        return maxC;
      },
      getMaxRows() { return Math.max(grid.length, 100); },
      getRange(a, b, c, d) {
        if (typeof a === 'string') {
          const [r, col, nr, nc] = parseA1(a);
          return makeRange(r, col, nr, nc);
        }
        return makeRange(a, b, c || 1, d || 1);
      },
      getDataRange() {
        const lr = this.getLastRow() || 1;
        const lc = this.getLastColumn() || 1;
        return makeRange(1, 1, lr, lc);
      },
      setRowHeight() {},
      setColumnWidth() {},
      setFrozenRows() {},
      getFilter() { return filterObj; }
    };
  }

  function makeFolder(node) {
    return {
      getName() { return node.name; },
      getFoldersByName(name) {
        const found = node.folders[name] ? [makeFolder(node.folders[name])] : [];
        let idx = 0;
        return {
          hasNext: () => idx < found.length,
          next: () => found[idx++]
        };
      },
      createFolder(name) {
        node.folders[name] = { name, folders: {}, files: {} };
        return makeFolder(node.folders[name]);
      },
      getFilesByName(name) {
        const found = node.files[name] ? [node.files[name]] : [];
        let idx = 0;
        return {
          hasNext: () => idx < found.length,
          next: () => found[idx++]
        };
      },
      createFile(blob) {
        const fileName = blob.getName();
        if (/[\\\/:\*\?"<>\|]/.test(fileName) || /[\r\n\t\x00-\x1f]/.test(fileName)) {
          throw new Error('Unsafe file name detected: ' + JSON.stringify(fileName));
        }
        state.driveCreateFileCount++;
        const fileId = 'file_' + state.driveCreateFileCount + '_' + Date.now();
        const fileObj = {
          getId: () => fileId,
          getName: () => fileName,
          getUrl: () => 'https://drive.google.com/file/d/' + fileId + '/view'
        };
        node.files[fileName] = fileObj;
        return fileObj;
      }
    };
  }

  function makeBlob(bytes, contentType = 'application/octet-stream', name = 'unnamed') {
    let _type = contentType;
    let _name = name;
    const _buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes, 'utf8');
    return {
      getBytes: () => Array.from(_buf),
      getContentType: () => _type,
      setContentType: (t) => { _type = t; },
      getName: () => _name,
      setName(n) { _name = n; return this; },
      copyBlob: () => makeBlob(Buffer.from(_buf), _type, _name)
    };
  }

  state.sheets['シート1'] = makeSheet('シート1');

  const spreadsheetObj = {
    getSheetByName: (name) => state.sheets[name] || null,
    insertSheet: (name) => {
      state.sheets[name] = makeSheet(name);
      return state.sheets[name];
    },
    getSheets: () => Object.values(state.sheets),
    deleteSheet: (sheet) => { delete state.sheets[sheet.getName()]; },
    setActiveSheet: (sheet) => { state.activeSheetName = sheet.getName(); }
  };

  const sandbox = {
    console: overrides.silentConsole
      ? { log() {}, warn() {}, error() {} }
      : console,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    parseInt,
    parseFloat,
    isFinite,
    encodeURIComponent,

    SpreadsheetApp: {
      BorderStyle: { SOLID: 'SOLID' },
      getActiveSpreadsheet: () => spreadsheetObj,
      flush: () => { state.flushed++; },
      newDataValidation: () => {
        const rule = { values: [], allowInvalid: true };
        return {
          requireValueInList(vals) {
            rule.values = Array.isArray(vals) ? vals.slice() : [];
            return this;
          },
          setAllowInvalid(flag) {
            rule.allowInvalid = !!flag;
            return this;
          },
          build() {
            return rule;
          }
        };
      },
      getUi: () => ({
        ButtonSet: { OK: 'OK' },
        createMenu: (title) => {
          const menu = {
            title,
            items: [],
            addItem(label, fn) { this.items.push({ label, fn }); return this; },
            addSeparator() { return this; },
            addToUi() { state.lastMenu = menu; }
          };
          return menu;
        },
        alert: (title, msg) => { state.alerts.push({ title, msg }); }
      })
    },

    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (Object.prototype.hasOwnProperty.call(state.scriptProps, k) ? state.scriptProps[k] : null),
        setProperty: (k, v) => { state.scriptProps[k] = String(v); }
      })
    },

    CacheService: {
      getScriptCache: () => ({
        get: (k) => state.cache[k] || null,
        put: (k, v, ttl) => {
          state.cache[k] = v;
          state.cacheTtl[k] = ttl;
        },
        remove: (k) => {
          delete state.cache[k];
        }
      })
    },

    LockService: {
      getScriptLock: () => ({
        waitLock: () => { state.lockAcquired++; },
        releaseLock: () => { state.lockReleased++; }
      })
    },

    DriveApp: {
      getRootFolder: () => makeFolder(state.driveFolders.__root__)
    },

    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (text) => ({
        _text: text,
        _mime: 'text/plain',
        setMimeType(m) { this._mime = m; return this; },
        getContent() { return this._text; }
      })
    },

    Utilities: {
      base64Encode: (bytes) => Buffer.from(bytes).toString('base64'),
      newBlob: (data, contentType, name) => makeBlob(data, contentType, name),
      sleep: (ms) => { state.sleeps.push(ms); },
      formatDate: (date, tz, pattern) => {
        const jst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
        const yyyy = String(jst.getUTCFullYear());
        const MM = String(jst.getUTCMonth() + 1).padStart(2, '0');
        const dd = String(jst.getUTCDate()).padStart(2, '0');
        const HH = String(jst.getUTCHours()).padStart(2, '0');
        const mm = String(jst.getUTCMinutes()).padStart(2, '0');
        const ss = String(jst.getUTCSeconds()).padStart(2, '0');
        return pattern
          .replace('yyyy', yyyy)
          .replace('MM', MM)
          .replace('dd', dd)
          .replace('HH', HH)
          .replace('mm', mm)
          .replace('ss', ss);
      }
    },

    UrlFetchApp: {
      fetch: (url, options = {}) => {
        state.fetchCalls.push({ url, options });
        if (overrides.onFetch) {
          return overrides.onFetch(url, options, state, makeBlob);
        }
        throw new Error('Unhandled UrlFetchApp.fetch: ' + url);
      }
    }
  };

  vm.createContext(sandbox);
  vm.runInContext(codeSource, sandbox, { filename: 'Code.gs' });
  return { sandbox, state };
}

function makeHttpResponse(code, bodyObjOrStr, blobMaker) {
  const text = typeof bodyObjOrStr === 'string' ? bodyObjOrStr : JSON.stringify(bodyObjOrStr);
  return {
    getResponseCode: () => code,
    getContentText: () => text,
    getBlob: () => (blobMaker ? blobMaker() : null)
  };
}

function makeStandardFetchHandler(geminiResolver) {
  let geminiCallCount = 0;
  return (url, options, state, makeBlob) => {
    if (url.includes('api-data.line.me')) {
      return makeHttpResponse(200, '', () => makeBlob(Buffer.from('FAKE_JPEG_DATA'), 'image/jpeg', 'receipt.jpg'));
    }
    if (url.includes('api.line.me/v2/bot/chat/loading/start')) {
      state.loadingCalls.push(JSON.parse(options.payload));
      return makeHttpResponse(202, {});
    }
    if (url.includes('api.line.me/v2/bot/message/reply')) {
      const payload = JSON.parse(options.payload);
      state.replies.push(payload);
      return makeHttpResponse(200, {});
    }
    if (url.includes('generativelanguage.googleapis.com')) {
      geminiCallCount++;
      const reqBody = JSON.parse(options.payload);
      return geminiResolver(geminiCallCount, reqBody, url, options);
    }
    throw new Error('Unexpected URL: ' + url);
  };
}

function makeImageWebhookEvent(msgId, userId = 'U_TEST_001', replyToken = 'rt_1') {
  return {
    postData: {
      contents: JSON.stringify({
        events: [
          {
            type: 'message',
            replyToken,
            webhookEventId: 'evt_' + msgId,
            deliveryContext: { isRedelivery: false },
            source: { type: 'user', userId },
            message: { id: msgId, type: 'image' }
          }
        ]
      })
    }
  };
}

function makeTextWebhookEvent(msgId, text, userId = 'U_TEST_001', replyToken = 'rt_txt') {
  return {
    postData: {
      contents: JSON.stringify({
        events: [
          {
            type: 'message',
            replyToken,
            webhookEventId: 'evt_' + msgId,
            deliveryContext: { isRedelivery: false },
            source: { type: 'user', userId },
            message: { id: msgId, type: 'text', text }
          }
        ]
      })
    }
  };
}

function geminiJsonResponse(obj, withThought = true) {
  const parts = [];
  if (withThought) {
    parts.push({ thought: true, text: 'レシート内容を精査中...' });
  }
  parts.push({ text: JSON.stringify(obj) });
  return makeHttpResponse(200, {
    candidates: [{ content: { parts } }]
  });
}

// ============================================================================
// テストランナー
// ============================================================================
const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

// ----------------------------------------------------------------------------
// 0. 初回セットアップ（3シート自動生成・メニュー・月次サマリー数式・設定安全移行）
// ----------------------------------------------------------------------------
test('(0. セットアップ) 3シート自動生成・10列家計簿ヘッダー・月次サマリーSUMIFS数式・秘密情報安全移行', () => {
  const { sandbox, state } = createGasSandbox({ silentConsole: true });
  sandbox.onOpen();
  assert.strictEqual(state.lastMenu.title, '📒 かんたん家計簿');

  sandbox.setupSpreadsheet();
  assert.ok(state.sheets['設定'], '設定シートが生成されること');
  assert.ok(state.sheets['家計簿'], '家計簿シートが生成されること');
  assert.ok(state.sheets['月次サマリー'], '月次サマリーシートが生成されること');
  assert.strictEqual(state.sheets['シート1'], undefined, '空のデフォルトシート1が削除されること');

  // 家計簿シート10列ヘッダー検証
  const ledgerHeaders = state.sheets['家計簿']._grid[0];
  assert.deepStrictEqual(ledgerHeaders, [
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
  ]);

  // 設定シート初期値確認
  const settings = sandbox.getAppSettings_();
  assert.strictEqual(settings.aiModel, 'gemini-3.8-flash');
  assert.strictEqual(settings.rootFolderName, 'かんたん家計簿_レシート保管');
  assert.strictEqual(settings.separateDiningOut, false);
  assert.strictEqual(settings.lineNotifyMode, '毎回通知する');
  assert.strictEqual(settings.duplicateCheckMode, '重複時はブロック（記帳せず警告通知・推奨）');

  // 月次サマリーシートの数式構造確認（SUMIFS / COUNTIFS / TEXT($B$4) ガード）
  const summaryGrid = state.sheets['月次サマリー']._grid;
  const b4Month = summaryGrid[3][1];
  assert.match(b4Month, /^\d{4}\/\d{2}$/, 'B4に初期年月 YYYY/MM が設定されること');
  assert.ok(summaryGrid[6][1].includes('SUMIFS') && summaryGrid[6][1].includes('"固定費"'), '固定費SUMIFSがあること');
  assert.ok(summaryGrid[7][1].includes('SUMIFS') && summaryGrid[7][1].includes('"変動費"'), '変動費SUMIFSがあること');
  assert.strictEqual(summaryGrid[8][1], '=B7+B8', '支出総合計数式があること');
  // 全11項目が並んでいること（12行目〜22行目）
  const catNamesInSummary = summaryGrid.slice(11, 22).map((r) => r[1]);
  assert.strictEqual(catNamesInSummary.length, 11);
  assert.ok(catNamesInSummary.includes('食費') && catNamesInSummary.includes('外食費') && catNamesInSummary.includes('特別費'));

  // 秘密情報のスクリプトプロパティ安全移行＆マスク検証
  sandbox.updateSettingCellByLabel_('Gemini APIキー', 'TEST_GEMINI_KEY_XYZ');
  sandbox.updateSettingCellByLabel_('LINE チャネルアクセストークン', 'TEST_LINE_TOKEN_XYZ');
  sandbox.migrateSecretsToScriptProperties();
  assert.strictEqual(state.scriptProps.GEMINI_API_KEY, 'TEST_GEMINI_KEY_XYZ');
  assert.strictEqual(state.scriptProps.LINE_CHANNEL_ACCESS_TOKEN, 'TEST_LINE_TOKEN_XYZ');
  const mapAfter = sandbox.readSettingsSheetMap_();
  assert.strictEqual(mapAfter['Gemini APIキー'], '***（スクリプトプロパティに安全移行済）***');
});

// ----------------------------------------------------------------------------
// ① 単一カテゴリレシートの正常記帳（固定費・変動費＋支払い方法6区分）
// ----------------------------------------------------------------------------
test('(① 単一カテゴリ) 正常記帳・固定費/変動費自動マッピング・Drive保存・LINE通知', () => {
  const geminiResponses = [
    {
      isReceipt: true,
      date: '2026/12/05',
      vendor: '中部電力ミライズ',
      totalAmount: 9850,
      paymentMethod: '銀行振込',
      receiptIdentifier: '12:00 / 請求No:202612',
      items: [{ category: '水道光熱費', amount: 9850, memo: '11月分電気料金' }]
    },
    {
      isReceipt: true,
      date: '2026/12/06',
      vendor: 'ファミリーマート 東郷店',
      totalAmount: 480,
      paymentMethod: 'QR決済',
      receiptIdentifier: '08:15 / 受付No:18',
      items: [{ category: '食費', amount: 480, memo: 'おにぎり・お茶' }]
    }
  ];

  const { sandbox, state } = createGasSandbox({
    silentConsole: true,
    scriptProps: {
      GEMINI_API_KEY: 'KEY_DUMMY',
      LINE_CHANNEL_ACCESS_TOKEN: 'TOK_DUMMY'
    },
    onFetch: makeStandardFetchHandler((callIdx, reqBody) => {
      assert.strictEqual(reqBody.generationConfig.maxOutputTokens, 3072);
      return geminiJsonResponse(geminiResponses[callIdx - 1]);
    })
  });

  sandbox.setupSpreadsheet();
  sandbox.doPost(makeImageWebhookEvent('m_single_1'));
  sandbox.doPost(makeImageWebhookEvent('m_single_2'));

  const ledger = state.sheets['家計簿']._grid;
  assert.strictEqual(ledger.length, 3, 'ヘッダー＋2行が記帳されること');

  // 1件目：固定費・水道光熱費・銀行振込
  assert.strictEqual(ledger[1][1], '2026/12/05');
  assert.strictEqual(ledger[1][2], '固定費');
  assert.strictEqual(ledger[1][3], '水道光熱費');
  assert.strictEqual(ledger[1][4], '中部電力ミライズ');
  assert.strictEqual(ledger[1][5], 9850);
  assert.strictEqual(ledger[1][6], '銀行振込');
  assert.ok(ledger[1][7].includes('11月分電気料金') && ledger[1][7].includes('12:00'));
  assert.strictEqual(ledger[1][9], 'AI自動記帳済');

  // 2件目：変動費・食費・QR決済
  assert.strictEqual(ledger[2][2], '変動費');
  assert.strictEqual(ledger[2][3], '食費');
  assert.strictEqual(ledger[2][5], 480);
  assert.strictEqual(ledger[2][6], 'QR決済');

  // Driveフォルダ構造確認
  const root = state.driveFolders.__root__.folders['かんたん家計簿_レシート保管'];
  assert.ok(root && root.folders['2026-12'], '親フォルダ/2026-12 が作成されること');
  assert.strictEqual(state.driveCreateFileCount, 2);

  // LINE完了通知フォーマット確認
  const reply1 = state.replies[0].messages[0].text;
  assert.ok(reply1.includes('✅ 家計簿への記帳が完了しました！'));
  assert.ok(reply1.includes('【固定費】水道光熱費'));
  assert.ok(reply1.includes('¥9,850'));
});

// ----------------------------------------------------------------------------
// ② 複数カテゴリ混在レシートの分解・同一カテゴリ合算・割引/外税按分整合
// ----------------------------------------------------------------------------
test('(② 複数カテゴリ混在) 食費＋日用品費＋娯楽費の自動分解・同一カテゴリ合算・複数行記帳＆LINE内訳通知', () => {
  const { sandbox, state } = createGasSandbox({
    silentConsole: true,
    scriptProps: {
      GEMINI_API_KEY: 'KEY_DUMMY',
      LINE_CHANNEL_ACCESS_TOKEN: 'TOK_DUMMY'
    },
    onFetch: makeStandardFetchHandler(() =>
      geminiJsonResponse({
        isReceipt: true,
        date: '2026/12/07',
        vendor: 'イオン 三好店',
        totalAmount: 2480,
        paymentMethod: 'クレジットカード',
        receiptIdentifier: '14:22:10 / 受付No:105',
        // 同一カテゴリ（食費）がAIから2要素に分かれて返ってきたケースも自動合算されるか検証
        items: [
          { category: '食費', amount: 900, memo: '牛乳・卵' },
          { category: '日用品費', amount: 680, memo: '食器用洗剤・ティッシュ' },
          { category: '食費', amount: 500, memo: '鶏むね肉' },
          { category: '娯楽費・美容費・医療費', amount: 400, memo: 'リップクリーム' }
        ]
      })
    )
  });

  sandbox.setupSpreadsheet();
  sandbox.doPost(makeImageWebhookEvent('m_multi_1'));

  const ledger = state.sheets['家計簿']._grid;
  assert.strictEqual(ledger.length, 4, 'ヘッダー＋3カテゴリ分の3行が記帳されること');

  // 1行目：食費（900+500=1400 に自動合算）
  assert.strictEqual(ledger[1][2], '変動費');
  assert.strictEqual(ledger[1][3], '食費');
  assert.strictEqual(ledger[1][5], 1400);
  assert.ok(ledger[1][7].includes('牛乳・卵・鶏むね肉') && ledger[1][7].includes('14:22'));

  // 2行目：日用品費（680）
  assert.strictEqual(ledger[2][3], '日用品費');
  assert.strictEqual(ledger[2][5], 680);

  // 3行目：娯楽費・美容費・医療費（400）
  assert.strictEqual(ledger[3][3], '娯楽費・美容費・医療費');
  assert.strictEqual(ledger[3][5], 400);

  // 3行すべて同じレシート画像URLを共有し、Driveファイルは1枚のみ保存
  assert.strictEqual(state.driveCreateFileCount, 1);
  assert.strictEqual(ledger[1][8], ledger[2][8]);
  assert.strictEqual(ledger[2][8], ledger[3][8]);

  // 合計金額の完全一致
  const sum = ledger[1][5] + ledger[2][5] + ledger[3][5];
  assert.strictEqual(sum, 2480);

  // LINE完了通知に項目別内訳が表示されること
  const replyText = state.replies[0].messages[0].text;
  assert.ok(replyText.includes('3項目に自動分解'));
  assert.ok(replyText.includes('📋 項目別の内訳：'));
  assert.ok(replyText.includes('・【変動費】食費：¥1,400（牛乳・卵・鶏むね肉）'));
  assert.ok(replyText.includes('・【変動費】日用品費：¥680（食器用洗剤・ティッシュ）'));
  assert.ok(replyText.includes('・【変動費】娯楽費・美容費・医療費：¥400（リップクリーム）'));
});

test('(② 端数・外税・割引按分整合) 明細合計とレシート支払合計にズレがあっても1円も矛盾せず按分一致すること', () => {
  const { sandbox } = createGasSandbox({ silentConsole: true });

  // ケース1：本体価格合計 1000円（食費600 + 日用品300 + 医療100）だが、税込＋クーポン割引で支払合計 1033円
  const r1 = sandbox.normalizeAndReconcileItems_(
    [
      { category: '食費', amount: 600, memo: '野菜' },
      { category: '日用品費', amount: 300, memo: '洗剤' },
      { category: '娯楽費・美容費・医療費', amount: 100, memo: '絆創膏' }
    ],
    1033,
    false,
    '11:05'
  );
  assert.strictEqual(r1.wasReconciled, true);
  assert.strictEqual(r1.totalAmount, 1033);
  const sum1 = r1.items.reduce((acc, it) => acc + it.amount, 0);
  assert.strictEqual(sum1, 1033, '3カテゴリの按分後合計がレシート総額1033円と厳密一致');
  assert.strictEqual(r1.needsReview, false, '通常の税・小額割引範囲の按分では不要な要確認フラグを立てない');

  // ケース2：3等分端数（100円を3カテゴリで按分 → 34 + 33 + 33 = 100）
  const r2 = sandbox.normalizeAndReconcileItems_(
    [
      { category: '食費', amount: 100, memo: 'A' },
      { category: '日用品費', amount: 100, memo: 'B' },
      { category: '交通費・交際費', amount: 100, memo: 'C' }
    ],
    100,
    false,
    ''
  );
  assert.strictEqual(r2.items.reduce((a, b) => a + b.amount, 0), 100);
  assert.strictEqual(r2.needsReview, true, '大幅乖離（67%差）は要確認フラグが立つこと');
});

// ----------------------------------------------------------------------------
// ③ 「外食費を分離する」ON / OFF 切り替えテスト
// ----------------------------------------------------------------------------
test('(③ 外食費ON/OFF) OFF時は外食・カフェが「食費」へ統合、ON時は「外食費」として独立分類されること', () => {
  const capturedEnums = [];
  const { sandbox, state } = createGasSandbox({
    silentConsole: true,
    scriptProps: {
      GEMINI_API_KEY: 'KEY_DUMMY',
      LINE_CHANNEL_ACCESS_TOKEN: 'TOK_DUMMY'
    },
    onFetch: makeStandardFetchHandler((callIdx, reqBody) => {
      const catEnum = reqBody.generationConfig.responseSchema.properties.items.items.properties.category.enum;
      capturedEnums.push(catEnum.slice());
      // OFF時にもあえてAIが「外食費」を返してきた意地悪ケースで防御力を検証！
      return geminiJsonResponse({
        isReceipt: true,
        date: '2026/12/08',
        vendor: 'コメダ珈琲店 東郷店',
        totalAmount: 1120,
        paymentMethod: '電子マネー',
        receiptIdentifier: callIdx === 1 ? '09:30 / No:11' : '15:10 / No:44',
        items: [{ category: '外食費', amount: 1120, memo: 'モーニング・ブレンドコーヒー' }]
      });
    })
  });

  sandbox.setupSpreadsheet();

  // 1回目：デフォルト OFF 状態で送信
  assert.strictEqual(sandbox.getAppSettings_().separateDiningOut, false);
  sandbox.doPost(makeImageWebhookEvent('m_dining_off'));

  // 2回目：設定シートで「外食費を分離する」を ON に切替えて送信
  sandbox.updateSettingCellByLabel_('外食費を分離する', 'ON');
  assert.strictEqual(sandbox.getAppSettings_().separateDiningOut, true);
  sandbox.doPost(makeImageWebhookEvent('m_dining_on'));

  // Geminiへ送ったスキーマenumに「外食費」が含まれていない(OFF) / 含まれている(ON)
  assert.strictEqual(capturedEnums[0].includes('外食費'), false, 'OFF時はschema enumに外食費を含めない');
  assert.strictEqual(capturedEnums[1].includes('外食費'), true, 'ON時はschema enumに外食費を含める');

  const ledger = state.sheets['家計簿']._grid;
  assert.strictEqual(ledger.length, 3);
  assert.strictEqual(ledger[1][3], '食費', 'OFF時はAIが外食費を返しても自動で食費へ統合されること');
  assert.strictEqual(ledger[2][3], '外食費', 'ON時は外食費として独立記帳されること');
});

// ----------------------------------------------------------------------------
// ④ 分解記帳されたレシートに対する「同じ / NOT同じ」重複検知テスト
// ----------------------------------------------------------------------------
test('(④ 分解レシート重複検知) 同じレシート再送→親レシート合算でブロック / 時刻・番号違い→NOT同じで正常分解記帳', () => {
  const responses = [
    // 1枚目：スーパーで食費1400＋日用品600（計2000円、10:15 / 受付No:51）→ 2行記帳（2〜3行目）
    {
      isReceipt: true,
      date: '2026/12/08',
      vendor: 'マックスバリュ 東郷店',
      totalAmount: 2000,
      paymentMethod: 'クレジットカード',
      receiptIdentifier: '10:15:20 / 受付No:51',
      items: [
        { category: '食費', amount: 1400, memo: '豚肉・野菜' },
        { category: '日用品費', amount: 600, memo: 'ゴミ袋・ラップ' }
      ]
    },
    // 2枚目：1枚目と全く同じレシートを再送（内訳の揺らぎがあっても合計2000円・時刻10:15/No:51一致）→ ブロック！
    {
      isReceipt: true,
      date: '2026/12/08',
      vendor: 'マックスバリュ東郷店',
      totalAmount: 2000,
      paymentMethod: 'クレジットカード',
      receiptIdentifier: '10:15 / 受付No:0051',
      items: [
        { category: '食費', amount: 1400, memo: '豚肉・野菜' },
        { category: '日用品費', amount: 600, memo: 'ゴミ袋・ラップ' }
      ]
    },
    // 3枚目：同日・同店・同合計2000円だが夕方の別買い物（18:40 / 受付No:209）→ NOT_SAME で正常2行記帳！
    {
      isReceipt: true,
      date: '2026/12/08',
      vendor: 'マックスバリュ 東郷店',
      totalAmount: 2000,
      paymentMethod: 'QR決済',
      receiptIdentifier: '18:40 / 受付No:209',
      items: [
        { category: '食費', amount: 1200, memo: '刺身・豆腐' },
        { category: '日用品費', amount: 800, memo: '洗濯洗剤' }
      ]
    }
  ];

  const { sandbox, state } = createGasSandbox({
    silentConsole: true,
    scriptProps: {
      GEMINI_API_KEY: 'KEY_DUMMY',
      LINE_CHANNEL_ACCESS_TOKEN: 'TOK_DUMMY'
    },
    onFetch: makeStandardFetchHandler((callIdx) => geminiJsonResponse(responses[callIdx - 1]))
  });

  sandbox.setupSpreadsheet();

  // 1枚目：正常に2行記帳（2〜3行目）
  sandbox.doPost(makeImageWebhookEvent('m_dup_1'));
  assert.strictEqual(state.sheets['家計簿']._grid.length, 3);
  assert.strictEqual(state.driveCreateFileCount, 1);

  // 2枚目：同一レシート再送 → ブロックされて行数もファイル数も増えない！
  sandbox.doPost(makeImageWebhookEvent('m_dup_2'));
  assert.strictEqual(state.sheets['家計簿']._grid.length, 3, '重複ブロック時は行追加されないこと');
  assert.strictEqual(state.driveCreateFileCount, 1, '重複ブロック時はDrive保存もされないこと');
  const blockedReply = state.replies[1].messages[0].text;
  assert.ok(blockedReply.includes('同じレシート（重複）のため記帳をスキップ'));
  assert.ok(blockedReply.includes('【2〜3行目】'), '分解済み複数行の範囲が分かりやすく表示されること');

  // 3枚目：同日・同店・同合計2000円だが時刻/受付No違い → NOT_SAME で正常2行記帳（4〜5行目）
  sandbox.doPost(makeImageWebhookEvent('m_dup_3'));
  assert.strictEqual(state.sheets['家計簿']._grid.length, 5, 'NOT_SAMEは新規2行が記帳されること');
  assert.strictEqual(state.driveCreateFileCount, 2, 'NOT_SAMEはDriveにも2ファイル目が保存されること');
  assert.strictEqual(state.sheets['家計簿']._grid[3][5], 1200);
  assert.strictEqual(state.sheets['家計簿']._grid[4][5], 800);
});

test('(④ 重複疑い・重複許可メモ・警告付き記帳モード) 時刻なし手書きレシートと「重複許可」バイパス＆警告モード', () => {
  const sampleHandwritten = {
    isReceipt: true,
    date: '2026/12/08',
    vendor: '八百屋みどり',
    totalAmount: 1500,
    paymentMethod: '不明',
    receiptIdentifier: '',
    items: [
      { category: '食費', amount: 1000, memo: 'みかん・りんご' },
      { category: '日用品費', amount: 500, memo: 'エコバッグ' }
    ]
  };

  const { sandbox, state } = createGasSandbox({
    silentConsole: true,
    scriptProps: {
      GEMINI_API_KEY: 'KEY_DUMMY',
      LINE_CHANNEL_ACCESS_TOKEN: 'TOK_DUMMY'
    },
    onFetch: makeStandardFetchHandler(() => geminiJsonResponse(sampleHandwritten))
  });

  sandbox.setupSpreadsheet();

  // 1回目：初回記帳（2〜3行目）
  sandbox.doPost(makeImageWebhookEvent('m_hw_1'));
  assert.strictEqual(state.sheets['家計簿']._grid.length, 3);

  // 2回目：時刻・番号なし同額再送 → SUSPECTED_DUPLICATE でブロック
  sandbox.doPost(makeImageWebhookEvent('m_hw_2'));
  assert.strictEqual(state.sheets['家計簿']._grid.length, 3);

  // 3回目：直前に「現金 重複許可」一言メモ → 1回限りバイパス＆支払い方法「現金」優先反映！
  sandbox.doPost(makeTextWebhookEvent('m_txt_allow', '現金 重複許可'));
  sandbox.doPost(makeImageWebhookEvent('m_hw_3'));
  assert.strictEqual(state.sheets['家計簿']._grid.length, 5, '重複許可メモで強制登録されること');
  assert.strictEqual(state.sheets['家計簿']._grid[3][6], '現金', '一言メモの支払い方法が最優先適用されること');
  assert.strictEqual(state.sheets['家計簿']._grid[4][6], '現金');

  // 4回目：モードを「警告付きで記帳する（ステータス要確認）」へ変更して再送 → 警告ステータス付きで記帳
  sandbox.updateSettingCellByLabel_('重複レシート検知モード', '警告付きで記帳する（ステータス要確認）');
  sandbox.doPost(makeImageWebhookEvent('m_hw_4'));
  assert.strictEqual(state.sheets['家計簿']._grid.length, 7);
  assert.ok(state.sheets['家計簿']._grid[5][9].includes('⚠️ 重複疑い（2〜3行目と一致）'));
});

// ----------------------------------------------------------------------------
// ⑤ 非レシート除外・和暦・末尾ハイフン・インジェクション防御・通知3モード・503リトライ・秘密情報ゼロ監査
// ----------------------------------------------------------------------------
test('(⑤ 非レシート除外) isReceipt:false の場合は記帳もDrive保存もせず再撮影案内のみ返信', () => {
  const { sandbox, state } = createGasSandbox({
    silentConsole: true,
    scriptProps: {
      GEMINI_API_KEY: 'KEY_DUMMY',
      LINE_CHANNEL_ACCESS_TOKEN: 'TOK_DUMMY'
    },
    onFetch: makeStandardFetchHandler(() =>
      geminiJsonResponse({
        isReceipt: false,
        date: '',
        vendor: '',
        totalAmount: 0,
        paymentMethod: '不明',
        receiptIdentifier: '',
        items: []
      })
    )
  });

  sandbox.setupSpreadsheet();
  sandbox.doPost(makeImageWebhookEvent('m_non_receipt'));

  assert.strictEqual(state.sheets['家計簿']._grid.length, 1, 'ヘッダー行のみ（記帳ゼロ）');
  assert.strictEqual(state.driveCreateFileCount, 0, 'Drive保存ゼロ');
  assert.ok(state.replies[0].messages[0].text.includes('レシートとして認識できませんでした'));
});

test('(⑤ 和暦・末尾ハイフン・数式インジェクション・ファイル名サニタイズ) 境界値＆攻撃耐性テスト', () => {
  const { sandbox, state } = createGasSandbox({
    silentConsole: true,
    scriptProps: {
      GEMINI_API_KEY: 'KEY_DUMMY',
      LINE_CHANNEL_ACCESS_TOKEN: 'TOK_DUMMY'
    },
    onFetch: makeStandardFetchHandler(() =>
      geminiJsonResponse({
        isReceipt: true,
        date: '令和8年12月08日',
        vendor: '=HYPERLINK("http://evil")/A:B*?"<>|\n改行店',
        totalAmount: '¥1,280-',
        paymentMethod: 'Suica',
        receiptIdentifier: '12:34 / No:99',
        items: [{ category: '交通費・交際費', amount: '1,280円', memo: '+cmd|"/c calc"!A0' }]
      })
    )
  });

  // 単体境界値検証
  assert.strictEqual(sandbox.normalizeDateString_('R8.12.8'), '2026/12/08');
  assert.strictEqual(sandbox.normalizeDateString_('令和元年5月1日'), '2019/05/01');
  assert.strictEqual(sandbox.normalizeDateString_('H31.4.30'), '2019/04/30');
  assert.strictEqual(sandbox.normalizeDateString_('2026/02/31'), '', '非実在日付は空文字');
  assert.strictEqual(sandbox.normalizeAmount_('¥1,280-'), 1280);
  assert.strictEqual(sandbox.normalizeAmount_('１，５００円'), 1500);
  assert.strictEqual(sandbox.normalizeAmount_('-500'), 0);
  assert.strictEqual(sandbox.escapeSpreadsheetFormula_('=1+1'), "'=1+1");
  assert.strictEqual(sandbox.escapeSpreadsheetFormula_('  @SUM(A1)'), "'  @SUM(A1)");

  // 結合テスト：禁止文字店名＆数式インジェクションが安全処理されて保存・記帳されること
  sandbox.setupSpreadsheet();
  sandbox.doPost(makeImageWebhookEvent('m_edge_1'));

  const row = state.sheets['家計簿']._grid[1];
  assert.strictEqual(row[1], '2026/12/08', '和暦が西暦へ変換されること');
  assert.strictEqual(row[5], 1280, '末尾ハイフン付き金額が1280へ変換されること');
  assert.strictEqual(row[6], '電子マネー', 'Suicaが電子マネーへ正規化されること');
  assert.ok(row[4].startsWith("'="), '支払先の数式インジェクションが先頭クォート防御されること');
  assert.ok(row[7].startsWith("'+"), '品目メモの数式インジェクションが先頭クォート防御されること');
  assert.strictEqual(state.driveCreateFileCount, 1, 'OS禁止文字・改行がサニタイズされDrive保存が成功すること');
});

test('(⑤ LINE完了通知3モード＆Gemini 503リトライ) エラー時のみ通知・完全サイレント・503自動復旧', () => {
  // 1. 単体チェック
  const { sandbox: sUnit } = createGasSandbox({ silentConsole: true });
  assert.strictEqual(sUnit.shouldSendLineReply_('毎回通知する', 'success'), true);
  assert.strictEqual(sUnit.shouldSendLineReply_('エラー時のみ通知', 'success'), false);
  assert.strictEqual(sUnit.shouldSendLineReply_('エラー時のみ通知', 'error'), true);
  assert.strictEqual(sUnit.shouldSendLineReply_('エラー時のみ通知', 'non_receipt'), true);
  assert.strictEqual(sUnit.shouldSendLineReply_('通知しない（完全サイレント）', 'error'), false);

  // 2. 結合テスト：HTTP 503 → 2秒待機リトライ成功 ＆ 「エラー時のみ通知」で正常記帳は返信スキップ
  const { sandbox, state } = createGasSandbox({
    silentConsole: true,
    scriptProps: {
      GEMINI_API_KEY: 'KEY_DUMMY',
      LINE_CHANNEL_ACCESS_TOKEN: 'TOK_DUMMY'
    },
    onFetch: makeStandardFetchHandler((callIdx) => {
      if (callIdx === 1) {
        return makeHttpResponse(503, { error: { message: 'Service Unavailable' } });
      }
      return geminiJsonResponse({
        isReceipt: true,
        date: '2026/12/08',
        vendor: 'セブン-イレブン',
        totalAmount: 320,
        paymentMethod: '現金',
        receiptIdentifier: '07:45',
        items: [{ category: '食費', amount: 320, memo: 'コーヒー・パン' }]
      });
    })
  });

  sandbox.setupSpreadsheet();
  sandbox.updateSettingCellByLabel_('LINE完了通知モード', 'エラー時のみ通知');
  sandbox.doPost(makeImageWebhookEvent('m_retry_1'));

  assert.deepStrictEqual(state.sleeps, [2000], 'HTTP 503で2000ms待機してリトライすること');
  assert.strictEqual(state.sheets['家計簿']._grid.length, 2, 'リトライ成功で記帳されること');
  assert.strictEqual(state.replies.length, 0, 'エラー時のみ通知のため正常記帳時はReply APIスキップ');

  // 3. 完全サイレントモード：非レシートでも一切Reply APIもLoading APIも呼ばない
  const { sandbox: sSilent, state: stSilent } = createGasSandbox({
    silentConsole: true,
    scriptProps: {
      GEMINI_API_KEY: 'KEY_DUMMY',
      LINE_CHANNEL_ACCESS_TOKEN: 'TOK_DUMMY'
    },
    onFetch: makeStandardFetchHandler(() =>
      geminiJsonResponse({
        isReceipt: false,
        date: '',
        vendor: '',
        totalAmount: 0,
        paymentMethod: '不明',
        receiptIdentifier: '',
        items: []
      })
    )
  });
  sSilent.setupSpreadsheet();
  sSilent.updateSettingCellByLabel_('LINE完了通知モード', '通知しない（完全サイレント）');
  sSilent.doPost(makeImageWebhookEvent('m_silent_1'));
  assert.strictEqual(stSilent.replies.length, 0);
  assert.strictEqual(stSilent.loadingCalls.length, 0);
});

test('(⑤ 一言メモのユーザー分離＆6区分判定) 別ユーザー間でメモが混線しないこと', () => {
  const { sandbox, state } = createGasSandbox({
    silentConsole: true,
    scriptProps: {
      GEMINI_API_KEY: 'KEY_DUMMY',
      LINE_CHANNEL_ACCESS_TOKEN: 'TOK_DUMMY'
    },
    onFetch: makeStandardFetchHandler((callIdx) =>
      geminiJsonResponse({
        isReceipt: true,
        date: '2026/12/08',
        vendor: 'スーパーテスト',
        totalAmount: callIdx === 1 ? 500 : 700,
        paymentMethod: '現金',
        receiptIdentifier: callIdx === 1 ? '10:00' : '11:00',
        items: [{ category: '食費', amount: callIdx === 1 ? 500 : 700, memo: 'パン' }]
      })
    )
  });

  // 6区分パース検証
  assert.strictEqual(sandbox.parsePaymentMemoFromText_('PayPay').paymentMethod, 'QR決済');
  assert.strictEqual(sandbox.parsePaymentMemoFromText_('Suica').paymentMethod, '電子マネー');
  assert.strictEqual(sandbox.parsePaymentMemoFromText_('カード').paymentMethod, 'クレジットカード');
  assert.strictEqual(sandbox.parsePaymentMemoFromText_('振込').paymentMethod, '銀行振込');
  assert.strictEqual(sandbox.parsePaymentMemoFromText_('現金').paymentMethod, '現金');

  sandbox.setupSpreadsheet();
  // User A が「PayPay」と送った直後に、User B が画像を送信 → User B には適用されずAI判定「現金」のまま
  sandbox.doPost(makeTextWebhookEvent('m_uA_txt', 'PayPay', 'U_A'));
  sandbox.doPost(makeImageWebhookEvent('m_uB_img', 'U_B'));
  sandbox.doPost(makeImageWebhookEvent('m_uA_img', 'U_A'));

  const ledger = state.sheets['家計簿']._grid;
  assert.strictEqual(ledger[1][6], '現金', 'User B に User A のメモが混線しないこと');
  assert.strictEqual(ledger[2][6], 'QR決済', 'User A には PayPay→QR決済 が適用されること');
});

test('(⑤ セキュリティ・スコープ監査) 全配布ファイルに秘密情報ゼロ＆appsscript.json最小権限検証', () => {
  const files = [CODE_PATH, MANIFEST_PATH, README_PATH, MANUAL_PATH];
  const secretPatterns = [
    /AIza[0-9A-Za-z\-_]{20,}/,
    /ghp_[0-9A-Za-z]{20,}/,
    /github_pat_[0-9A-Za-z_]{20,}/,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/
  ];

  for (const filePath of files) {
    const content = fs.readFileSync(filePath, 'utf8');
    for (const pat of secretPatterns) {
      assert.strictEqual(pat.test(content), false, `秘密情報パターン検出: ${path.basename(filePath)}`);
    }
  }

  // appsscript.json 構文・タイムゾーン・最小3スコープ検証
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  assert.strictEqual(manifest.timeZone, 'Asia/Tokyo');
  assert.strictEqual(manifest.runtimeVersion, 'V8');
  assert.strictEqual(manifest.webapp.access, 'ANYONE_ANONYMOUS');
  assert.deepStrictEqual(manifest.oauthScopes, [
    'https://www.googleapis.com/auth/spreadsheets',
    'https://www.googleapis.com/auth/drive',
    'https://www.googleapis.com/auth/script.external_request'
  ]);
});

test('(⑤ Webhook異常系・同時送信・疎通確認) doGet・isRedelivery無視・複数枚同時送信・APIエラー・未設定時安全終了・設定チェック', () => {
  // 1. doGet が秘密情報を含まず JSON で正常応答すること
  const { sandbox: sGet } = createGasSandbox({
    silentConsole: true,
    scriptProps: { GEMINI_API_KEY: 'SUPER_SECRET_KEY', LINE_CHANNEL_ACCESS_TOKEN: 'SUPER_SECRET_TOK' }
  });
  const getJson = sGet.doGet().getContent();
  assert.ok(getJson.includes('"status":"ok"'));
  assert.strictEqual(getJson.includes('SUPER_SECRET'), false, 'doGetに秘密情報を含めないこと');

  // 2. 未設定状態での受信でもクラッシュせず安全終了すること
  const { sandbox: sUnconf, state: stUnconf } = createGasSandbox({ silentConsole: true });
  const unconfResp = sUnconf.doPost(makeImageWebhookEvent('m_unconf')).getContent();
  assert.ok(unconfResp.includes('"status":"ok"'));
  assert.strictEqual(stUnconf.driveCreateFileCount, 0);

  // 3. 1回のdoPostに複数枚同時送信＋isRedelivery無視＋checkConfiguration
  const { sandbox, state } = createGasSandbox({
    silentConsole: true,
    scriptProps: {
      GEMINI_API_KEY: 'KEY_DUMMY',
      LINE_CHANNEL_ACCESS_TOKEN: 'TOK_DUMMY'
    },
    onFetch: makeStandardFetchHandler((callIdx) =>
      geminiJsonResponse({
        isReceipt: true,
        date: '2026/12/08',
        vendor: 'ドラッグストア',
        totalAmount: 1000,
        paymentMethod: '現金',
        receiptIdentifier: callIdx === 1 ? '10:00' : '11:00',
        items: [
          { category: '日用品費', amount: 600, memo: 'ティッシュ' },
          { category: '娯楽費・美容費・医療費', amount: 400, memo: '目薬' }
        ]
      })
    )
  });
  sandbox.setupSpreadsheet();
  sandbox.checkConfiguration();
  assert.ok(state.alerts.some((a) => a.title === '接続・設定チェック結果' && a.msg.includes('月次サマリーシート：✅ OK')));

  // isRedelivery: true は無視されること
  sandbox.doPost({
    postData: {
      contents: JSON.stringify({
        events: [
          {
            type: 'message',
            replyToken: 'rt_redeliv',
            webhookEventId: 'evt_redeliv',
            deliveryContext: { isRedelivery: true },
            source: { type: 'user', userId: 'U_1' },
            message: { id: 'm_redeliv', type: 'image' }
          }
        ]
      })
    }
  });
  assert.strictEqual(state.sheets['家計簿']._grid.length, 1, 'isRedelivery:trueは無視されること');

  // 2枚同時送信（どちらも2項目分解 → 計4行追記、同名ファイルは _2 連番で上書きなし）
  sandbox.doPost({
    postData: {
      contents: JSON.stringify({
        events: [
          {
            type: 'message',
            replyToken: 'rt_b1',
            webhookEventId: 'evt_b1',
            deliveryContext: { isRedelivery: false },
            source: { type: 'user', userId: 'U_1' },
            message: { id: 'm_b1', type: 'image' }
          },
          {
            type: 'message',
            replyToken: 'rt_b2',
            webhookEventId: 'evt_b2',
            deliveryContext: { isRedelivery: false },
            source: { type: 'user', userId: 'U_1' },
            message: { id: 'm_b2', type: 'image' }
          }
        ]
      })
    }
  });
  assert.strictEqual(state.sheets['家計簿']._grid.length, 5, '2枚×2項目=4行すべて記帳されること');
  assert.strictEqual(state.driveCreateFileCount, 2, '連番回避で2ファイルとも保存されること');

  // 4. LINE Content API HTTP 500 時はクラッシュせずエラー通知返信
  const { sandbox: sErr, state: stErr } = createGasSandbox({
    silentConsole: true,
    scriptProps: {
      GEMINI_API_KEY: 'KEY_DUMMY',
      LINE_CHANNEL_ACCESS_TOKEN: 'TOK_DUMMY'
    },
    onFetch: (url, options, st) => {
      if (url.includes('api-data.line.me')) return makeHttpResponse(500, 'Internal Server Error');
      if (url.includes('loading/start')) return makeHttpResponse(202, {});
      if (url.includes('message/reply')) {
        st.replies.push(JSON.parse(options.payload));
        return makeHttpResponse(200, {});
      }
      throw new Error('Unexpected: ' + url);
    }
  });
  sErr.setupSpreadsheet();
  sErr.doPost(makeImageWebhookEvent('m_err_500'));
  assert.strictEqual(stErr.replies.length, 1);
  assert.ok(stErr.replies[0].messages[0].text.includes('エラーが発生しました'));
});

// ============================================================================
// 実行
// ============================================================================
let passed = 0;
let failed = 0;

for (const t of tests) {
  try {
    t.fn();
    console.log(`✅ [PASS] ${t.name}`);
    passed++;
  } catch (err) {
    console.error(`❌ [FAIL] ${t.name}`);
    console.error('   ', err && err.stack ? err.stack : err);
    failed++;
  }
}

console.log('\n============================================================');
console.log(`かんたん家計簿 テスト結果: ${passed} 件成功 / ${failed} 件失敗（全 ${tests.length} 件）`);
console.log('============================================================');

if (failed > 0) {
  process.exit(1);
}
