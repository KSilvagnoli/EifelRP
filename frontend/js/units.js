/**
 * EifelRP — Display units (metric / imperial US) and currency sign
 * Everything behind the UI (fines, payouts, routing, speed cameras, the save file) stays
 * metric. These helpers only decide how a value is written on screen. The currency is a
 * sign, not an exchange rate: game money is game money, so €5,000 reads $5,000.
 */

const MI_PER_KM = 0.621371192;
const FT_PER_M = 3.280839895;
const GAL_PER_L = 0.264172052;
const LB_PER_KG = 2.204622622;
const LBFT_PER_NM = 0.737562149;
const SHORT_TON_PER_TONNE = 1.102311311;
/** Below this many feet a distance reads in feet, above it in miles, like a US sat-nav. */
const FEET_LIMIT = 1000;

let imperial = false;
let sign = "€";

export function setUnits(name) {
  const next = name === "imperial";
  const changed = next !== imperial;
  imperial = next;
  applyStaticUnits();
  return changed;
}

export function setCurrency(name) {
  const next = name === "usd" ? "$" : "€";
  const changed = next !== sign;
  sign = next;
  if (changed) applyStaticCurrency();
  return changed;
}

export function currencySign() {
  return sign;
}

/** Text written with the euro sign (backend messages, save file, fixed strings). */
export function moneyText(text) {
  const src = String(text ?? "");
  return sign === "€" ? src : src.replaceAll("€", sign);
}

/** Text that is simply part of the page: swap whichever sign is there for the chosen one. */
function applyStaticCurrency() {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const now = node.nodeValue;
    const next = now.replace(/[€$]/g, () => sign);
    if (next !== now) node.nodeValue = next;
  }
}

export function isImperial() {
  return imperial;
}

const num = (v) => Number(v) || 0;

/** Speed as a whole number in the chosen unit, without the unit. */
export function speedValue(kmh) {
  return Math.round(imperial ? num(kmh) * MI_PER_KM : num(kmh));
}

export function speedUnit() {
  return imperial ? "mph" : "km/h";
}

export function fmtSpeed(kmh) {
  return `${speedValue(kmh)} ${speedUnit()}`;
}

/** Live distance from metres: feet when close, otherwise miles (or m / km). */
export function fmtDist(m) {
  const d = num(m);
  if (!imperial) return d >= 1000 ? `${(d / 1000).toFixed(2)} km` : `${Math.round(d)} m`;
  const ft = d * FT_PER_M;
  if (ft < FEET_LIMIT) return `${ft < 100 ? Math.round(ft) : Math.round(ft / 10) * 10} ft`;
  return `${((d / 1000) * MI_PER_KM).toFixed(2)} mi`;
}

/** Short length in metres (elevation, zone radius). */
export function fmtLength(m, digits = 0) {
  return imperial ? `${(num(m) * FT_PER_M).toFixed(digits)} ft` : `${num(m).toFixed(digits)} m`;
}

export function lengthValue(m) {
  return Math.round(imperial ? num(m) * FT_PER_M : num(m));
}

/** Trip or career distance from kilometres. */
export function fmtKm(km, digits = 1) {
  return imperial ? `${(num(km) * MI_PER_KM).toFixed(digits)} mi` : `${num(km).toFixed(digits)} km`;
}

export function volumeValue(l, digits = 1) {
  return (imperial ? num(l) * GAL_PER_L : num(l)).toFixed(digits);
}

export function volumeUnit() {
  return imperial ? "gal" : "L";
}

export function fmtVolume(l, digits = 1) {
  return `${volumeValue(l, digits)} ${volumeUnit()}`;
}

/** Fuel price given in € per litre. */
export function fmtFuelPrice(eurPerL) {
  return imperial ? `${sign}${(num(eurPerL) / GAL_PER_L).toFixed(2)}/gal` : `${sign}${num(eurPerL).toFixed(2)}/L`;
}

export function fmtMass(kg) {
  const v = imperial ? num(kg) * LB_PER_KG : num(kg);
  return `${Math.round(v).toLocaleString("en-US")} ${imperial ? "lb" : "kg"}`;
}

export function fmtTorque(nm) {
  return imperial ? `${Math.round(num(nm) * LBFT_PER_NM)} lb-ft` : `${nm} Nm`;
}

export function fmtPowerPerTon(hpPerTonne) {
  return imperial ? `${Math.round(num(hpPerTonne) / SHORT_TON_PER_TONNE)} hp/ton` : `${hpPerTonne} hp/t`;
}

export function fmtMassPerHp(kgPerHp) {
  return imperial ? `${(num(kgPerHp) * LB_PER_KG).toFixed(1)} lb/hp` : `${num(kgPerHp).toFixed(1)} kg/hp`;
}

/**
 * Rewrite the metric figures inside a ready-made sentence: notifications and saved
 * transaction notes arrive from the backend (and the save file) already written out.
 */
export function unitText(text) {
  const src = String(text ?? "");
  if (!imperial || !src) return moneyText(src);
  const dec = (s) => (s.includes(".") ? s.split(".")[1].length : 0);
  const over = (speed, limit) => speedValue(speed) - speedValue(limit);
  const out = src
    .replace(/(\d+) in (\d+) km\/h \(\+\d+/g, (_, v, lim) => `${speedValue(v)} in ${speedValue(lim)} mph (+${over(v, lim)}`)
    .replace(/(\d+) in (\d+) zone \(\+\d+ km\/h/g, (_, v, lim) => `${speedValue(v)} in ${speedValue(lim)} zone (+${over(v, lim)} mph`)
    .replace(/(\d+(?:\.\d+)?) ?km\/h/g, (_, v) => `${speedValue(v)} mph`)
    .replace(/€(\d+(?:\.\d+)?) ?\/ ?L\b/g, (_, v) => fmtFuelPrice(v))
    .replace(/(\d+(?:\.\d+)?) km\b/g, (_, v) => fmtKm(v, dec(v)))
    .replace(/(\d+(?:\.\d+)?) L\b/g, (_, v) => fmtVolume(v, Math.max(1, dec(v))));
  return moneyText(out);
}

/** Fixed labels in the HTML: data-unit="speed" | "speed-upper" | "length". */
export function applyStaticUnits(root = document) {
  for (const el of root.querySelectorAll("[data-unit]")) {
    const kind = el.dataset.unit;
    if (kind === "speed") el.textContent = speedUnit();
    else if (kind === "speed-upper") el.textContent = speedUnit().toUpperCase();
    else if (kind === "length") el.textContent = imperial ? "ft" : "m";
  }
}
