import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "NOVIS CHAT",
    short_name: "NOVIS CHAT",
    description: "Ollama · DeepSeek · Qwen 등 OpenAI 호환 모델과 대화하는 로컬 채팅 앱",
    start_url: "/",
    display: "standalone",
    share_target: {
      action: "/api/share-target",
      method: "POST",
      enctype: "multipart/form-data",
      params: {
        title: "title",
        text: "text",
        url: "url",
        files: [
          {
            name: "files",
            accept: ["image/*", "application/pdf", "text/*", ".docx", ".xlsx", ".md", ".csv", ".json"],
          },
        ],
      },
    },
    background_color: "#f7f6f2",
    theme_color: "#ef4b25",
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
