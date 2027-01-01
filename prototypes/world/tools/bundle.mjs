// يجمع العالم في ملف HTML واحد يفتح بدون سيرفر. الاستخدام: node tools/bundle.mjs <out.html>
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url'; const W = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), rd = (f, e) => fs.readFileSync(path.join(W, f), e || 'utf8');
let h = rd('index.html').replace(/<script src="([^"]+)"><\/script>/g, (_, f) => `<script>/* ${f} */\n${rd(f).replace(/<\/script/g, '<\\/script')}</script>`);
h = h.replace('<script>/* vendor/three', () => `<script>window.ASSET_NORMALS='data:image/jpeg;base64,${rd('waternormals.jpg', 'base64')}';window.ASSET_SHIP='${rd('models/ship/ship.glb', 'base64')}';</script>\n<script>/* vendor/three`);
fs.writeFileSync(process.argv[2], h); console.log((h.length / 1e6).toFixed(2) + ' MB');
