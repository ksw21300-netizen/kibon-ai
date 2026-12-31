// 샘플 상품(청귤하루) 이미지 생성 — sharp로 SVG를 PNG로 렌더링
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";

const outDir = path.join(process.cwd(), "public", "samples");
fs.mkdirSync(outDir, { recursive: true });

const FONT = "Noto Sans KR";

const citrus = (cx, cy, r, rot = 0) => `
  <g transform="translate(${cx} ${cy}) rotate(${rot})">
    <circle r="${r}" fill="#ff8a1f"/>
    <circle r="${r}" fill="url(#citrusGrad)"/>
    <circle r="${r * 0.86}" fill="#ffb347"/>
    <g stroke="#ff8a1f" stroke-width="${r * 0.05}" opacity=".65">
      ${Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4;
        return `<line x1="0" y1="0" x2="${Math.cos(a) * r * 0.84}" y2="${Math.sin(a) * r * 0.84}"/>`;
      }).join("")}
    </g>
    <circle r="${r * 0.12}" fill="#fff3dd" opacity=".85"/>
  </g>`;

const leaf = (x, y, scale = 1, rot = 0, color = "#3f7d3a") => `
  <g transform="translate(${x} ${y}) rotate(${rot}) scale(${scale})">
    <path d="M0 0 C 24 -30 70 -34 96 -8 C 68 22 24 20 0 0 Z" fill="${color}"/>
    <path d="M6 -2 C 32 -10 60 -12 86 -8" stroke="#2c5a29" stroke-width="2.5" fill="none" opacity=".6"/>
  </g>`;

const jar = (cx, cy, scale = 1) => `
  <g transform="translate(${cx} ${cy}) scale(${scale})">
    <ellipse cx="0" cy="310" rx="190" ry="34" fill="#6b3a12" opacity=".18"/>
    <rect x="-160" y="-150" width="320" height="430" rx="64" fill="#fff8ea" opacity=".92"/>
    <rect x="-144" y="-128" width="288" height="390" rx="52" fill="url(#jamGrad)"/>
    <path d="M-130 -40 C -40 -70 60 -20 136 -52 L136 90 C 70 118 -50 88 -130 118 Z" fill="#ffb02e" opacity=".55"/>
    <circle cx="-70" cy="40" r="10" fill="#fff1c9" opacity=".75"/>
    <circle cx="54" cy="-58" r="6" fill="#fff1c9" opacity=".6"/>
    <circle cx="76" cy="122" r="8" fill="#fff1c9" opacity=".55"/>
    <rect x="-176" y="-196" width="352" height="72" rx="30" fill="#5b3a1e"/>
    <rect x="-150" y="-206" width="300" height="26" rx="13" fill="#8a5a2e"/>
    <rect x="-142" y="-96" width="284" height="196" rx="26" fill="#fffdf6" stroke="#e9d9bd" stroke-width="3"/>
    <text x="0" y="-34" text-anchor="middle" font-family="${FONT}" font-size="20" letter-spacing="5" fill="#c56a1a" font-weight="700">JEJU CHEONGGYUL</text>
    <text x="0" y="24" text-anchor="middle" font-family="${FONT}" font-size="58" font-weight="900" fill="#3d2a16">청귤하루</text>
    <line x1="-88" y1="48" x2="88" y2="48" stroke="#e3cba6" stroke-width="2"/>
    <text x="0" y="82" text-anchor="middle" font-family="${FONT}" font-size="21" font-weight="600" fill="#7a6142">제주 청귤 수제청 · 500g</text>
    <rect x="-126" y="-108" width="26" height="360" rx="13" fill="#fff" opacity=".2"/>
  </g>`;

const svgDefs = `
  <defs>
    <linearGradient id="citrusGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffc35c"/><stop offset="1" stop-color="#ff7a00"/>
    </linearGradient>
    <linearGradient id="jamGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffc247"/><stop offset=".55" stop-color="#ff9a1f"/><stop offset="1" stop-color="#f27a12"/>
    </linearGradient>
  </defs>`;

