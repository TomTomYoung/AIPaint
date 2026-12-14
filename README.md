# AIPaint

ゲーム素材制作を用途ごとの専門ツールへ振り分けるオーケストレータ兼、HTML + JavaScriptの決定論的Pixelワークスペースです。Pixel Coreでは人間とAIが同じコマンドAPI・同じ描画エンジンを使います。GitHub Pagesのプロジェクト用サブパスから、ビルドなしで動作する構成です。

## 初期版 v0.1.0

ドット描画を先に実装しています。ペン、消しゴム、直線、塗りつぶし矩形・楕円、バケツ、ピクセル指定、色置換、レイヤー、Undo/Redo、PNG出力、レイヤー付き原稿JSONの保存・復元、ブラウザ内自動保存、JSON命令、サンプルジョブを備えます。

用途別Tool Routerを追加し、ドット絵はPixel Core、ゲーム用ローポリの組み立ては内蔵Object Modeler、本格3DはBlender/3D modeler、ベクターはVector editor、複雑な初稿はImage generationなどへ明示的にルーティングします。内蔵Object Modeler v0.2は7種のプリミティブ、階層・Group、複数選択、World/Localギズモ、Pivot、Snap、Mirror、正投影ビュー、Undo/Redo、Outlinerの表示/ロック、シーンJSON、OBJ出力までを担当します。Mesh Edit、Sculpt、UV、Rig、アニメーション等はBlenderへhandoffし、内蔵機能を万能化しません。

## 起動

GitHub上の初期化は済んでいます。手元でgit initを行う必要はありません。

GitHub Pagesでは Settings → Pages → Deploy from a branch → main → /(root) を指定します。公開設定と公開URLの実アクセス確認は、ソースコードのコミットとは別です。

ローカルではリポジトリをcloneした後、HTTPサーバーを使います。

```sh
git clone https://github.com/TomTomYoung/AIPaint.git
cd AIPaint
python -m http.server 8000 --bind 127.0.0.1
```

ブラウザで http://127.0.0.1:8000/ を開きます。file://での直接起動は対象外です。アプリ実行時のnpm依存・外部CDN・APIキーはありません。

## 試す

[夜番の猫](https://tomtomyoung.github.io/altchan-pages/apps/AIPaint/?sample=cat)では「マフラー」レイヤーが選ばれています。パレットで色を選び「色替え」を押して、赤い部分に触れてください。同じレイヤーの同じ色だけをまとめて変更できます。「夜空と月」「屋根と街明かり」を非表示にすると猫だけを書き出せます。

[薬びん](https://tomtomyoung.github.io/altchan-pages/apps/AIPaint/?sample=bottle)はガラス、薬液、光の3層です。URLに見本を指定しなければ128×128pxの透明な原稿で始まります。見本を開いただけでは以前の自動保存を更新しません。「スライム」と3Dモデラーも引き続き使えます。

描画色は「採色」で絵からも選べます。表示倍率を変えるときは中央位置を保ち、拡大中は「移動」で絵を動かせます。格子は4倍以上で有効になり、PNGには入りません。スマホでは絵の下のレイヤー名を押すとレイヤー一覧に移動できます。

「新規・開く」で縦横1〜1024pxのPNGを読み込めます。PNGは1、2、4、8倍の整数倍で縦横4096pxまで書き出せます。「原稿保存」はレイヤーを含むJSONのダウンロードです。ブラウザの自動保存は1件で、次の原稿を編集すると置き換わります。大きな原稿や保存が制限される環境ではJSONを保存してください。

「JSONでまとめて描く」の「直前の描画」を押すと、直前の線や図形の命令が入力欄に入ります。位置や色を変えたら「操作を適用」で同じ形式の命令を実行できます。レイヤーIDは命令内の値が使われます。下記は空の原稿に対する例です。

```javascript
const s = paintAgent.getState();
paintAgent.applyBatch({
  documentId: s.documentId,
  expectedRevision: s.revision,
  batchId: 'example-001',
  commands: [{ type: 'shape.rect', layerId: 'ink', x: 10, y: 10,
    width: 20, height: 20, fill: '#4DBB83FF' }]
});
```

## テストと自動描画

Node.js 22以上でコアのテストを実行します。npm installは不要です。

```sh
npm test
```

ブラウザ統合テストと自動描画にはPython 3.10以上、Playwright、Chromiumを使います。Pythonは開発・自動実行用で、公開アプリの必須要件ではありません。

```sh
python -m pip install -r requirements-dev.txt
python -m playwright install chromium
python tests/browser_test.py
python scripts/render.py examples/slime.json --output outputs
```

自動描画はPNG、プレビュー、原稿JSON、レイヤーPNG、コマンド、ハッシュ付きmanifestを保存します。既存の同じ素材版を上書きしません。結果はrenderedであり、GitHub格納済みを意味するstoredにはしません。

## 文書

[仕様・進捗・引き継ぎの入口](doc/README.md)

[設計原本（Notion）](https://app.notion.com/p/AI-Paint-3d5c3c1966b3808cacf3f06fcf242688)
