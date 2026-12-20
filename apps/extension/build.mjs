// Build da extensão: empacota os scripts com esbuild, copia os arquivos estáticos e gera os ícones.
// Resultado em apps/extension/dist → chrome://extensions → "Carregar sem compactação".
import { build } from "esbuild";
import { Buffer } from "node:buffer";
import process from "node:process";
import { cpSync, mkdirSync, rmSync, writeFileSync,readFileSync,readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { deflateSync } from "node:zlib";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "dist");
if(dirname(out)!==here||!out.endsWith("dist"))throw new Error("Destino do build fora da pasta da extensão.");
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "icons"), { recursive: true });

const common = { bundle: true, target: "chrome111", logLevel: "warning", legalComments: "none" };
await build({ ...common, entryPoints: { background: join(here, "src/background.ts") }, format: "esm", outdir: out });
await build({
  ...common,
  entryPoints: {
    content: join(here, "src/content/index.ts"),
    "main-world": join(here, "src/main-world.ts"),
    popup: join(here, "src/popup.ts"),
  },
  format: "iife",
  outdir: out,
});
cpSync(join(here, "static"), out, { recursive: true });
const require = createRequire(new URL("../web/package.json", import.meta.url));
const fonts = [
  ["poppins", "Poppins", 400],
  ["poppins", "Poppins", 500],
  ["poppins", "Poppins", 600],
  ["poppins", "Poppins", 700],
  ["montserrat", "Montserrat", 600],
];
mkdirSync(join(out, "fonts"), { recursive: true });
const fontStyles = fonts.map(([packageName, family, weight]) => {
  const filename = `${packageName}-latin-${weight}-normal.woff2`;
  const root = dirname(require.resolve(`@fontsource/${packageName}/package.json`));
  cpSync(join(root, "files", filename), join(out, "fonts", filename));
  cpSync(join(root, "LICENSE"), join(out, "fonts", `${packageName}-LICENSE.txt`));
  return (base) => `@font-face { font-family: "${family}"; src: url("${base}fonts/${filename}") format("woff2"); font-weight: ${weight}; font-style: normal; font-display: swap; }`;
});
// No YouTube, um caminho relativo apontaria para youtube.com/fonts (404): usa o endereço da extensão.
writeFileSync(join(out, "fonts.css"), fontStyles.map((style) => style("")).join("\n"));
writeFileSync(join(out, "content-fonts.css"), fontStyles.map((style) => style("chrome-extension://__MSG_@@extension_id__/")).join("\n"));

/* ------------------------------------------------------------ ícones PNG (sem dependências) */

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

/** Marca de atividade com antialias por supersampling. */
function icon(size) {
  const S = 4;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const bg = [220, 38, 38];
  const ink = [255, 255, 255];
  const points = [[7, 20], [11, 20], [14, 12], [18, 24], [21, 17], [25, 17]];
  const segments = points.slice(1).map(([x, y], index) => {
    const [sx, sy] = points[index];
    const dx = x - sx;
    const dy = y - sy;
    return { sx, sy, dx, dy, lengthSquared: dx * dx + dy * dy };
  });
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let inBg = 0;
      let onStroke = 0;
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const px = (x + (sx + 0.5) / S) / size;
          const py = (y + (sy + 0.5) / S) / size;
          const r = 0.2;
          const qx = Math.max(Math.abs(px - 0.5) - (0.5 - r), 0);
          const qy = Math.max(Math.abs(py - 0.5) - (0.5 - r), 0);
          if (Math.hypot(qx, qy) <= r) inBg++;
          if (segments.some(({ sx, sy, dx, dy, lengthSquared }) => {
            const x = px * 32 - sx;
            const y = py * 32 - sy;
            const t = Math.max(0, Math.min(1, (x * dx + y * dy) / lengthSquared));
            return Math.hypot(x - t * dx, y - t * dy) <= 1.25;
          })) onStroke++;
        }
      }
      const a = inBg / (S * S);
      const g = Math.min(onStroke, inBg) / (S * S);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      for (let k = 0; k < 3; k++) raw[o + k] = Math.round(a ? (bg[k] * (a - g) + ink[k] * g) / a : 0);
      raw[o + 3] = Math.round(a * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
for (const size of [16, 32, 48, 128]) writeFileSync(join(out, "icons", `icon${size}.png`), icon(size));

// ZIP sem dependências externas; inclui exclusivamente os arquivos gerados em dist.
const entries=[];
function collect(dir,prefix=""){
 for(const item of readdirSync(dir,{withFileTypes:true})){
  const name=prefix+item.name;
  if(item.isDirectory())collect(join(dir,item.name),name+"/");
  else if(item.isFile())entries.push({name,bytes:readFileSync(join(dir,item.name))});
 }
}
collect(out);
const locals=[],central=[];let offset=0;
for(const {name,bytes} of entries){
 const filename=Buffer.from(name),crc=crc32(bytes),local=Buffer.alloc(30),record=Buffer.alloc(46);
 local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt16LE(33,12);local.writeUInt32LE(crc,14);local.writeUInt32LE(bytes.length,18);local.writeUInt32LE(bytes.length,22);local.writeUInt16LE(filename.length,26);
 record.writeUInt32LE(0x02014b50);record.writeUInt16LE(20,4);record.writeUInt16LE(20,6);record.writeUInt16LE(33,14);record.writeUInt32LE(crc,16);record.writeUInt32LE(bytes.length,20);record.writeUInt32LE(bytes.length,24);record.writeUInt16LE(filename.length,28);record.writeUInt32LE(offset,42);
 locals.push(local,filename,bytes);central.push(record,filename);offset+=local.length+filename.length+bytes.length;
}
const directory=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);
const archive=Buffer.concat([...locals,directory,end]),publicDir=join(here,"../web/public");mkdirSync(publicDir,{recursive:true});writeFileSync(join(publicDir,"garimpo-extension.zip"),archive);

process.stdout.write(`Extensão gerada em ${out}\n`);
