import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const tmpBundlePath = path.join(root, 'scripts', '.tmp-data.mjs');
const outPath = path.join(root, 'scripts', 'texts.json');

const result = await build({
  stdin: {
    contents: `
      export { WORDS } from "./src/data/words/index.ts";
      export { DIALOGUES } from "./src/data/dialogues.ts";
      export { PRONUNCIATION_RULES } from "./src/data/pronunciationRules.ts";
    `,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
});

await fs.writeFile(tmpBundlePath, result.outputFiles[0].text, 'utf8');

try {
  const data = await import(pathToFileURL(tmpBundlePath).href);
  const texts = new Set();

  for (const w of data.WORDS) {
    const wordText = (w.article ? `${w.article} ${w.german}` : w.german).trim();
    if (wordText) texts.add(wordText);
    const exText = (w.exampleDe || '').trim();
    if (exText) texts.add(exText);
  }

  for (const rule of data.PRONUNCIATION_RULES) {
    for (const ex of rule.examples) {
      const t = (ex.german || '').trim();
      if (t) texts.add(t);
    }
  }

  for (const dlg of data.DIALOGUES) {
    for (const line of dlg.lines) {
      const t = (line.de || '').trim();
      if (t) texts.add(t);
    }
  }

  texts.add('Guten Tag! So klingt die natürliche deutsche Aussprache.');

  const list = Array.from(texts);
  await fs.writeFile(outPath, JSON.stringify(list, null, 2), 'utf8');
  console.log(`Extracted ${list.length} unique German texts to ${outPath}`);
} finally {
  await fs.unlink(tmpBundlePath).catch(() => {});
}
