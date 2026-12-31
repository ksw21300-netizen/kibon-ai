import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";
import { MEDIA_DIR } from "./db";
import type { Asset, ChannelId, ContentMeta, SlideSpec } from "./types";

function xml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function resolveImagePath(url: string): string | null {
  if (!url) return null;
  if (url.startsWith("/api/media/")) {
    const name = path.basename(url);
    const p = path.join(MEDIA_DIR, name);
    return fs.existsSync(p) ? p : null;
  }
  if (url.startsWith("/")) {
    const p = path.join(process.cwd(), "public", url.replace(/^\/+/, ""));
    return fs.existsSync(p) ? p : null;
  }
  return fs.existsSync(url) ? url : null;
}

function wrapText(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  for (const rawLine of text.split("\n")) {
    const words = rawLine.trim().split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push("");
      continue;
    }
    let line = "";
    for (const w of words) {
      const candidate = line ? `${line} ${w}` : w;
      if (candidate.length <= maxChars) {
        line = candidate;
      } else {
        if (line) lines.push(line);
        if (w.length > maxChars) {
          let rest = w;
          while (rest.length > maxChars) {
            lines.push(rest.slice(0, maxChars));
            rest = rest.slice(maxChars);
          }
          line = rest;
        } else {
          line = w;
        }
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

interface CardOptions {
  filename: string;
  width: number;
  height: number;
  photoUrl?: string | null;
  badge?: string;
  headline: string;
  sub?: string;
  footer?: string;
}

export async function makeCard(opts: CardOptions): Promise<string> {
  const { filename, width, height } = opts;
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  const outPath = path.join(MEDIA_DIR, filename);
  const photoPath = opts.photoUrl ? resolveImagePath(opts.photoUrl) : null;

  let base: Buffer;
  if (photoPath) {
    base = await sharp(photoPath)
      .resize(width, height, { fit: "cover", position: "attention" })
      .modulate({ brightness: 0.98, saturation: 1.04 })
      .toBuffer();
  } else {
    base = await sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffb347"/><stop offset="1" stop-color="#ef4b25"/></linearGradient></defs><rect width="${width}" height="${height}" fill="url(#g)"/></svg>`,
      ),
    )
      .png()
      .toBuffer();
  }

  const pad = Math.round(width * 0.07);
  const headSize = Math.round(Math.min(width, height) * 0.088);
  const maxChars = Math.max(7, Math.floor((width - pad * 2) / (headSize * 0.96)));
  const headLines = wrapText(opts.headline, maxChars).slice(0, 3);
  const lineHeight = Math.round(headSize * 1.16);
  const subSize = Math.round(headSize * 0.36);
  const subWrapped = opts.sub ? wrapText(opts.sub, Math.floor((width - pad * 2) / (subSize * 0.95))).slice(0, 2) : [];
  const bottomPad = Math.round(height * 0.075);

  const subBlock = subWrapped.length * Math.round(subSize * 1.35);
  const headBlock = headLines.length * lineHeight;
  const headStartY = height - bottomPad - (opts.footer ? Math.round(height * 0.055) : 0) - subBlock - headBlock + headSize * 0.82;
  const subStartY = headStartY + (headLines.length - 1) * lineHeight + Math.round(headSize * 0.55);

  const badge = opts.badge || "";
  const badgeSize = Math.round(headSize * 0.32);
  const badgeW = Math.max(120, badge.length * badgeSize * 0.92 + 44);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs>
      <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#000" stop-opacity="0.18"/>
        <stop offset="0.4" stop-color="#000" stop-opacity="0.05"/>
        <stop offset="0.65" stop-color="#0b0703" stop-opacity="0.52"/>
        <stop offset="1" stop-color="#0b0703" stop-opacity="0.88"/>
      </linearGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="url(#shade)"/>
    ${badge ? `<rect x="${pad}" y="${pad}" width="${badgeW}" height="${Math.round(badgeSize * 1.9)}" rx="${Math.round(badgeSize)}" fill="#0f0d0b" opacity="0.72"/><text x="${pad + badgeW / 2}" y="${pad + badgeSize * 1.28}" text-anchor="middle" font-family="Noto Sans KR, sans-serif" font-size="${badgeSize}" font-weight="800" fill="#fff7ea">${xml(badge)}</text>` : ""}
    ${headLines
      .map(
        (line, i) =>
          `<text x="${pad}" y="${headStartY + i * lineHeight}" font-family="Noto Sans KR, sans-serif" font-size="${headSize}" font-weight="900" fill="#ffffff" letter-spacing="-1">${xml(line)}</text>`,
      )
      .join("")}
    ${subWrapped
      .map(
        (line, i) =>
          `<text x="${pad}" y="${subStartY + i * Math.round(subSize * 1.35)}" font-family="Noto Sans KR, sans-serif" font-size="${subSize}" font-weight="500" fill="#fff7ea" opacity="0.92">${xml(line)}</text>`,
      )
      .join("")}
    ${opts.footer ? `<text x="${pad}" y="${height - bottomPad}" font-family="Noto Sans KR, sans-serif" font-size="${Math.round(subSize * 0.82)}" font-weight="700" fill="#ffd9a8" letter-spacing="0.5">${xml(opts.footer)}</text>` : ""}
    <rect x="${pad}" y="${height - bottomPad - (opts.footer ? Math.round(height * 0.05) : 0) + 14}" width="${Math.round(width * 0.1)}" height="6" rx="3" fill="#ff8a3c"/>
  </svg>`;

  await sharp(base)
    .composite([{ input: Buffer.from(svg) }])
    .png({ compressionLevel: 8 })
    .toFile(outPath);

  return `/api/media/${filename}`;
}

export async function generateImagesForContent(
  content: { id: string; channel: ChannelId; title: string; meta: ContentMeta },
  asset: Asset,
): Promise<string[]> {
  const photos = asset.images.filter(Boolean);
  const brand = asset.name;
  const pickPhoto = (i: number) => (photos.length ? photos[i % photos.length] : null);
  const slides: SlideSpec[] =
    content.meta.slides && content.meta.slides.length
      ? content.meta.slides
      : [{ badge: brand, headline: content.title, sub: asset.usps[0] || asset.description }];

  if (content.channel === "instagram") {
    const out: string[] = [];
    const list = slides.slice(0, 4);
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      out.push(
        await makeCard({
          filename: `ig-${content.id}-${i + 1}.png`,
          width: 1080,
          height: 1350,
          photoUrl: pickPhoto(i),
          badge: s.badge || brand,
          headline: s.headline,
          sub: s.sub,
          footer: i === list.length - 1 ? asset.links[0] || asset.price || "" : undefined,
        }),
      );
    }
    return out;
  }

  if (content.channel === "threads") {
    const s = slides[0];
    return [
      await makeCard({
        filename: `th-${content.id}.png`,
        width: 1080,
        height: 1350,
        photoUrl: pickPhoto(0),
        badge: s.badge || brand,
        headline: s.headline || content.title,
        sub: s.sub,
        footer: asset.price || "",
      }),
    ];
  }

  if (content.channel === "youtube") {
    return [
      await makeCard({
        filename: `yt-${content.id}.png`,
        width: 1280,
        height: 720,
        photoUrl: pickPhoto(0),
        badge: brand,
        headline: content.meta.thumbnailText || content.title,
        sub: asset.usps[0],
        footer: asset.price ? `${asset.price} · 솔직 리뷰` : "솔직 리뷰",
      }),
    ];
  }

  if (content.channel === "google-seo") {
    return [
      await makeCard({
        filename: `seo-${content.id}.png`,
        width: 1200,
        height: 630,
        photoUrl: pickPhoto(0),
        badge: "GUIDE",
        headline: content.meta.keyword || content.title,
        sub: asset.usps[0],
      }),
    ];
  }

  if (content.channel === "naver-cafe") {
    const card = await makeCard({
      filename: `cafe-${content.id}.png`,
      width: 1080,
      height: 1080,
      photoUrl: pickPhoto(1),
      badge: brand,
      headline: slides[0]?.headline || content.title,
      sub: asset.usps[0],
    });
    return [card, ...photos.slice(0, 1)];
  }

  // naver-blog
  const card = await makeCard({
    filename: `blog-${content.id}.png`,
    width: 1080,
    height: 1080,
    photoUrl: pickPhoto(0),
    badge: brand,
    headline: content.title,
    sub: asset.usps[0],
    footer: asset.price || "",
  });
  return [card, ...photos.slice(0, 2)];
}
