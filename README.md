# chiter 揪行程

跟朋友一起排行程、分帳，再把當天行程傳到 LINE 或 WhatsApp。網址：https://chiter.sodaysnei.com

- `public/`：網頁本體，沒有建置步驟。`lib.js` 是前後端共用的規則。
- `src/`：Cloudflare Worker，負責存資料、解析 Google 地圖短網址、產生分享頁。
- `migrations/`：D1 資料庫結構。

## 開發

    npm install
    npm run dev          # http://localhost:8799
    npm test             # 單元測試
    node test/api.mjs    # 整合測試，需先開著 npm run dev

## 部署

    npx wrangler login
    npx wrangler d1 create chiter    # 第一次才需要，把 database_id 填進 wrangler.jsonc
    npm run deploy

## 資料與隱私

編輯連結 `#` 後面是金鑰，拿到的人都能修改。資料庫只存金鑰的雜湊，連結遺失就無法找回。
分享連結只顯示單一天，不含費用和編輯金鑰；備註和出席名單預設不分享，只顯示人數。
