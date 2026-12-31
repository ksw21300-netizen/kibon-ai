import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const IMAGE_PRESETS = [
  "tough",
  "dramatic",
  "vivid",
  "warm",
  "cool",
  "bw",
  "vintage",
  "soft",
  "clean",
] as const;
export type ImagePreset = (typeof IMAGE_PRESETS)[number];

export const IMAGE_PRESET_LABELS: Record<ImagePreset, string> = {
  tough: "터프/드라마틱",
  dramatic: "강렬하게",
  vivid: "선명하게",
  warm: "따뜻하게",
  cool: "차갑게",
  bw: "흑백",
  vintage: "빈티지",
  soft: "부드럽게",
  clean: "깔끔하게",
};

const LOCAL_PROMPTS: Record<string, string> = {
  tough: "Make this photo look tough and dramatic: strong contrast, rich colors, crisp details, subtle dark vignette.",
  dramatic: "Make this photo dramatic and cinematic: high contrast, deep shadows, vivid colors, strong vignette.",
  vivid: "Make this photo vivid and colorful: boost saturation and clarity while keeping it natural.",
  warm: "Give this photo a warm, golden-hour tone with gentle brightness.",
  cool: "Give this photo a cool, crisp blue tone.",
  bw: "Convert this photo to a dramatic black and white image with rich contrast.",
  vintage: "Give this photo a faded vintage film look: warm tones, lifted blacks, soft grain and vignette.",
  soft: "Give this photo a soft, gentle, bright look with lower contrast.",
  clean: "Clean up this photo: balanced contrast, natural color, sharper details.",
};

export type ImageEditBackend = "filter" | "local";

export type ImageEditOptions = {
  preset?: string;
  prompt?: string;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  sharpness?: number;
  warmth?: number;
  vignette?: number;
  grain?: number;
  fade?: number;
  grayscale?: boolean;
  backend?: ImageEditBackend;
  endpoint?: string;
  model?: string;
  uploadsDir?: string;
  root?: string;
  /** Image to use when imageArg is missing or cannot be found (e.g. most recent attached image). */
  fallbackImage?: string;
};

export type ImageEditResult = {
  url: string;
  file: string;
  engine: ImageEditBackend;
  preset: string;
  note?: string;
  width?: number;
  height?: number;
  applied?: Record<string, number>;
};

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp)$/i;

export function pythonBin(root = process.cwd()): string {
  if (process.env.KIBON_PYTHON) return process.env.KIBON_PYTHON;
  const venv = path.join(root, ".venv", "bin", "python");
  return fs.existsSync(venv) ? venv : "python3";
}

