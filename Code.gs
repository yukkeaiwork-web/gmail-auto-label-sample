/**
 * Gmail 自動ラベル振り分けサンプル
 *
 * 送信元ドメインごとに Gmail のラベルを自動で付ける、
 * Google Apps Script の小さな実用サンプルです。
 *
 * 使い方:
 *   1. このファイルの内容を Apps Script プロジェクトに貼り付けます。
 *   2. 下の CONFIG の RULES を自分の環境に合わせて書き換えます。
 *   3. まず dryRun() を実行して、対象メールと付ける予定のラベルを
 *      ログ（表示 > ログ）で確認します。
 *   4. 問題なければ applyLabels() を実行します。
 *   5. 定期実行したい場合は installHourlyTrigger() を1回だけ実行します。
 *
 * 詳しいセットアップ手順は README.md を参照してください。
 *
 * ライセンス: MIT（LICENSE ファイル参照）
 */

// ============================================================
// 設定（ここだけ書き換えれば使えます）
// ============================================================

const CONFIG = {
  // 振り分けルール: 送信元ドメイン → 付けるラベル名
  // ラベルは階層表記（例: '仕事/請求書'）も使えます。
  // 存在しないラベルは自動で作成されます。
  RULES: [
    { domain: 'example.com', label: '取引先/example' },
    { domain: 'amazon.co.jp', label: '買い物/Amazon' },
    { domain: 'github.com', label: '通知/GitHub' },
    // ここに自分のルールを追加してください
  ],

  // 1回の実行で処理するスレッド数の上限（Apps Script の実行時間対策）
  MAX_THREADS_PER_RUN: 100,

  // 検索対象の期間（日数）。直近この日数分の受信メールだけを対象にします。
  // 0 にすると期間の制限なし（ただし MAX_THREADS_PER_RUN 件まで）。
  SEARCH_DAYS: 30,

  // ラベルを付けたメールを受信トレイからアーカイブするか
  ARCHIVE_AFTER_LABEL: false,
};

// ============================================================
// メイン処理
// ============================================================

/**
 * ルールに従ってラベルを付けます。
 */
function applyLabels() {
  runLabeling_(false);
}

/**
 * 実際にはラベルを付けず、対象と予定ラベルをログに出力します。
 * 初回はまずこちらで確認するのがおすすめです。
 */
function dryRun() {
  runLabeling_(true);
}

/**
 * 1時間ごとに applyLabels() を自動実行するトリガーを登録します。
 * すでに登録済みの場合は重複登録しません。
 */
function installHourlyTrigger() {
  const exists = ScriptApp.getProjectTriggers().some(
    (t) => t.getHandlerFunction() === 'applyLabels'
  );
  if (exists) {
    Logger.log('トリガーはすでに登録されています。');
    return;
  }
  ScriptApp.newTrigger('applyLabels').timeBased().everyHours(1).create();
  Logger.log('1時間ごとの自動実行トリガーを登録しました。');
}

/**
 * installHourlyTrigger() で登録したトリガーをすべて解除します。
 */
function uninstallTrigger() {
  let removed = 0;
  ScriptApp.getProjectTriggers().forEach((t) => {
    if (t.getHandlerFunction() === 'applyLabels') {
      ScriptApp.deleteTrigger(t);
      removed++;
    }
  });
  Logger.log('トリガーを ' + removed + ' 件解除しました。');
}

// ============================================================
// 内部処理
// ============================================================

function runLabeling_(isDryRun) {
  if (!CONFIG.RULES || CONFIG.RULES.length === 0) {
    Logger.log('CONFIG.RULES が空です。ルールを設定してください。');
    return;
  }

  let totalLabeled = 0;

  CONFIG.RULES.forEach((rule) => {
    const domain = String(rule.domain || '').trim().toLowerCase();
    const labelName = String(rule.label || '').trim();
    if (!domain || !labelName) {
      Logger.log('不正なルールをスキップしました: ' + JSON.stringify(rule));
      return;
    }

    const query = buildQuery_(domain, labelName);
    const threads = GmailApp.search(query, 0, CONFIG.MAX_THREADS_PER_RUN);

    if (threads.length === 0) {
      Logger.log('[' + domain + '] 対象メールなし');
      return;
    }

    if (isDryRun) {
      Logger.log(
        '[' + domain + '] ' + threads.length +
        ' スレッドにラベル「' + labelName + '」を付ける予定です（dry-run）'
      );
      threads.slice(0, 5).forEach((thread) => {
        Logger.log('  例: ' + thread.getFirstMessageSubject());
      });
      return;
    }

    const label = getOrCreateLabel_(labelName);
    label.addToThreads(threads);
    if (CONFIG.ARCHIVE_AFTER_LABEL) {
      GmailApp.moveThreadsToArchive(threads);
    }
    totalLabeled += threads.length;
    Logger.log(
      '[' + domain + '] ' + threads.length +
      ' スレッドにラベル「' + labelName + '」を付けました'
    );
  });

  if (!isDryRun) {
    Logger.log('完了: 合計 ' + totalLabeled + ' スレッドにラベルを付けました。');
  }
}

/**
 * Gmail 検索クエリを組み立てます。
 * すでにそのラベルが付いているメールは除外するので、
 * 何度実行しても同じメールを繰り返し処理しません。
 */
function buildQuery_(domain, labelName) {
  const parts = [
    'from:(@' + domain + ')',
    '-label:"' + labelName + '"',
  ];
  if (CONFIG.SEARCH_DAYS > 0) {
    parts.push('newer_than:' + CONFIG.SEARCH_DAYS + 'd');
  }
  return parts.join(' ');
}

/**
 * ラベルを取得し、なければ作成します。
 */
function getOrCreateLabel_(labelName) {
  return GmailApp.getUserLabelByName(labelName) || GmailApp.createLabel(labelName);
}
