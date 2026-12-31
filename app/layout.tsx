import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "NOVIS CHAT — 내 컴퓨터의 AI",
  description: "Ollama·DeepSeek·Qwen 등 OpenAI 호환 모델과 대화하는 로컬 채팅 앱",
  applicationName: "NOVIS CHAT",
};

export const viewport: Viewport = {
  themeColor: "#ef4b25",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="h-full">{children}</body>
    </html>
  );
}
