// Dry-run build.mjs cleanMarkup over the English text of every stored app dump
// (DATASET.md §11.4, "Markup"). Exit 1 if any rendered string keeps an HTML tag
// or a placeholder control character, or gains an unpaired `**`.
//   docker run --rm --user $(id -u):$(id -g) -v $PWD:/app -v ~/sites/base/yaab-data:/work \
//     -w /app/pipeline node:22-slim node tests/markup-dryrun.mjs [--store /work/app-dumps]
import fs from 'fs'; import zlib from 'zlib'; import path from 'path';
import { cleanMarkup } from '../build.mjs';
const ai = process.argv.indexOf('--store');
const store = ai > 0 ? process.argv[ai + 1] : '/work/app-dumps';
const idx = JSON.parse(fs.readFileSync(path.join(store, 'index.json'), 'utf8'));
let bad = 0;
for (const f of [...new Set(idx.dumps.map((d) => d.file))]) {
  const d = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(store, f))));
  const c = { strings: 0, html: 0, tagLeft: 0, placeholder: 0, unpairedBold: 0 }; const ex = [];
  for (const rows of Object.values(d.data)) for (const r of rows) {
    const en = r.localisations && r.localisations.en; if (!en) continue;
    for (const v of Object.values(en)) {
      if (typeof v !== 'string') continue; c.strings++;
      if (!/<[a-z]/i.test(v)) continue; c.html++;
      const o = cleanMarkup(v); let hit = false;
      if (/<\/?[a-z]+\b[^>]*>/i.test(o)) { c.tagLeft++; hit = true; }
      if (/[\u0001-\u0004]/.test(o)) { c.placeholder++; hit = true; }
      if (((o.match(/\*\*/g) || []).length - (v.match(/\*\*/g) || []).length) % 2) { c.unpairedBold++; hit = true; }
      if (hit && ex.length < 3) ex.push(JSON.stringify(o).slice(0, 160));
    }
  }
  const n = c.tagLeft + c.placeholder + c.unpairedBold; bad += n;
  console.log(`${f}: ${JSON.stringify(c)}${n ? '\n  ' + ex.join('\n  ') : ''}`);
}
console.log(bad ? `FAIL: ${bad} strings` : 'PASS');
process.exit(bad ? 1 : 0);
