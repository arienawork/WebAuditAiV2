import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const rootDir = process.cwd();
const distDir = path.resolve(rootDir, 'dist');
const serverDir = path.resolve(distDir, 'server');
const htmlPath = path.resolve(distDir, 'index.html');
const entryPath = path.resolve(serverDir, 'entry-server.js');

const { render } = await import(pathToFileURL(entryPath).href);
const appHtml = render();

const template = fs.readFileSync(htmlPath, 'utf8');
if (!template.includes('<!--app-html-->')) {
  throw new Error('Missing <!--app-html--> placeholder in dist/index.html');
}

const finalHtml = template.replace('<!--app-html-->', appHtml);
fs.writeFileSync(htmlPath, finalHtml, 'utf8');
fs.rmSync(serverDir, { recursive: true, force: true });

console.log(`Pre-rendered dist/index.html (${Buffer.byteLength(finalHtml, 'utf8')} bytes)`);