/** Resolve an uploaded image name (or /api/uploads URL / markdown) inside data/uploads. */
export function resolveUploadImage(imageArg: string, uploadsDir: string): { name: string; full: string } {
  const raw = String(imageArg ?? "").trim();
  let name = raw;
  const md = raw.match(/\]\((\/api\/uploads\/[^)]+)\)/);
  if (md) name = md[1];
  const url = name.match(/\/api\/uploads\/([^/?#\s)]+)/);
  if (url) name = url[1];
  name = decodeURIComponent(name.split(/[?#]/)[0]).replace(/^\/+/, "");
  name = path.basename(name);

  if (!name || !IMAGE_EXT.test(name)) {
    const available = listUploadImages(uploadsDir);
    throw new Error(
      `이미지 파일 이름이 필요합니다.${available.length ? ` 첨부된 이미지: ${available.join(", ")}` : " 먼저 이미지를 첨부하세요."}`,
    );
  }
  const full = path.join(uploadsDir, name);
  if (!full.startsWith(uploadsDir + path.sep) || !fs.existsSync(full)) {
    const available = listUploadImages(uploadsDir);
    throw new Error(
      `이미지를 찾을 수 없습니다: ${name}.${available.length ? ` 첨부된 이미지: ${available.join(", ")}` : ""}`,
    );
  }
  return { name, full };
}

function listUploadImages(uploadsDir: string): string[] {
  try {
    return fs
      .readdirSync(uploadsDir)
      .filter((n) => IMAGE_EXT.test(n) && !n.startsWith("edit-"))
      .slice(-8);
  } catch {
    return [];
  }
}

function mimeForImage(file: string): string {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  if (ext === ".bmp") return "image/bmp";
  return "image/png";
}

function pickCustom(opts: ImageEditOptions): Record<string, number> {
  const out: Record<string, number> = {};
  for (const key of ["brightness", "contrast", "saturation", "sharpness", "warmth", "vignette", "grain", "fade"] as const) {
    const value = opts[key];
    if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
  }
  return out;
}

/** Apply a Pillow filter (preset and/or fine adjustments) and write to outputPath. */
export async function runFilterEdit(
  inputPath: string,
  outputPath: string,
  preset: string,
  custom: Record<string, unknown>,
  root = process.cwd(),
): Promise<{ width: number; height: number; applied: Record<string, number> }> {
  const script = path.join(root, "scripts", "edit_image.py");
  const args = [script, inputPath, outputPath];
  if (preset) args.push("--preset", preset);
  args.push("--params", JSON.stringify(custom));
  let stdout = "";
  try {
    const result = await execFileAsync(pythonBin(root), args, { timeout: 45_000, maxBuffer: 1024 * 1024 });
    stdout = result.stdout;
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string; message?: string };
    const line = (err.stdout ?? "").trim().split("\n").pop() ?? "";
    try {
      const parsed = JSON.parse(line) as { error?: string };
      if (parsed.error) throw new Error(parsed.error);
    } catch (inner) {
      if (inner instanceof Error && inner.message && !inner.message.includes("Unexpected")) throw inner;
    }
    if (/No module named ['"]?PIL/i.test(err.stderr ?? "")) {
      throw new Error("Pillow가 설치되지 않았습니다. 프로젝트 폴더에서 `npm run setup:python` 을 한 번 실행하세요.");
    }
    throw new Error(err.message ?? "이미지 보정에 실패했습니다.");
  }
  try {
    const parsed = JSON.parse(stdout.trim().split("\n").pop() ?? "{}") as {
      ok?: boolean;
      error?: string;
      width?: number;
      height?: number;
      applied?: Record<string, number>;
    };
    if (!parsed.ok) throw new Error(parsed.error || "이미지 보정에 실패했습니다.");
    return { width: parsed.width ?? 0, height: parsed.height ?? 0, applied: parsed.applied ?? {} };
  } catch (error) {
    if (error instanceof Error && error.message !== "Unexpected end of JSON input") throw error;
    throw new Error("이미지 보정 결과를 읽지 못했습니다.");
  }
}

async function runLocalImageEdit(opts: {
  inputPath: string;
  endpoint: string;
  model?: string;
  prompt: string;
  outputDir: string;
}): Promise<{ url: string; file: string }> {
  const base = opts.endpoint.replace(/\/+$/, "");
  const url = `${base}/images/edits`;
  const form = new FormData();
  const buf = fs.readFileSync(opts.inputPath);
  form.append("image", new Blob([buf], { type: mimeForImage(opts.inputPath) }), path.basename(opts.inputPath));
  form.append("prompt", opts.prompt);
  if (opts.model) form.append("model", opts.model);
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", body: form, signal: AbortSignal.timeout(180_000) });
  } catch {
    throw new Error(`로컬 이미지 서버(${base})에 연결할 수 없습니다.`);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`로컬 이미지 서버 오류 (${res.status}): ${text.slice(0, 160)}`);
  }
  const data = (await res.json()) as { data?: { b64_json?: string; url?: string }[] };
  const item = data.data?.[0];
  if (!item || (!item.b64_json && !item.url)) throw new Error("로컬 이미지 서버 응답에 이미지가 없습니다.");

  let imageBuf: Buffer;
  let ext = "png";
  if (item.b64_json) {
    imageBuf = Buffer.from(item.b64_json, "base64");
  } else if (item.url && item.url.startsWith("data:")) {
    const match = item.url.match(/^data:image\/(\w+);base64,(.*)$/);
    if (!match) throw new Error("로컬 이미지 서버의 data URL 형식이 올바르지 않습니다.");
    ext = match[1] === "jpeg" ? "jpg" : match[1];
    imageBuf = Buffer.from(match[2], "base64");
  } else if (item.url) {
    try {
      const imgRes = await fetch(item.url, { signal: AbortSignal.timeout(60_000) });
      if (!imgRes.ok) throw new Error(`HTTP ${imgRes.status}`);
      const type = imgRes.headers.get("content-type") ?? "";
      if (type.includes("jpeg")) ext = "jpg";
      else if (type.includes("webp")) ext = "webp";
      imageBuf = Buffer.from(await imgRes.arrayBuffer());
    } catch (error) {
      throw new Error(`로컬 이미지 서버의 결과 URL을 받지 못했습니다: ${error instanceof Error ? error.message : error}`);
    }
  } else {
    throw new Error("로컬 이미지 서버 응답에 이미지가 없습니다.");
  }

  const file = `edit-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  fs.writeFileSync(path.join(opts.outputDir, file), imageBuf);
  return { url: `/api/uploads/${file}`, file };
}

/** Edit an uploaded image: Pillow filter (default) or optional local image-edit model (falls back to filter). */
export async function editImage(imageArg: string, options: ImageEditOptions = {}): Promise<ImageEditResult> {
  const root = options.root ?? process.cwd();
  const uploadsDir = options.uploadsDir ?? path.join(root, "data", "uploads");
  fs.mkdirSync(uploadsDir, { recursive: true });
  let input: { name: string; full: string };
  try {
    input = resolveUploadImage(imageArg, uploadsDir);
  } catch (error) {
    if (options.fallbackImage) {
      input = resolveUploadImage(options.fallbackImage, uploadsDir);
    } else {
      throw error;
    }
  }

  let preset = String(options.preset ?? "").trim().toLowerCase();
  if (preset && !(IMAGE_PRESETS as readonly string[]).includes(preset)) {
    throw new Error(`알 수 없는 프리셋: ${preset}. 사용 가능: ${IMAGE_PRESETS.join(", ")}`);
  }
  const custom = pickCustom(options);
  if (options.grayscale) custom.grayscale = 1;
  const hasCustom = Object.keys(custom).length > 0;
  if (!preset && !hasCustom) preset = "clean";

  const makeFilter = async (presetForFilter: string) => {
    const ext = "jpg";
    const file = `edit-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const outputPath = path.join(uploadsDir, file);
    const result = await runFilterEdit(input.full, outputPath, presetForFilter, custom, root);
    return {
      url: `/api/uploads/${file}`,
      file,
      engine: "filter" as const,
      preset: presetForFilter || "none",
      width: result.width,
      height: result.height,
      applied: result.applied,
    };
  };

  if (options.backend === "local" && options.endpoint) {
    const prompt =
      String(options.prompt ?? "").trim() ||
      LOCAL_PROMPTS[preset] ||
      (hasCustom ? `Retouch this photo: ${JSON.stringify(custom)}` : "Retouch this photo naturally.");
    try {
      const local = await runLocalImageEdit({
        inputPath: input.full,
        endpoint: options.endpoint,
        model: options.model,
        prompt,
        outputDir: uploadsDir,
      });
      return { ...local, engine: "local", preset: preset || "custom" };
    } catch (error) {
      const fallback = await makeFilter(preset);
      return {
        ...fallback,
        note: `로컬 이미지 모델을 사용하지 못해 필터로 대체했습니다 (${error instanceof Error ? error.message : String(error)})`,
      };
    }
  }

  return makeFilter(preset);
}
