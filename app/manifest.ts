import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Kibon Chat",
    short_name: "Kibon",
    description: "Ollama · DeepSeek · Qwen 등 OpenAI 호환 모델과 대화하는 로컬 채팅 앱",
    start_url: "/",
    display: "standalone",
    background_color: "#f6f5f2",
    theme_color: "#c2410c",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
