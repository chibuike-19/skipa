// Renders the email wordmark PNGs from the canvas logo (Wordmark artboard, "small" version: the
// one the design uses below 32 px). Run after the logo changes:
//   node apps/api/scripts/build-email-assets.ts
// The PNGs are committed in src/modules/notifications/assets and served at /email-assets/*.
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

const LETTERS = [
  'M267 914Q214 914 168.5 903.5Q123 893 89.5 870Q56 847 38.5 808.5Q21 770 24 715L165 703Q167 736 180 757.5Q193 779 216 789Q239 799 272 799Q303 799 325.5 788.5Q348 778 348 753Q348 740 340 731.5Q332 723 310.5 715.5Q289 708 248 698Q197 685 156 672Q115 659 86 641Q57 623 42 596.5Q27 570 27 531Q27 476 56.5 437.5Q86 399 138 378.5Q190 358 258 358Q319 358 372 377Q425 396 455.5 439Q486 482 478 553L340 566Q343 537 332 516.5Q321 496 300 485.5Q279 475 249 475Q215 475 196.5 487.5Q178 500 178 519Q178 534 189.5 544.5Q201 555 225.5 562.5Q250 570 289 579Q323 586 360 597Q397 608 429 626.5Q461 645 481 675Q501 705 501 751Q501 800 474 837Q447 874 395 894Q343 914 267 914Z',
  'M525 900V200H683V571Q717 553 741.5 530Q766 507 783 480.5Q800 454 810.5 426.5Q821 399 828 372H1014Q1003 412 982.5 449.5Q962 487 932 519.5Q902 552 862.5 578Q823 604 775 621V629Q837 619 876.5 626.5Q916 634 939 654.5Q962 675 974.5 706Q987 737 994 775L1017 900H842L831 812Q827 780 820 752Q813 724 793 706.5Q773 689 730 689H683V900Z',
  'M1038 900V372H1200V900Z',
  'M1244 1048V560V372H1386V535H1393Q1404 476 1426 436.5Q1448 397 1482.5 377.5Q1517 358 1566 358Q1628 358 1671.5 389.5Q1715 421 1737.5 482.5Q1760 544 1760 634Q1760 731 1734.5 793Q1709 855 1665 884.5Q1621 914 1565 914Q1520 914 1485.5 895Q1451 876 1428.5 836.5Q1406 797 1397 737H1388Q1393 766 1397 797.5Q1401 829 1403.5 859.5Q1406 890 1406 918V1048ZM1504 781Q1536 781 1556.5 761Q1577 741 1586.5 708.5Q1596 676 1596 640Q1596 600 1585.5 567.5Q1575 535 1554.5 515.5Q1534 496 1504 496Q1485 496 1467 504.5Q1449 513 1435 530.5Q1421 548 1412.5 575Q1404 602 1404 640V646Q1404 676 1410 698Q1416 720 1426 736Q1436 752 1449 762Q1462 772 1476 776.5Q1490 781 1504 781Z',
  'M1929 914Q1889 914 1853 900Q1817 886 1794 854.5Q1771 823 1771 770Q1771 721 1790 690.5Q1809 660 1841 641.5Q1873 623 1911 613.5Q1949 604 1986 597Q2038 587 2064 581Q2090 575 2099.5 567Q2109 559 2109 545Q2109 516 2087.5 501Q2066 486 2031 486Q2009 486 1987 494Q1965 502 1951 522.5Q1937 543 1938 581L1794 571Q1792 508 1813 466.5Q1834 425 1870.5 401.5Q1907 378 1950.5 368Q1994 358 2037 358Q2116 358 2167 387.5Q2218 417 2242.5 472.5Q2267 528 2267 607V701Q2267 734 2267 767.5Q2267 801 2267 834Q2267 867 2267 900H2127Q2127 864 2127 827Q2127 790 2127 749H2121Q2117 794 2091.5 831.5Q2066 869 2024.5 891.5Q1983 914 1929 914ZM1996 796Q2013 796 2032.5 789.5Q2052 783 2069.5 768Q2087 753 2098 726.5Q2109 700 2109 661V637L2136 634Q2128 647 2109.5 655Q2091 663 2068 667.5Q2045 672 2021.5 676.5Q1998 681 1978 688.5Q1958 696 1945.5 708.5Q1933 721 1933 743Q1933 769 1951.5 782.5Q1970 796 1996 796Z',
];
/** The small version's dots. */
const DOTS: [number, number, number][] = [
  [1145.2, 269.7, 34],
  [1639.9, 140.3, 46],
  [1774, 250, 88],
];

/**
 * The wordmark `height` px tall. With `backing`, it sits on a rounded tile of that colour with
 * `pad` px around it: Gmail's dark mode darkens the footer but never an image, so the indigo
 * wordmark keeps its sand backing there (and the tile matches the footer in light mode).
 */
function svg(fg: string, accent: string, height: number, backing?: string, pad = 0): string {
  const width = Math.round(height * 2.29);
  const W = width + 2 * pad;
  const H = height + 2 * pad;
  const tile =
    backing === undefined
      ? ''
      : `<rect width="${String(W)}" height="${String(H)}" rx="${String(pad * 1.5)}" fill="${backing}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${String(W)}" height="${String(H)}">
${tile}
<svg x="${String(pad)}" y="${String(pad)}" width="${String(width)}" height="${String(height)}" viewBox="0 56 2290 1000">
${LETTERS.map((d) => `<path d="${d}" fill="${fg}"/>`).join('\n')}
${DOTS.map(([cx, cy, r]) => `<circle cx="${String(cx)}" cy="${String(cy)}" r="${String(r)}" fill="${accent}"/>`).join('\n')}
</svg>
</svg>`;
}

const out = join(dirname(fileURLToPath(import.meta.url)), '../src/modules/notifications/assets');
const files: [string, string][] = [
  // Header on indigo (EmailT: fg #FBF5EA, accent #E8A317, 26 px), at 2x: 60 x 26.
  ['wordmark-header@2x.png', svg('#FBF5EA', '#E8A317', 52)],
  // "Powered by" in the footer (EmailT: fg #23336B, 14 px) on the footer's sand (#F3E7D3), at 2x
  // with 4 px around it: 40 x 22.
  ['wordmark-footer@2x.png', svg('#23336B', '#E8A317', 28, '#F3E7D3', 8)],
];
for (const [name, source] of files) {
  const png = await sharp(Buffer.from(source), { density: 72 })
    .png({ compressionLevel: 9 })
    .toBuffer();
  await writeFile(join(out, name), png);
  process.stdout.write(`${name} ${String(png.length)} bytes\n`);
}