/* 1. hero */
const hero = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200">
  ${svgDefs}
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fff7e8"/><stop offset=".55" stop-color="#ffe6bd"/><stop offset="1" stop-color="#ffd096"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="1200" fill="url(#bg)"/>
  <circle cx="980" cy="180" r="230" fill="#fff1cf" opacity=".7"/>
  <circle cx="980" cy="180" r="150" fill="#ffe1a3" opacity=".8"/>
  <path d="M0 900 C 220 780 420 850 620 920 C 820 990 1030 900 1200 840 L1200 1200 L0 1200 Z" fill="#ffb65c" opacity=".45"/>
  <path d="M0 1010 C 260 930 500 1000 760 1050 C 960 1088 1100 1030 1200 990 L1200 1200 L0 1200 Z" fill="#ff9d33" opacity=".35"/>
  <text x="80" y="120" font-family="${FONT}" font-size="24" font-weight="800" letter-spacing="6" fill="#b9641d">JEJU · HANDMADE · SINCE 2021</text>
  <text x="80" y="212" font-family="${FONT}" font-size="84" font-weight="900" fill="#3b2614">제주 청귤을</text>
  <text x="80" y="304" font-family="${FONT}" font-size="84" font-weight="900" fill="#e85d04">한 병에 담았어요</text>
  <text x="82" y="362" font-family="${FONT}" font-size="27" font-weight="500" fill="#7d5b36">통째로 저온 숙성한 수제청 · 방부제·색소·향료 무첨가</text>
  <circle cx="690" cy="670" r="330" fill="#fff6e4" opacity=".75"/>
  <ellipse cx="660" cy="1010" rx="430" ry="70" fill="#a35b16" opacity=".16"/>
  ${jar(650, 640, 1.42)}
  ${citrus(290, 930, 86, 12)}
  ${citrus(1010, 910, 96, -18)}
  ${citrus(940, 1040, 54, 30)}
  ${leaf(880, 640, 1.0, -24)}
  ${leaf(820, 700, 0.8, 18, "#4f9147")}
  ${leaf(300, 760, 0.9, -140, "#4f9147")}
  <rect x="80" y="1084" width="290" height="54" rx="27" fill="#3b2614"/>
  <text x="225" y="1119" text-anchor="middle" font-family="${FONT}" font-size="22" font-weight="700" fill="#fff7e8">청귤하루 · 500g · 19,900원</text>
</svg>`;

/* 2. drink */
const drink = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200">
  ${svgDefs}
  <defs>
    <linearGradient id="bg2" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#eef9f0"/><stop offset=".6" stop-color="#d8f0dc"/><stop offset="1" stop-color="#bfe4c6"/>
    </linearGradient>
    <linearGradient id="tea" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffe08a" stop-opacity=".95"/><stop offset=".5" stop-color="#ffb13b" stop-opacity=".92"/><stop offset="1" stop-color="#f08a16" stop-opacity=".95"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="1200" fill="url(#bg2)"/>
  <circle cx="960" cy="220" r="260" fill="#ffffff" opacity=".45"/>
  <circle cx="180" cy="980" r="220" fill="#a9dab2" opacity=".4"/>
  <ellipse cx="600" cy="1085" rx="330" ry="46" fill="#3b6b41" opacity=".16"/>
  <g transform="translate(600 600)">
    <path d="M-210 -300 L210 -300 L172 360 C 168 410 120 440 0 440 C -120 440 -168 410 -172 360 Z" fill="#ffffff" opacity=".55" stroke="#fff" stroke-width="10"/>
    <path d="M-180 -40 L180 -40 L164 340 C 160 385 115 408 0 408 C -115 408 -160 385 -164 340 Z" fill="url(#tea)"/>
    <rect x="-178" y="-190" width="356" height="150" rx="16" fill="#ffd777" opacity=".8"/>
    <g fill="#ffffff" opacity=".62">
      <rect x="-120" y="-170" width="92" height="92" rx="18" transform="rotate(-12 -74 -124)"/>
      <rect x="10" y="-160" width="86" height="86" rx="16" transform="rotate(14 53 -117)"/>
      <rect x="-60" y="-60" width="80" height="80" rx="16" transform="rotate(20 -20 -20)"/>
    </g>
    <path d="M80 -330 L150 -580" stroke="#e85d04" stroke-width="26" stroke-linecap="round"/>
    <path d="M-210 -300 Q 0 -350 210 -300" stroke="#ffffff" stroke-width="14" fill="none" opacity=".8"/>
    <rect x="-168" y="60" width="28" height="260" rx="14" fill="#fff" opacity=".28"/>
  </g>
  ${citrus(310, 360, 104, 20)}
  ${leaf(360, 300, 1.0, -36)}
  ${citrus(900, 880, 122, -8)}
  ${citrus(820, 1010, 58, 22)}
  ${leaf(880, 760, 1.0, 200, "#3f7d3a")}
  <text x="80" y="130" font-family="${FONT}" font-size="24" font-weight="800" letter-spacing="6" fill="#2f6b3b">HOME CAFE · 30 SECONDS</text>
  <text x="80" y="222" font-family="${FONT}" font-size="78" font-weight="900" fill="#1e3d24">물 1 : 청 1</text>
  <text x="80" y="310" font-family="${FONT}" font-size="78" font-weight="900" fill="#e85d04">30초면 완성</text>
  <text x="82" y="368" font-family="${FONT}" font-size="26" font-weight="500" fill="#3f6b47">탄산수·우유·요거트에도 잘 어울려요</text>
</svg>`;

