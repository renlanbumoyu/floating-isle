import { readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const uri = (type, bytes) => `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;
const required = (text, from, to) => {
  if (!text.includes(from)) throw new Error(`Preview template is missing ${from}`);
  return text.replaceAll(from, () => to);
};

const modules = ['island', 'atmosphere', 'render-data', 'renderer-native', 'controls'];
const [html, css, svg, ...sources] = await Promise.all([
  read('index.html'), read('src/style.css'), read('public/isle.svg'),
  ...modules.map(name => read(`src/${name}.js`)),
]);
let style = css;
for (const file of ['island-still.webp', 'island-still-mobile.webp']) {
  const still = await readFile(new URL(`public/${file}`, root)).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (still) style = style.replaceAll(`/${file}`, uri('image/webp', still));
}
const code = sources.map(source => source
  .replace(/^import\s+[^;]+;\s*$/gm, '')
  .replace(/^export (?=(const|function) )/gm, '')).join('\n');
let preview = required(html, '/isle.svg', uri('image/svg+xml', svg));
preview = required(preview, '</head>', `  <style>\n${style}\n  </style>\n  </head>`);
preview = required(preview, '<script type="module" src="/src/main.js"></script>',
  `<script>\n'use strict';\n${code}\nmountScene(createNativeRenderer);\n</script>`);
await writeFile(new URL('preview.html', root), preview);
console.log('Wrote preview.html');
