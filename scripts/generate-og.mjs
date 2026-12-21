// Build-time OG image generator using Sharp to rasterize SVG templates.
// Outputs JPEGs at 1200x627 to `public/og/<slug>.jpg`.
// No external deps beyond `sharp` to keep CI/Pages simple.

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(ROOT, "public", "og");

const SITE_TITLE = "Riffing on Software";
const DOMAIN = "riffingonsoftware.com";
const WIDTH = 1200;
const HEIGHT = 627; // 1.91:1

function escapeXML(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function wrapText(text, maxChars, maxLines) {
  const lines = [];
  for (const w of (text || "").split(/\s+/).filter(Boolean)) {
    const last = lines.at(-1);
    if (last !== undefined && (last + " " + w).length <= maxChars) {
      lines[lines.length - 1] = last + " " + w;
    } else {
      lines.push(w);
    }
  }
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] += "…";
  }
  return lines;
}

/**
 * Bold Editorial template — designed for full-bleed hero compositing.
 * When `hasHero` is true the background is transparent (hero goes underneath).
 * When false a dark gradient fills the background as fallback.
 */
function svgTemplate({ title, description, tags = [], hasHero = false }) {
  const accent = "#93c5fd"; // tailwind blue-300

  const titleLines = wrapText(title || SITE_TITLE, 30, 2).map(escapeXML);
  const descLines = description ? wrapText(description, 55, 2).map(escapeXML) : [];

  // Stack text upward from the tag row (y 505-537) so nothing overlaps.
  const lastDescY = tags.length ? 480 : 530;
  const descY = lastDescY - (descLines.length - 1) * 28;
  const lastTitleY = descLines.length ? descY - 40 : lastDescY;
  const titleY = lastTitleY - (titleLines.length - 1) * 60;

  const titleSVG = titleLines
    .map(
      (t, i) =>
        `<text x="60" y="${titleY + i * 60}" font-size="52" font-weight="800" font-family="sans-serif" fill="#ffffff" letter-spacing="-1">${t}</text>`,
    )
    .join("\n");

  const descSVG = descLines
    .map(
      (t, i) =>
        `<text x="60" y="${descY + i * 28}" font-size="20" font-family="sans-serif" fill="rgba(255,255,255,0.75)">${t}</text>`,
    )
    .join("\n");

  let tagX = 60;
  let tagSVG = "";
  for (const t of tags) {
    const w = t.length * 10 + 24;
    if (tagX + w > WIDTH - 60) break;
    tagSVG += `
        <rect x="${tagX}" y="505" width="${w}" height="32" rx="16" fill="rgba(147,197,253,0.2)" stroke="${accent}" stroke-width="1"/>
        <text x="${tagX + w / 2}" y="526" font-size="16" font-family="sans-serif" fill="${accent}" text-anchor="middle">${escapeXML(t)}</text>`;
    tagX += w + 12;
  }

  const fallbackBg = hasHero
    ? ""
    : `<defs>
    <linearGradient id="fallback" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#081019"/>
      <stop offset="100%" stop-color="#0c1425"/>
    </linearGradient>
  </defs>
  <rect width="100%" height="100%" fill="url(#fallback)"/>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
  ${fallbackBg}
  <defs>
    <linearGradient id="overlay" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="rgba(0,0,0,0)"/>
      <stop offset="35%" stop-color="rgba(0,0,0,0.15)"/>
      <stop offset="100%" stop-color="rgba(8,16,25,0.92)"/>
    </linearGradient>
  </defs>
  <rect width="100%" height="100%" fill="url(#overlay)"/>
  <rect x="0" y="0" width="${WIDTH}" height="4" fill="${accent}"/>
  <text x="60" y="50" font-size="18" font-weight="600" font-family="sans-serif" fill="rgba(255,255,255,0.6)">${escapeXML(DOMAIN)}</text>
  ${titleSVG}
  ${descSVG}
  ${tagSVG}
  <rect x="60" y="558" width="80" height="4" rx="2" fill="${accent}"/>
</svg>`;
}

async function generate({ slug, title, description, tags, heroImage, filePath }) {
  const heroAbs = heroImage?.startsWith("/")
    ? path.resolve(ROOT, "public", heroImage.slice(1))
    : heroImage && path.resolve(ROOT, path.dirname(filePath), heroImage);
  const hasHero = heroAbs && fs.existsSync(heroAbs);
  const svg = svgTemplate({ title, description, tags, hasHero });
  const outPath = path.join(OUT_DIR, `${slug}.jpg`);
  const overlaySvg = await sharp(Buffer.from(svg)).png().toBuffer();

  let image = sharp(overlaySvg);
  if (hasHero) {
    const heroBg = await sharp(heroAbs).resize({ width: WIDTH, height: HEIGHT, fit: "cover" }).png().toBuffer();
    image = sharp(heroBg).composite([{ input: overlaySvg, left: 0, top: 0 }]);
  }
  fs.writeFileSync(outPath, await image.jpeg({ quality: 85 }).toBuffer(), { flag: "wx" });
  process.stdout.write(`OG: ${path.basename(outPath)}\n`);
}

export async function generateSocialImages() {
  const posts = JSON.parse(fs.readFileSync(path.join(ROOT, ".astro/social-images.json"), "utf8"));
  // Start clean so images for deleted, renamed, or re-drafted posts don't ship.
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const svg = svgTemplate({ title: SITE_TITLE, hasHero: false });
  await sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toFile(path.join(OUT_DIR, "default.jpg"));
  for (const post of posts) await generate(post);
}

if (import.meta.main) await generateSocialImages();