/* 3. farm */
const farm = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200">
  ${svgDefs}
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#cde9ff"/><stop offset=".55" stop-color="#eaf6ff"/><stop offset=".62" stop-color="#ffe9c2"/><stop offset="1" stop-color="#ffd59a"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="1200" fill="url(#sky)"/>
  <circle cx="920" cy="250" r="120" fill="#ffd45e"/>
  <circle cx="920" cy="250" r="170" fill="#ffd45e" opacity=".25"/>
  <ellipse cx="300" cy="220" rx="170" ry="42" fill="#fff" opacity=".8"/>
  <ellipse cx="390" cy="200" rx="120" ry="44" fill="#fff" opacity=".85"/>
  <ellipse cx="720" cy="340" rx="140" ry="34" fill="#fff" opacity=".7"/>
  <path d="M0 610 C 220 480 380 520 560 590 C 760 668 980 560 1200 500 L1200 1200 L0 1200 Z" fill="#7fbf7a"/>
  <path d="M0 760 C 260 660 520 740 760 790 C 940 828 1080 800 1200 760 L1200 1200 L0 1200 Z" fill="#5aa458"/>
  <path d="M0 920 C 300 860 620 900 880 950 C 1020 976 1130 960 1200 940 L1200 1200 L0 1200 Z" fill="#3e8443"/>
  <g>
    <rect x="180" y="640" width="26" height="190" rx="12" fill="#7a4b24"/>
    <circle cx="193" cy="610" r="118" fill="#2f7a3a"/>
    <circle cx="120" cy="660" r="74" fill="#3a8b45"/>
    <circle cx="270" cy="650" r="80" fill="#3a8b45"/>
    ${Array.from({ length: 16 }, (_, i) => {
      const a = (i * 2.4) % 6.28;
      const rr = 30 + ((i * 37) % 80);
      const x = 193 + Math.cos(a) * rr;
      const y = 610 + Math.sin(a) * rr * 0.85;
      return `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="14" fill="#ff9a1f"/>`;
    }).join("")}
  </g>
  <g>
    <rect x="870" y="690" width="24" height="170" rx="11" fill="#7a4b24"/>
    <circle cx="882" cy="660" r="105" fill="#33803d"/>
    <circle cx="820" cy="700" r="66" fill="#3f9149"/>
    <circle cx="945" cy="700" r="70" fill="#3f9149"/>
    ${Array.from({ length: 14 }, (_, i) => {
      const a = (i * 2.7) % 6.28;
      const rr = 28 + ((i * 43) % 70);
      const x = 882 + Math.cos(a) * rr;
      const y = 660 + Math.sin(a) * rr * 0.85;
      return `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="13" fill="#ffa52f"/>`;
    }).join("")}
  </g>
  <ellipse cx="600" cy="1000" rx="270" ry="38" fill="#1f4d22" opacity=".25"/>
  <g transform="translate(600 880)">
    <path d="M-190 60 C -170 -40 170 -40 190 60 L 150 150 C 120 180 -120 180 -150 150 Z" fill="#c98a45"/>
    <path d="M-160 30 C -100 60 100 60 160 30" stroke="#9d662c" stroke-width="10" fill="none"/>
    <path d="M-186 80 L-230 -10 M-150 40 L-170 -40 M186 80 L230 -10 M150 40 L170 -40" stroke="#9d662c" stroke-width="14" stroke-linecap="round"/>
    ${citrus(540, 860, 62, 10)}
    ${citrus(640, 838, 56, -14)}
    ${citrus(590, 898, 52, 30)}
  </g>
  <text x="80" y="120" font-family="${FONT}" font-size="24" font-weight="800" letter-spacing="6" fill="#1f5e7a">FROM JEJU ISLAND</text>
  <text x="80" y="212" font-family="${FONT}" font-size="80" font-weight="900" fill="#163b2a">제주 청귤밭에서</text>
  <text x="80" y="300" font-family="${FONT}" font-size="80" font-weight="900" fill="#e85d04">갓 수확했어요</text>
  <text x="82" y="358" font-family="${FONT}" font-size="26" font-weight="500" fill="#24523b">수확한 날 바로 착즙·저온 숙성 · 원료 이력 공개</text>
