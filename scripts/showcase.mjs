import { readFileSync, writeFileSync } from "node:fs";

const publicDir = new URL("../apps/web/public/", import.meta.url);
const target = new URL("../docs/e-diot-showcase.html", import.meta.url);
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== "--check")) {
  throw new Error("用法：node scripts/showcase.mjs [--check]");
}

const source = readFileSync(new URL("showcase.html", publicDir), "utf8");
const formats = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
};
const offline = source.replace(/(<img\b[^>]*?\ssrc=)(["'])([^"']+)\2/gi, (_, attr, quote, src) => {
  const file = /^\/?(showcase\/[\w-]+\.(png|jpe?g|webp|svg))$/i.exec(src);
  if (!file) {
    throw new Error(`无法内嵌汇报图片：${src}`);
  }
  const image = readFileSync(new URL(file[1], publicDir));
  return `${attr}${quote}data:${formats[file[2].toLowerCase()]};base64,${image.toString("base64")}${quote}`;
});

if (args[0] === "--check") {
  if (readFileSync(target, "utf8") !== offline) {
    throw new Error("离线汇报与源文件不一致，请运行 pnpm showcase:build。");
  }
} else {
  writeFileSync(target, offline);
}
