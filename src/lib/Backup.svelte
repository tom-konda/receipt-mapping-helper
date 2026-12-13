<script lang="ts">
  import { exportReceipts, importReceipts, BackupError } from './backup';

  let isProcessing: boolean = $state(false);
  let message: string = $state('');
  let exportBlob: Blob | null = $state(null);
  let exportFileName: string = $state('');
  let exportUrl: string = $state('');

  // ObjectURL は「次のエクスポート作成時」か「画面を離れた時」にだけ解放する。
  // iOS Safari はダウンロード確認ダイアログの表示中も URL を参照するため、時間で解放すると保存に失敗する
  $effect(() => {
    if (!exportBlob) {
      return;
    }
    const url = URL.createObjectURL(exportBlob);
    exportUrl = url;
    return () => URL.revokeObjectURL(url);
  });

  const formatFileDate = (date: Date) => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  };

  const handleCreateExport = async () => {
    isProcessing = true;
    message = 'ファイルを作成しています…';
    exportBlob = null;
    try {
      // 変換に時間がかかると、タップによる許可が切れて保存がブロックされる（特に Safari）。
      // そのため作成と保存を分け、保存はユーザーが直接 <a download> をタップして行う
      const { blob, count } = await exportReceipts();
      if (count === 0) {
        message = 'エクスポートするデータがありません。';
        return;
      }
      exportFileName = `receipt-mapping-${formatFileDate(new Date())}.json`;
      exportBlob = blob;
      message = `${count} 件分のファイルを作成しました。「ファイルを保存する」を押してください。`;
    } catch (e) {
      console.error('エクスポートに失敗しました', e);
      message = '';
      alert('エクスポートに失敗しました。');
    } finally {
      isProcessing = false;
    }
  };

  const handleImport = async (event: Event & { currentTarget: HTMLInputElement }) => {
    const input = event.currentTarget;
    const file = input.files?.item(0);
    if (!file) {
      return;
    }
    isProcessing = true;
    message = 'インポートしています…';
    // 作成済みのエクスポートファイルにはインポートする分が入らないため破棄し、作り直してもらう
    exportBlob = null;
    try {
      const { added, skipped, duplicatedInFile } = await importReceipts(file);
      message = `${added} 件を追加しました。`
        + (skipped > 0 ? `（登録済みの ${skipped} 件はスキップしました）` : '')
        + (duplicatedInFile > 0 ? `（ファイル内で重複していた ${duplicatedInFile} 件は 1 件にまとめました）` : '');
    } catch (e) {
      console.error('インポートに失敗しました', e);
      message = '';
      alert(e instanceof BackupError ? e.message : 'インポートに失敗しました。');
    } finally {
      // 同じファイルを続けて選んでも change イベントが発火するよう選択状態をリセットする
      input.value = '';
      isProcessing = false;
    }
  };
</script>
<section class="backup">
  <h2 id="export-heading">エクスポート</h2>
  <p>保存したデータを写真ごと JSON ファイルに書き出します。</p>
  {#if exportUrl && exportBlob}
    <a class="btn btn-primary" href={exportUrl} download={exportFileName}>ファイルを保存する</a>
  {:else}
    <button type="button" class="btn btn-primary" onclick={handleCreateExport} disabled={isProcessing}>エクスポートファイルを作成する</button>
  {/if}

  <h2 id="import-heading">インポート</h2>
  <p>エクスポートした JSON ファイルを読み込みます。登録日時が同じデータは追加しません。</p>
  <!-- 一部の Android / iOS のファイル選択画面は .json の MIME 判定が不安定で選べなくなるため、accept で絞らず中身で検証する -->
  <input type="file" class="btn" aria-labelledby="import-heading" onchange={handleImport} disabled={isProcessing} />

  <p role="status">{message}</p>
</section>

<style>
  .backup {
    max-width: 480px;
    margin: 1rem auto;
  }

  h2 {
    font-size: 1.2em;
    margin-top: 2rem;
  }
</style>