</svg>`;

/* 4. detail */
const detail = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200">
  ${svgDefs}
  <defs>
    <linearGradient id="bg4" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fffaf0"/><stop offset="1" stop-color="#ffe8c4"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="1200" fill="url(#bg4)"/>
  <rect x="54" y="54" width="1092" height="1092" rx="44" fill="none" stroke="#e8cfa6" stroke-width="2" stroke-dasharray="10 10"/>
  <text x="90" y="140" font-family="${FONT}" font-size="23" font-weight="800" letter-spacing="6" fill="#b9641d">WHAT'S INSIDE</text>
  <text x="90" y="228" font-family="${FONT}" font-size="76" font-weight="900" fill="#3b2614">원재료는</text>
  <text x="90" y="316" font-family="${FONT}" font-size="76" font-weight="900" fill="#e85d04">두 가지뿐</text>
  <g transform="translate(610 760) scale(1.08)">
    <circle r="270" fill="#fff6e4"/>
    <circle r="270" fill="none" stroke="#efd6ad" stroke-width="4"/>
    ${jar(0, -10, 1.0)}
  </g>
  ${citrus(185, 690, 84, 15)}
  ${citrus(250, 830, 58, -20)}
  ${leaf(300, 610, 0.9, -30)}
  <g transform="translate(900 470)">
    <rect x="-150" y="0" width="300" height="74" rx="37" fill="#ffffff" stroke="#efd6ad" stroke-width="2"/>
    <text x="0" y="48" text-anchor="middle" font-family="${FONT}" font-size="25" font-weight="800" fill="#3b2614">제주산 청귤 55%</text>
    <rect x="-150" y="94" width="300" height="74" rx="37" fill="#ffffff" stroke="#efd6ad" stroke-width="2"/>
    <text x="0" y="142" text-anchor="middle" font-family="${FONT}" font-size="25" font-weight="800" fill="#3b2614">유기농 원당 45%</text>
    <rect x="-150" y="188" width="300" height="74" rx="37" fill="#3b2614"/>
    <text x="0" y="236" text-anchor="middle" font-family="${FONT}" font-size="25" font-weight="800" fill="#fff7e8">방부제 · 색소 · 향료 0</text>
  </g>
  <text x="90" y="1090" font-family="${FONT}" font-size="26" font-weight="600" fill="#7d5b36">500g · 약 16잔 분량 · 냉장 보관 · 개봉 후 30일 이내</text>
</svg>`;

