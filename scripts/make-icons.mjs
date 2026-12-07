// Builds the browser-tab and home-screen icons from the official logo: node scripts/make-icons.mjs
import fs from "node:fs";
import sharp from "sharp";
const CROP = { left: 509, top: 343, width: 480, height: 480 };   // the "m" with its drip, without the words (unreadable that small)
const rounded = (n) => Buffer.from(`<svg width="${n}" height="${n}"><rect width="${n}" height="${n}" rx="${Math.round(n * 0.2)}"/></svg>`);
const png = async (size, round) => {
  const base = sharp("public/brand/logo-square.png").extract(CROP).resize(size, size).ensureAlpha();
  return (round ? sharp(await base.png().toBuffer()).composite([{ input: rounded(size), blend: "dest-in" }]) : base).png().toBuffer();
};
(async () => {
  fs.writeFileSync("src/app/icon.png", await png(512, true));
  fs.writeFileSync("src/app/apple-icon.png", await png(180, false));        // iOS rounds the corners itself
  const sizes = [16, 32, 48];
  const images = await Promise.all(sizes.map((n) => png(n, true)));
  const head = Buffer.alloc(6 + 16 * sizes.length);                          // .ico container holding PNG images
  head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let offset = head.length;
  sizes.forEach((n, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(n, at); head.writeUInt8(n, at + 1); head.writeUInt16LE(1, at + 4); head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(images[i].length, at + 8); head.writeUInt32LE(offset, at + 12); offset += images[i].length;
  });
  fs.writeFileSync("src/app/favicon.ico", Buffer.concat([head, ...images]));
})();
