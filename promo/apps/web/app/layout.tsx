import type { Metadata, Viewport } from "next";
import "./globals.css";
import AppShell from "@/components/AppShell";

export const metadata: Metadata = {
  title: "NOVIS PROMO — AI 홍보 마케팅 OS",
  description:
    "상품 하나로 네이버 블로그·카페·인스타그램·스레드·유튜브·구글 SEO까지. 만들고, 검수하고, 자동 배포하고, 성과로 학습하는 AI 홍보 플랫폼.",
  applicationName: "NOVIS PROMO",
};

export const viewport: Viewport = {
  themeColor: "#171614",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