/* 5~8. 클린 제품컷 (콘텐츠 카드 배경용 — 문구 없음) */
const photo1 = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200">
  ${svgDefs}
  <defs>
    <linearGradient id="p1" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fff8ec"/><stop offset=".6" stop-color="#ffe9c6"/><stop offset="1" stop-color="#ffd49b"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="1200" fill="url(#p1)"/>
  <circle cx="600" cy="560" r="420" fill="#fff6e4" opacity=".8"/>
  <circle cx="990" cy="170" r="210" fill="#ffdf9f" opacity=".55"/>
  <path d="M0 980 C 260 900 480 960 720 1010 C 900 1048 1060 1010 1200 970 L1200 1200 L0 1200 Z" fill="#ffb65c" opacity=".4"/>
  <ellipse cx="600" cy="1035" rx="300" ry="46" fill="#a35b16" opacity=".16"/>
  ${jar(600, 600, 1.42)}
  ${citrus(210, 900, 92, 12)}
  ${citrus(1000, 880, 104, -18)}
  ${citrus(915, 1020, 56, 30)}
  ${leaf(890, 660, 1.0, -24)}
  ${leaf(835, 725, 0.78, 18, "#4f9147")}
  ${leaf(310, 700, 0.9, -140, "#4f9147")}
</svg>`;

const photo2 = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200">
  ${svgDefs}
  <defs>
    <linearGradient id="p2" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#eef9f0"/><stop offset=".6" stop-color="#d8f0dc"/><stop offset="1" stop-color="#b9e2c1"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="1200" fill="url(#p2)"/>
  <circle cx="930" cy="200" r="260" fill="#ffffff" opacity=".45"/>
  <circle cx="200" cy="1000" r="230" fill="#a9dab2" opacity=".4"/>
  <ellipse cx="600" cy="1080" rx="320" ry="46" fill="#3b6b41" opacity=".16"/>
  <g transform="translate(600 610) scale(0.92)">
    <path d="M-210 -300 L210 -300 L172 360 C 168 410 120 440 0 440 C -120 440 -168 410 -172 360 Z" fill="#ffffff" opacity=".55" stroke="#fff" stroke-width="10"/>
    <path d="M-180 -40 L180 -40 L164 340 C 160 385 115 408 0 408 C -115 408 -160 385 -164 340 Z" fill="url(#tea)"/>
    <rect x="-178" y="-190" width="356" height="150" rx="16" fill="#ffd777" opacity=".8"/>
    <g fill="#ffffff" opacity=".62">
      <rect x="-120" y="-170" width="92" height="92" rx="18" transform="rotate(-12 -74 -124)"/>
      <rect x="10" y="-160" width="86" height="86" rx="16" transform="rotate(14 53 -117)"/>
      <rect x="-60" y="-60" width="80" height="80" rx="16" transform="rotate(20 -20 -20)"/>
    </g>
    <path d="M80 -330 L150 -580" stroke="#e85d04" stroke-width="26" stroke-linecap="round"/>
    <path d="M-210 -300 Q 0 -350 210 -300" stroke="#ffffff" stroke-width="14" fill="none" opacity=".8"/>
    <rect x="-168" y="60" width="28" height="260" rx="14" fill="#fff" opacity=".28"/>
  </g>
  ${citrus(250, 360, 100, 20)}
  ${leaf(310, 300, 0.95, -36)}
  ${citrus(960, 860, 112, -8)}
  ${leaf(920, 740, 0.9, 200, "#3f7d3a")}
</svg>`;

