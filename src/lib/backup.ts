import Dexie from 'dexie';
import { db, type receiptTable } from './db';

// 他アプリの JSON を誤って読み込まないよう、識別子と形式バージョンをファイルに含める
const BACKUP_APP_ID = 'receipt-mapping-helper';
const BACKUP_VERSION = 1;

// 一度に Blob 化・追加する件数。全件を同時に展開するとモバイルでメモリ不足になるため分割する
const IMPORT_BATCH_SIZE = 20;

// モバイル Safari でファイル全体を文字列化しても落ちにくい目安（実機計測で見直す前提の暫定値）
const MAX_IMPORT_BYTES = 200 * 1024 * 1024;

// 保存画面は JPEG しか生成しないが、一般的なラスター形式は許可する。
// SVG はスクリプトを含みうるため除外する
const ALLOWED_IMAGE_PREFIX = /^data:image\/(jpeg|png|webp);base64,/;

// Date が表せる最大値（ms）。超えると一覧表示の toISOString() で例外になる
const MAX_DATE_MS = 8.64e15;

/**
 * エクスポートファイル内の 1 件分のデータ。
 * id は端末ごとの自動採番で移行先と衝突しうるため含めない。
 */
interface backupReceipt {
  created: number,
  lat: number,
  lon: number,
  note: string,
  /** MIME タイプ付きで復元できるよう、base64 の Data URL で保持する */
  image: string,
}

interface backupFile {
  app: typeof BACKUP_APP_ID,
  version: number,
  /** エクスポート日時（ISO 8601）。読み込み時は未使用だが、どの時点のバックアップかを人が確認するために残す */
  exported: string,
  receipts: Array<backupReceipt>,
}

/** ユーザーにそのまま表示してよいエラー（ファイル形式の不備など） */
class BackupError extends Error {}

const blobToDataURL = (blob: Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
};

// fetch は data: URL も扱え、base64 デコードと MIME タイプの設定を任せられる。
// CSP を導入する場合は connect-src に data: が必要になる
const dataURLToBlob = async (dataURL: string): Promise<Blob> => {
  const response = await fetch(dataURL);
  const blob = await response.blob();
  if (blob.size === 0) {
    throw new BackupError('ファイル内の画像データが壊れています。');
  }
  return blob;
};

const isBackupReceipt = (value: unknown): value is backupReceipt => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return Number.isSafeInteger(v.created) && (v.created as number) > 0 && (v.created as number) <= MAX_DATE_MS
    && Number.isFinite(v.lat) && Math.abs(v.lat as number) <= 90
    && Number.isFinite(v.lon) && Math.abs(v.lon as number) <= 180
    && typeof v.note === 'string'
    && typeof v.image === 'string'
    && ALLOWED_IMAGE_PREFIX.test(v.image);
};

/**
 * 全レシートを JSON の Blob にまとめる。
 * 全件を 1 つの文字列にまとめるとモバイルでメモリ不足・文字列長上限に達するため、
 * 1 件ずつ JSON 化して小さな Blob に包み、最後に連結する（Blob はブラウザがヒープ外に保持できる）
 * @returns application/json の Blob と件数
 */
const exportReceipts = async (): Promise<{ blob: Blob, count: number }> => {
  // 主キーだけ先に取り、画像は 1 件ずつ読む。toArray() で全 Blob を同時に保持しないため
  const ids = await db.receipt_mapping.orderBy('created').primaryKeys();
  const header: Omit<backupFile, 'receipts'> = {
    app: BACKUP_APP_ID,
    version: BACKUP_VERSION,
    exported: new Date().toISOString(),
  };
  // 末尾の "}" を外して receipts 配列を後ろに連結する
  const parts: Array<BlobPart> = [`${JSON.stringify(header).slice(0, -1)},"receipts":[`];
  let count = 0;
  for (const id of ids) {
    const item = await db.receipt_mapping.get(id);
    // 処理中に別タブで削除された場合
    if (!item) {
      continue;
    }
    // type が空の Blob は octet-stream の Data URL になりインポート時に弾かれるため、保存形式の JPEG を補う
    const image = item.image.type ? item.image : new Blob([item.image], { type: 'image/jpeg' });
    const receipt: backupReceipt = {
      created: item.created,
      lat: item.lat,
      lon: item.lon,
      note: item.note,
      image: await blobToDataURL(image),
    };
    parts.push(new Blob([(count > 0 ? ',' : '') + JSON.stringify(receipt)]));
    count++;
  }
  parts.push(']}');
  return { blob: new Blob(parts, { type: 'application/json' }), count };
};

