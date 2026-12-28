import { SampleArtwork } from '../types/brachio';

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Procedural high-contrast sample artworks that look extraordinary when plotted
 * by a BrachioGraph arm (zero external image URLs).
 */
export const SAMPLE_ARTWORKS: SampleArtwork[] = [
  {
    id: 'botanical',
    label: 'Ramo botanico',
    subtitle: 'Contorni nitidi',
    defaultMode: 'contours',
    generate: () =>
      svgToDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 300">
        <rect width="420" height="300" fill="#ffffff"/>
        <g stroke="#141414" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round">
          <path d="M90,260 C130,205 180,140 315,48"/>
          <path d="M148,195 C115,180 96,150 98,118 C134,124 156,148 158,184"/>
          <path d="M168,176 C202,188 238,176 262,146 C228,128 192,138 172,168"/>
          <path d="M204,136 C178,108 172,74 188,44 C218,62 226,96 212,128"/>
          <path d="M242,102 C276,108 312,96 336,68 C302,52 268,62 248,94"/>
          <path d="M118,228 C154,242 192,238 220,214 C186,192 148,196 124,222"/>
          <path d="M268,82 C264,52 278,30 302,22 C314,42 308,68 282,78"/>
          <circle cx="96" cy="96" r="14"/>
          <circle cx="330" cy="140" r="24"/>
          <circle cx="330" cy="140" r="10"/>
          <path d="M62,262 L358,262" stroke-width="2.5"/>
          <path d="M74,274 L182,274" stroke-width="2"/>
          <path d="M248,274 L346,274" stroke-width="2"/>
        </g>
      </svg>`),
  },
  {
    id: 'sphere',
    label: 'Sfera ombreggiata',
    subtitle: 'Tratteggio tonale',
    defaultMode: 'mixed',
    generate: () =>
      svgToDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 300">
        <defs>
          <radialGradient id="g1" cx="36%" cy="32%" r="62%">
            <stop offset="0%" stop-color="#ffffff"/>
            <stop offset="48%" stop-color="#b8b8b8"/>
            <stop offset="82%" stop-color="#3a3a3a"/>
            <stop offset="100%" stop-color="#111111"/>
          </radialGradient>
          <linearGradient id="sh" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#222222"/>
            <stop offset="100%" stop-color="#cccccc"/>
          </linearGradient>
        </defs>
        <rect width="420" height="300" fill="#ffffff"/>
        <ellipse cx="255" cy="242" rx="108" ry="20" fill="url(#sh)"/>
        <circle cx="195" cy="142" r="104" fill="url(#g1)" stroke="#111111" stroke-width="3"/>
        <circle cx="322" cy="84" r="30" fill="url(#g1)" stroke="#111111" stroke-width="2.5"/>
      </svg>`),
  },
  {
    id: 'waves',
    label: 'Rilievi alpini',
    subtitle: 'Curve geometriche',
    defaultMode: 'contours',
    generate: () =>
      svgToDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 300">
        <rect width="420" height="300" fill="#ffffff"/>
        <g stroke="#141414" stroke-width="3" fill="none" stroke-linecap="round">
          <circle cx="310" cy="78" r="36"/>
          <circle cx="310" cy="78" r="24" stroke-width="2"/>
          <path d="M22,208 L112,102 L176,174 L238,88 L328,196 L398,142"/>
          <path d="M22,226 C92,190 148,246 218,210 C288,174 336,226 398,194"/>
          <path d="M22,244 C92,208 148,264 218,228 C288,192 336,244 398,212"/>
          <path d="M22,262 C92,226 148,282 218,246 C288,210 336,262 398,230"/>
          <path d="M22,280 C92,244 148,300 218,264 C288,228 336,280 398,248"/>
          <path d="M84,135 L112,144 L132,124" stroke-width="2.5"/>
          <path d="M210,126 L238,136 L262,118" stroke-width="2.5"/>
          <path d="M48,54 C74,40 104,40 130,54" stroke-width="2"/>
          <path d="M116,74 C138,62 164,62 186,74" stroke-width="2"/>
        </g>
      </svg>`),
  },
  {
    id: 'portrait',
    label: 'Profilo classico',
    subtitle: 'Linea continua',
    defaultMode: 'contours',
    generate: () =>
      svgToDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 300">
        <rect width="420" height="300" fill="#ffffff"/>
        <g stroke="#141414" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round">
          <path d="M150,268 C154,242 152,220 144,200 C116,184 106,154 106,120 C106,66 148,30 206,30 C258,30 294,64 294,108 C294,124 290,136 284,146 L300,174 L282,180 C282,188 286,194 278,200 C282,208 274,218 270,224 C264,234 246,238 228,236 C224,250 226,262 232,272"/>
          <path d="M236,116 C250,112 264,112 276,116"/>
          <path d="M242,134 C252,128 264,128 272,134"/>
          <path d="M156,126 C140,126 130,140 132,158 C134,174 148,184 162,180"/>
          <path d="M108,118 C126,102 146,84 166,68 C192,84 234,82 268,62"/>
          <path d="M126,64 C156,42 214,38 256,52"/>
          <path d="M174,104 C188,114 202,136 204,162"/>
          <path d="M262,192 C270,192 276,192 280,190"/>
          <circle cx="212" cy="150" r="108" stroke-width="2" stroke-dasharray="1 0"/>
        </g>
      </svg>`),
  },
];
