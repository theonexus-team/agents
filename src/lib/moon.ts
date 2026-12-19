/**
 * Moon phase and sign for signal notes. Low-precision formulas (Meeus,
 * Astronomical Algorithms ch. 25 and 47, main terms only): the Moon's longitude
 * is good to about half a degree, plenty for phase and sign.
 * Sidereal sign uses the Lahiri ayanamsa.
 */

const SIGNS = ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"];

const PHASES: { name: string; emoji: string }[] = [
  { name: "New Moon", emoji: "🌑" },
  { name: "Waxing Crescent", emoji: "🌒" },
  { name: "First Quarter", emoji: "🌓" },
  { name: "Waxing Gibbous", emoji: "🌔" },
  { name: "Full Moon", emoji: "🌕" },
  { name: "Waning Gibbous", emoji: "🌖" },
  { name: "Last Quarter", emoji: "🌗" },
  { name: "Waning Crescent", emoji: "🌘" },
];

const rad = (d: number) => (d * Math.PI) / 180;
const norm = (d: number) => ((d % 360) + 360) % 360;

function centuries(date: Date): number {
  const jd = date.getTime() / 86400000 + 2440587.5;
  return (jd - 2451545.0) / 36525;
}

export function moonLongitude(date: Date): number {
  const T = centuries(date);
  const L = 218.3164477 + 481267.88123421 * T;
  const D = rad(297.8501921 + 445267.1114034 * T);
  const M = rad(357.5291092 + 35999.0502909 * T);
  const Mp = rad(134.9633964 + 477198.8675055 * T);
  const F = rad(93.272095 + 483202.0175233 * T);
  const lon =
    L +
    6.289 * Math.sin(Mp) +
    1.274 * Math.sin(2 * D - Mp) +
    0.658 * Math.sin(2 * D) +
    0.214 * Math.sin(2 * Mp) -
    0.186 * Math.sin(M) -
    0.059 * Math.sin(2 * D - 2 * Mp) -
    0.057 * Math.sin(2 * D - M - Mp) +
    0.053 * Math.sin(2 * D + Mp) +
    0.046 * Math.sin(2 * D - M) +
    0.041 * Math.sin(Mp - M) -
    0.035 * Math.sin(D) -
    0.031 * Math.sin(M + Mp) -
    0.015 * Math.sin(2 * F - 2 * D) +
    0.011 * Math.sin(Mp - 4 * D);
  return norm(lon);
}

export function sunLongitude(date: Date): number {
  const T = centuries(date);
  const L0 = 280.46646 + 36000.76983 * T;
  const M = rad(357.52911 + 35999.05029 * T);
  return norm(L0 + 1.914602 * Math.sin(M) + 0.019993 * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M));
}

/** Lahiri ayanamsa in degrees (about 23.85° at J2000, moving 50.29" a year). */
export function lahiriAyanamsa(date: Date): number {
  const years = centuries(date) * 100;
  return 23.853 + (50.29 / 3600) * years;
}

export type MoonInfo = { phase: string; emoji: string; sign: string; siderealSign: string; illumination: number };

export function moonInfo(date: Date = new Date()): MoonInfo {
  const moon = moonLongitude(date);
  const elong = norm(moon - sunLongitude(date));
  const idx = Math.floor(norm(elong + 22.5) / 45) % 8;
  return {
    phase: PHASES[idx].name,
    emoji: PHASES[idx].emoji,
    sign: SIGNS[Math.floor(moon / 30)],
    siderealSign: SIGNS[Math.floor(norm(moon - lahiriAyanamsa(date)) / 30)],
    illumination: Math.round(((1 - Math.cos(rad(elong))) / 2) * 100),
  };
}

/** e.g. "🌔 Waxing Gibbous in Taurus (sidereal Aries)" */
export function moonLine(date: Date = new Date()): string {
  const m = moonInfo(date);
  const sid = m.siderealSign === m.sign ? "" : ` (sidereal ${m.siderealSign})`;
  return `${m.emoji} Moon: ${m.phase} in ${m.sign}${sid}`;
}
