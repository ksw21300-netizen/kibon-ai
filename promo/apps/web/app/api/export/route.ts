import { NextRequest } from "next/server";
import JSZip from "jszip";
import fs from "node:fs";
import path from "node:path";
import { bad, errorResponse } from "@/lib/api";
import { MEDIA_DIR } from "@/lib/db";
import { getCampaign, listContents } from "@/lib/store";
import { channelName } from "@/lib/channels";
import type { ContentItem } from "@/lib/types";

const GUIDES: Record<string, string> = {
  "naver-blog":
    "네이버 블로그: 제목과 본문을 복사해 글쓰기에 붙여넣고, images 폴더 사진을 본문 흐름에 맞게 첨부하세요. 해시태그는 태그 영역에 넣습니다. 대가성 문구를 지우지 마세요.",
  "naver-cafe":
    "네이버 카페: 카페 홍보 게시판 규칙(제목 양식·링크 허용)을 먼저 확인하고, 카페 톤에 맞게 첫 문단만 살짝 다듬어 게시하세요.",
  instagram:
    "인스타그램: 카드 이미지(4:5)를 순서대로 업로드하고 캡션을 붙여넣으세요. 캡션 첫 1~2줄이 훅입니다.",
  threads: "스레드: 첫 문장을 그대로 올리고, 필요하면 답글로 이어가세요. 이미지는 1장만 사용합니다.",
  youtube:
    "유튜브: meta.json의 제목 3안·썸네일 문구·설명·챕터·태그를 사용하세요. 썸네일 이미지를 업로드하고 대본대로 촬영합니다.",
  "google-seo":
    "구글 SEO: H1~H3 구조를 유지해 워드프레스/랜딩에 게시하고, meta.json의 JSON-LD를 페이지에 삽입하세요. 메타 타이틀·설명도 반영합니다.",
};

function localPath(url: string): string | null {
  if (url.startsWith("/samples/")) {
    const p = path.join(process.cwd(), "public", url);
    return fs.existsSync(p) ? p : null;
  }
  if (url.startsWith("/api/media/")) {
    const p = path.join(MEDIA_DIR, path.basename(url));
    return fs.existsSync(p) ? p : null;
  }
  return null;
}

function addContentToZip(zip: JSZip, content: ContentItem) {
  const folder = zip.folder(`${content.channel}-${content.id.slice(-6)}`)!;
  const tags = content.hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" ");
  folder.file("post.txt", `${content.title}\n\n${content.body}${tags ? `\n\n${tags}` : ""}\n`);
  folder.file(
    "meta.json",
    JSON.stringify(
      {
        channel: content.channel,
        channelName: channelName(content.channel),
        title: content.title,
        hashtags: content.hashtags,
        meta: content.meta,
        images: content.images,
      },
      null,
      2,
    ),
  );
  const imgFolder = folder.folder("images")!;
  content.images.forEach((url, i) => {
    const p = localPath(url);
    if (p) {
      const ext = path.extname(p) || ".png";
      imgFolder.file(`${String(i + 1).padStart(2, "0")}${ext}`, fs.readFileSync(p));
    }
  });
}

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const campaignId = sp.get("campaignId");
    const contentId = sp.get("contentId");
    const zip = new JSZip();
    let baseName = "novis-promo";

    if (contentId) {
      const content = listContents({}).find((c) => c.id === contentId);
      if (!content) return bad("콘텐츠를 찾을 수 없습니다.", 404);
      addContentToZip(zip, content);
      zip.file("README.txt", `${GUIDES[content.channel] ?? "채널 규격에 맞게 게시하세요."}\n\nNOVIS PROMO 내보내기\n`);
      baseName = `novis-${content.channel}-${content.id.slice(-6)}`;
    } else if (campaignId) {
      const campaign = getCampaign(campaignId);
      if (!campaign) return bad("캠페인을 찾을 수 없습니다.", 404);
      const contents = listContents({ campaignId });
      if (!contents.length) return bad("내보낼 콘텐츠가 없습니다.");
      for (const c of contents) addContentToZip(zip, c);
      const guide = [
        `NOVIS PROMO — ${campaign.title} 콘텐츠 팩`,
        `총 ${contents.length}개 콘텐츠`,
        "",
        "채널별 게시 방법:",
        ...Object.entries(GUIDES).map(([ch, g]) => `- ${g}`),
        "",
        "각 폴더의 post.txt(제목+본문+해시태그), meta.json(메타·슬라이드·스크립트·SEO), images(카드/사진)를 사용하세요.",
      ].join("\n");
      zip.file("README.txt", guide);
      baseName = `novis-${campaign.title.replace(/[^\w가-힣]+/g, "-").slice(0, 30)}`;
    } else {
      return bad("campaignId 또는 contentId가 필요합니다.");
    }

    const buf = await zip.generateAsync({ type: "uint8array" });
    const body = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
    return new Response(body, {
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(baseName)}.zip`,
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
