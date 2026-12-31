import type { ChannelId } from "./types";

export const PRIMARY_CHANNELS: ChannelId[] = [
  "naver-blog",
  "naver-cafe",
  "instagram",
  "threads",
  "youtube",
  "google-seo",
];

export const CHANNEL_LABEL: Record<ChannelId, string> = {
  "naver-blog": "네이버 블로그",
  "naver-cafe": "네이버 카페",
  instagram: "인스타그램",
  threads: "스레드",
  youtube: "유튜브",
  "google-seo": "구글 SEO",
};
