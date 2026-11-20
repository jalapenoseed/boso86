import fs from 'node:fs';

const root = new URL('../', import.meta.url);
const templatePath = new URL('template.html', root);
const outputPath = new URL('dist/index.html', root);
const template = fs.readFileSync(templatePath, 'utf8');
if (!template.includes('/*GAME*/')) throw new Error('template.html is missing the game script marker.');

let game;
try {
  game = fs.readFileSync(new URL('dist/game.js', root), 'utf8');
} catch {
  // Keeps the supplied playable build useful when Bun is not installed locally.
  const oldPage = fs.readFileSync(outputPath, 'utf8');
  const scripts = [...oldPage.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  if (!scripts.length) throw new Error('No compiled dist/game.js or existing playable build found.');
  game = scripts[scripts.length - 1][1];
}

fs.writeFileSync(outputPath, template.replace('/*GAME*/', () => game.replace(/<\/script/gi, '<\\/script')));
console.log(`Wrote ${outputPath.pathname}`);
