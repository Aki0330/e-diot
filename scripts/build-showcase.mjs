// 把 apps/web/public/showcase.html 里的图片转成 base64，产出可双击打开的单文件
// 用法：node scripts/build-showcase.mjs
import { readFile, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";

const root = resolve(process.cwd());
const src = join(root, "apps/web/public/showcase.html");
const assetDir = join(root, "apps/web/public/showcase");
const out = join(root, "docs/e-diot-showcase.html");

const MIME = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

const html = await readFile(src, "utf8");
const used = [...html.matchAll(/\/showcase\/([\w.-]+)/g)].map((m) => m[1]);
const unique = [...new Set(used)];

let result = html;
for (const name of unique) {
  const mime = MIME[extname(name).toLowerCase()];
  if (!mime) throw new Error(`不认识的图片类型: ${name}`);
  const buf = await readFile(join(assetDir, name));
  const data = `data:${mime};base64,${buf.toString("base64")}`;
  result = result.split(`/showcase/${name}`).join(data);
}

const left = result.match(/\/showcase\/[\w.-]+/g);
if (left) throw new Error(`还有未内嵌的图片引用: ${left.join(", ")}`);

await writeFile(out, result, "utf8");
const kb = (Buffer.byteLength(result) / 1024).toFixed(0);
console.log(`已生成 ${out}（${unique.length} 张图片，${kb} KB）`);