/**
 * エクスポートした JSON ファイルを読み込み、IndexedDB に追加する。
 * 撮影日時（created）が既存データと同じものは同一レシートとみなしてスキップする。
 * @param file - ユーザーが選択した JSON ファイル
 * @returns 追加件数、登録済みでスキップした件数、ファイル内で重複していた件数
 * @throws {BackupError} ファイル形式が不正な場合、または保存が途中で失敗した場合
 */
const importReceipts = async (file: File): Promise<{ added: number, skipped: number, duplicatedInFile: number }> => {
  if (file.size > MAX_IMPORT_BYTES) {
    throw new BackupError('ファイルが大きすぎるため読み込めません。');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new BackupError('JSON として読み込めないファイルです。');
  }
  const data = parsed as Partial<backupFile> | null;
  if (data?.app !== BACKUP_APP_ID || !Array.isArray(data.receipts)) {
    throw new BackupError('このアプリでエクスポートしたファイルではありません。');
  }
  if (!Number.isInteger(data.version) || data.version! < 1) {
    throw new BackupError('ファイル内のデータが壊れています。');
  }
  if (data.version! > BACKUP_VERSION) {
    throw new BackupError('対応していない形式のファイルです。アプリを最新版に更新してください。');
  }
  if (!data.receipts.every(isBackupReceipt)) {
    throw new BackupError('ファイル内のデータが壊れています。');
  }

  const existing = new Set(
    await db.receipt_mapping.where('created').anyOf(data.receipts.map((r) => r.created)).keys()
  );
  // ファイル内に同じ created が重複していても、&created のユニーク制約違反にならないよう 1 件にまとめる
  const targets = new Map<number, backupReceipt>();
  let skipped = 0;
  let duplicatedInFile = 0;
  for (const receipt of data.receipts) {
    if (existing.has(receipt.created)) {
      skipped++;
    } else if (targets.has(receipt.created)) {
      duplicatedInFile++;
    } else {
      targets.set(receipt.created, receipt);
    }
  }

  const targetList = [...targets.values()];
  let added = 0;
  try {
    for (let i = 0; i < targetList.length; i += IMPORT_BATCH_SIZE) {
      // 画像変換はトランザクションの外で済ませる。
      // IndexedDB のトランザクションは await で IndexedDB 以外の処理を待つと自動コミットされてしまうため
      const records: Array<Omit<receiptTable, 'id'>> = [];
      for (const r of targetList.slice(i, i + IMPORT_BATCH_SIZE)) {
        records.push({ created: r.created, lat: r.lat, lon: r.lon, note: r.note, image: await dataURLToBlob(r.image) });
      }
      try {
        await db.receipt_mapping.bulkAdd(records);
        added += records.length;
      } catch (e) {
        // トランザクション外の bulkAdd は、失敗しなかった分はコミット済みのまま BulkError を投げる
        if (!(e instanceof Dexie.BulkError)) {
          throw e;
        }
        const failures = Object.values(e.failuresByPos);
        // 事前チェック後に別タブで同じ created が登録された場合は「登録済み」として扱う
        const conflicted = failures.filter((f) => f.name === 'ConstraintError').length;
        added += records.length - failures.length;
        skipped += conflicted;
        if (failures.length > conflicted) {
          throw e;
        }
      }
    }
  } catch (e) {
    // 前のバッチはコミット済みなので、何件入ったかを必ず伝える。再実行すれば created の照合で続きから追加される
    console.error(e);
    const reason = e instanceof BackupError ? e.message : '保存に失敗しました（端末の空き容量不足の可能性があります）。';
    throw new BackupError(`${reason}${added} 件は追加済みです。もう一度インポートすると続きから追加します。`);
  }

  return { added, skipped, duplicatedInFile };
};

export { exportReceipts, importReceipts, BackupError };
