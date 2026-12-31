"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  BarChart3,
  Building2,
  LayoutDashboard,
  Megaphone,
  Package,
  Send,
  Settings,
  Sparkles,
  Zap,
  Circle,
} from "lucide-react";

interface ClientOption {
  id: string;
  name: string;
}

const NAV = [
  { href: "/", label: "대시보드", icon: LayoutDashboard },
  { href: "/clients", label: "고객사", icon: Building2 },
  { href: "/assets", label: "상품·자산", icon: Package },
  { href: "/campaigns", label: "캠페인", icon: Megaphone },
  { href: "/studio", label: "콘텐츠 스튜디오", icon: Sparkles },
  { href: "/publish", label: "배포 센터", icon: Send },
  { href: "/analytics", label: "성과 분석", icon: BarChart3 },
  { href: "/settings", label: "설정", icon: Settings },
];

export default function Sidebar({
  clients,
  currentClientId,
  aiLabel,
  aiConfigured,
  autoEnabled,
}: {
  clients: ClientOption[];
  currentClientId: string;
  aiLabel: string;
  aiConfigured: boolean;
  autoEnabled: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [auto, setAuto] = useState(autoEnabled);
  const [busy, setBusy] = useState(false);

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");

  async function switchClient(id: string) {
    await fetch("/api/select-client", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ clientId: id }),
    });
    startTransition(() => router.refresh());
  }

  async function toggleAuto() {
    setBusy(true);
    const next = !auto;
    try {
      await fetch("/api/auto", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "toggle", enabled: next }),
      });
      setAuto(next);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="bg-[#151412] text-[#f5f2ec] md:fixed md:inset-y-0 md:left-0 md:z-30 md:flex md:w-[256px] md:flex-col">
      <div className="flex items-center justify-between px-5 pt-5 pb-4 md:block">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-lg font-black text-white shadow-[0_6px_16px_rgba(239,75,37,0.35)]">
            N
          </span>
          <span>
            <span className="block text-[15px] font-extrabold tracking-tight leading-none">NOVIS PROMO</span>
            <span className="mt-1 block text-[10.5px] font-semibold tracking-[0.08em] text-[#8f897f]">
              AI 홍보 마케팅 OS
            </span>
          </span>
        </Link>
      </div>

      <div className="hidden px-4 pb-4 md:block">
        <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5">
          <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold tracking-wider text-[#8f897f]">
            <span>고객사</span>
            <Link href="/clients" className="text-[#c7c1b6] hover:text-white">
              관리 →
            </Link>
          </div>
          <select
            value={currentClientId}
            onChange={(e) => switchClient(e.target.value)}
            disabled={pending}
            className="w-full cursor-pointer rounded-lg border-0 bg-transparent p-0 text-[13.5px] font-bold text-white outline-none"
          >
            {clients.map((c) => (
              <option key={c.id} value={c.id} className="text-ink">
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-1 md:flex-col md:gap-0.5 md:overflow-visible md:px-3">
        {NAV.map((item) => {
          const active = isActive(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-semibold transition-colors ${
                active
                  ? "bg-accent text-white shadow-[0_6px_14px_rgba(239,75,37,0.28)]"
                  : "text-[#b8b2a7] hover:bg-white/[0.06] hover:text-white"
              }`}
            >
              <Icon size={17} strokeWidth={2.2} />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="hidden px-4 pb-4 md:block">
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Zap size={15} className={auto ? "text-[#ff8a5c]" : "text-[#7d776d]"} />
              <span className="text-[13px] font-bold">자동 운영</span>
            </div>
            <button
              type="button"
              onClick={toggleAuto}
              disabled={busy}
              aria-label="자동 운영 전환"
              className={`relative h-6 w-11 rounded-full transition-colors ${auto ? "bg-accent" : "bg-white/15"} disabled:opacity-50`}
            >
              <span
                className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${auto ? "left-[22px]" : "left-0.5"}`}
              />
            </button>
          </div>
          <div className="mt-2 text-[11.5px] leading-relaxed text-[#969084]">
            {auto ? "켜짐 · 45초마다 자동 점검·생성·배포" : "꺼짐 · 배포 센터에서 언제든 켤 수 있어요"}
          </div>
          <Link
            href="/publish"
            className="mt-2.5 block rounded-lg bg-white/[0.07] px-2.5 py-1.5 text-center text-[11.5px] font-bold text-[#e8e3da] hover:bg-white/[0.12]"
          >
            자동 운영 제어 →
          </Link>
        </div>

        <Link
          href="/settings"
          className="mt-3 flex items-center gap-2 rounded-xl px-2.5 py-2 text-[11.5px] font-semibold text-[#9c968b] hover:text-white"
        >
          <Circle size={7} fill={aiConfigured ? "#34d399" : "#f59e0b"} strokeWidth={0} />
          <span className="truncate">{aiLabel}</span>
        </Link>
        <div className="px-2.5 pt-1 text-[10px] font-semibold tracking-wide text-[#5f5a52]">
          v0.1 · Phase 1+ · NOVIS PROMO
        </div>
      </div>
    </aside>
  );
}