const photo3 = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200">
  ${svgDefs}
  <defs>
    <linearGradient id="p3" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#cde9ff"/><stop offset=".55" stop-color="#eaf6ff"/><stop offset=".62" stop-color="#ffe9c2"/><stop offset="1" stop-color="#ffd59a"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="1200" fill="url(#p3)"/>
  <circle cx="920" cy="250" r="120" fill="#ffd45e"/>
  <circle cx="920" cy="250" r="170" fill="#ffd45e" opacity=".25"/>
  <ellipse cx="300" cy="220" rx="170" ry="42" fill="#fff" opacity=".8"/>
  <ellipse cx="390" cy="200" rx="120" ry="44" fill="#fff" opacity=".85"/>
  <path d="M0 610 C 220 480 380 520 560 590 C 760 668 980 560 1200 500 L1200 1200 L0 1200 Z" fill="#7fbf7a"/>
  <path d="M0 760 C 260 660 520 740 760 790 C 940 828 1080 800 1200 760 L1200 1200 L0 1200 Z" fill="#5aa458"/>
  <path d="M0 920 C 300 860 620 900 880 950 C 1020 976 1130 960 1200 940 L1200 1200 L0 1200 Z" fill="#3e8443"/>
  <g>
    <rect x="180" y="640" width="26" height="190" rx="12" fill="#7a4b24"/>
    <circle cx="193" cy="610" r="118" fill="#2f7a3a"/>
    <circle cx="120" cy="660" r="74" fill="#3a8b45"/>
    <circle cx="270" cy="650" r="80" fill="#3a8b45"/>
    ${Array.from({ length: 16 }, (_, i) => {
      const a = (i * 2.4) % 6.28;
      const rr = 30 + ((i * 37) % 80);
      const x = 193 + Math.cos(a) * rr;
      const y = 610 + Math.sin(a) * rr * 0.85;
      return `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="14" fill="#ff9a1f"/>`;
    }).join("")}
  </g>
  <g>
    <rect x="870" y="690" width="24" height="170" rx="11" fill="#7a4b24"/>
    <circle cx="882" cy="660" r="105" fill="#33803d"/>
    <circle cx="820" cy="700" r="66" fill="#3f9149"/>
    <circle cx="945" cy="700" r="70" fill="#3f9149"/>
    ${Array.from({ length: 14 }, (_, i) => {
      const a = (i * 2.7) % 6.28;
      const rr = 28 + ((i * 43) % 70);
      const x = 882 + Math.cos(a) * rr;
      const y = 660 + Math.sin(a) * rr * 0.85;
      return `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="13" fill="#ffa52f"/>`;
    }).join("")}
  </g>
  <ellipse cx="600" cy="1010" rx="270" ry="38" fill="#1f4d22" opacity=".25"/>
  <g transform="translate(600 890)">
    <path d="M-190 60 C -170 -40 170 -40 190 60 L 150 150 C 120 180 -120 180 -150 150 Z" fill="#c98a45"/>
    <path d="M-160 30 C -100 60 100 60 160 30" stroke="#9d662c" stroke-width="10" fill="none"/>
    <path d="M-186 80 L-230 -10 M-150 40 L-170 -40 M186 80 L230 -10 M150 40 L170 -40" stroke="#9d662c" stroke-width="14" stroke-linecap="round"/>
    ${citrus(540, 860, 62, 10)}
    ${citrus(640, 838, 56, -14)}
    ${citrus(590, 898, 52, 30)}
  </g>
</svg>`;

const photo4 = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200">
  ${svgDefs}
  <defs>
    <linearGradient id="p4" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fffaf0"/><stop offset="1" stop-color="#ffe4b8"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="1200" fill="url(#p4)"/>
  <circle cx="720" cy="640" r="420" fill="#fff6e4" opacity=".9"/>
  <circle cx="720" cy="640" r="420" fill="none" stroke="#efd6ad" stroke-width="4"/>
  <ellipse cx="720" cy="1020" rx="280" ry="42" fill="#a35b16" opacity=".14"/>
  <g transform="translate(720 700) scale(1.24)">
    ${jar(0, -20, 1.0)}
  </g>
  ${citrus(260, 520, 104, 15)}
  ${citrus(340, 820, 76, -20)}
  ${citrus(980, 910, 88, 28)}
  ${leaf(360, 430, 1.0, -34)}
  ${leaf(940, 390, 0.9, 160, "#4f9147")}
  <rect x="80" y="70" width="1040" height="1060" rx="44" fill="none" stroke="#e8cfa6" stroke-width="2" stroke-dasharray="10 10"/>
</svg>`;

const items = [
  ["hero.png", hero],
  ["drink.png", drink],
  ["farm.png", farm],
  ["detail.png", detail],
  ["photo-1.png", photo1],
  ["photo-2.png", photo2],
  ["photo-3.png", photo3],
  ["photo-4.png", photo4],
];

for (const [name, svg] of items) {
  const out = path.join(outDir, name);
  await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(out);
  console.log("wrote", out);
}
