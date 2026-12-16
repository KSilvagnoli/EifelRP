/**
 * EifelOS — Smartphone Overlay UI Controller
 * Shares live telemetry, locked 4.3 m EVO World Map vectors, and POI API
 * with the main desktop dashboard. Supports both touch/mouse input AND
 * zero-focus-steal global D-pad / Arrow-key navigation while driving.
 */

import { MAP_STYLES, MapTileLayer } from "./map_tiles.js";
import { EvoVectorMap } from "./evo_vector_map.js";
import { CATEGORY_STYLE } from "./radar.js";
import {
  setUnits,
  isImperial,
  speedValue,
  fmtSpeed,
  fmtDist,
  fmtLength,
  fmtKm,
  volumeValue,
  volumeUnit,
  fmtVolume,
  fmtFuelPrice,
  fmtMass,
  fmtTorque,
  fmtPowerPerTon,
  fmtMassPerHp,
  unitText,
  setCurrency,
  currencySign,
  moneyText,
} from "./units.js";

const params = new URLSearchParams(window.location.search);
const isShell = params.get("shell") === "1";
if (isShell) {
  document.body.classList.add("shell-mode");
}

const state = {
  wsConnected: false,
  screen: "home",
  focusIndex: 0,
  mouseActive: !isShell,
  telemetry: null,
  pois: [],
  trail: [],
  hotkeys: { phone: "F10", mouse: "ALT+M", pin: "NONE" },
  overlayCfg: {
    anchor_mode: "auto",
    scale: 1.0,
    text_scale: 1.0,
    opacity: 0.98,
    arrow_nav: false,
    phone_key: "F10",
    mouse_key: "ALT+M",
    auto_mouse_on_open: true,
    units: "metric",
    currency: "eur",
    sound_alerts: true,
    alert_sound: "radar",
    alert_volume: 0.75,
    gps_voice: true,
    gps_voice_volume: 0.85,
    gps_voice_name: "female",
    onboarding_dismissed: false,
    detected_mode: "Browser Mode",
    monitors: [],
  },
  keybindTarget: null,
  mapStyle: "evo",
  economy: {
    wallet: {
      balance: 5000,
      starting_balance: 5000,
      total_fines: 0,
      ticket_count: 0,
      total_fuel_cost: 0,
      total_fuel_liters: 0,
      total_repair_cost: 0,
      total_earned: 0,
      clean_km: 0,
      points: 0,
    },
    transactions: [],
    tickets: [],
    config: {
      blitzer_enabled: true,
      auto_fuel_billing: true,
      auto_repair_billing: true,
    },
  },
  economyStatus: {
    nearby_blitzer: null,
    active_zone: null,
    fuel_pump: null,
    repair_ready: null,
    est_repair_cost: 0,
    total_damage: 0,
  },
  bankTab: "activity",
  selectedBankItem: null,
  serviceOfferFocus: 1,
  serviceOfferBusy: false,
  lastServiceOfferKey: null,
  waypoint: null, // { x, z, name, category, poiId, radius_m }
  routePoints: [],
  routeManeuvers: [],
  routeInitialUturn: false,
  routeMode: "direct",
  routeRemainingM: 0,
  lastRouteFetchMs: 0,
  wrongWaySinceMs: 0,
  routeReqId: 0,
  gpsVoiceAvailable: [],
  gpsVoiceActiveUtterance: null,
  gpsVoiceSources: [],
  gpsVoicePlayGen: 0,
  gpsClipCache: new Map(),
  gpsVoiceDuckTimer: null,
  gpsVoiceDucking: false,
  gpsVoiceSpokenFar: new Set(),
  gpsVoiceSpokenNear: new Set(),
  gpsVoiceRouteKey: "",
  gpsVoiceStartAnnounced: false,
  gpsVoiceApproachAnnounced: false,
  gpsVoiceLastSpeakMs: 0,
  gpsVoiceLastRecalcMs: 0,
  gpsVoiceLastUturnMs: 0,
  gpsVoiceNextNav: null,
  inspectedPoi: null,
  placesFilter: "all",
  placesOpen: false,
  contracts: {
    offers: [],
    ride_offers: [],
    ride_refresh_remaining_sec: 0,
    ride_refresh_cooldown_sec: 1200,
    taxi_offers: [],
    taxi_refresh_remaining_sec: 0,
    taxi_refresh_cooldown_sec: 1200,
    active: null,
    history: [],
    stats: { completed: 0, earned: 0, total_km: 0, clean_count: 0 },
    ride_history: [],
    ride_stats: { completed: 0, earned: 0, total_km: 0, clean_count: 0 },
    taxi_history: [],
    taxi_stats: { completed: 0, earned: 0, total_km: 0, clean_count: 0 },
  },
  nordschleife: {
    license: { valid_laps: 0, required_laps: 3, laps_remaining: 3, unlocked: false, best_lap_sec: null, best_lap_car: "", total_attempts: 0 },
    laps: [],
    live: { armed: false, active: false, sector: 0, total_sectors: 21, next_gate_name: "Antoniusbuche / Bridge", elapsed_sec: 0, damage_taken: 0, max_new_damage: 100, max_total_damage: 120, invalid_reason: "" },
    rules: { required_laps: 3, max_new_damage: 100, max_total_damage: 120, max_zone_damage: 80, btg_km: 19.1, total_sectors: 21 },
    polyline: [],
  },
  contractLive: null,
  messages: {
    contacts: [],
    threads: {},
    quests: [],
    active_quest: null,
    unread_total: 0,
    quests_completed: 0,
    quests_total: 8,
  },
  selectedContactId: null,
  questBusy: false,
  jobsTab: "offers",
  ridesTab: "offers",
  taxiTab: "offers",
  rideRefreshBusy: false,
  taxiRefreshBusy: false,
  jobBusy: false,
  garage: {
    owned: [],
    catalog: [],
    tiers: [],
    resale_ratio: 0.7,
    config: { enforce_garage: true },
    current: {
      raw_model: "",
      owned: false,
      owned_car_id: null,
      owned_car_name: null,
      catalog_id: null,
      catalog_price_eur: null,
      uncataloged: false,
      can_link: false,
      tier: null,
      tier_code: null,
      tier_label: null,
      payout_mult: 1.0,
      enforce_garage: true,
      needs_starter: true,
      allowed_for_jobs: false,
      reason: "Claim your free Tier 1 starter car in Garage first.",
    },
  },
  garageTab: "owned",
  garageTier: "all",
  garageBusy: false,
  garageArmedKey: null,
  garageArmedTimer: null,
  selectedCarId: null,
  piEditorOpen: false,
  careerResetStep: 0, // 0 = closed, 1 = step 1 warning, 2 = final confirm
  careerResetBusy: false,
  overlayGameActive: true,
  carplay: {
    presets: [],
    favorites: [],
    nearby: [],
    searchResults: [],
    config: {
      volume: 0.55,
      auto_pause_outside_game: true,
      last_station_id: "eifel_nbr",
    },
    gps: { lat: 50.34648, lon: 6.96618, live: false },
    tab: "eifel",
    current: null,
    status: "idle",
    statusNote: "",
    muted: false,
    userWantsPlay: false,
    pausedByGameFocus: false,
    triedFallback: false,
    nearbyLoading: false,
    nearbyLoaded: false,
    nearbyMeta: "",
    searchLoading: false,
    searchQuery: "",
    searchPlace: null,
    searchError: "",
    customOpen: false,
  },
};

document.addEventListener("contextmenu", (ev) => ev.preventDefault());

const PHONE_POI_META = {
  fuel: { color: "#16a34a", glyph: "⛽", label: "Gas Station", short: "Gas" },
  garage: { color: "#2563eb", glyph: "🔧", label: "Garage", short: "Garage" },
  blitzer: { color: "#dc2626", glyph: "!", label: "Speed Camera", short: "Camera" },
  delivery: { color: "#9333ea", glyph: "◆", label: "Shop / Restaurant", short: "Shop" },
  landmark: { color: "#0891b2", glyph: "★", label: "Landmark", short: "Landmark" },
  village: { color: "#eab308", glyph: "V", label: "Village", short: "Village" },
  custom: { color: "#64748b", glyph: "•", label: "Custom Pin", short: "Pin" },
};

function isBmwRepairPoi(poi) {
  return poi?.category === "garage" && String(poi.name || "").toLowerCase().includes("bmw m test");
}

function cleanCameraName(name) {
  const txt = String(name || "").trim().replace(/^blitzer\s+/i, "");
  return txt || "Speed Camera";
}

function displayPoiName(poi) {
  if (!poi) return "";
  return poi.category === "blitzer" ? cleanCameraName(poi.name) : String(poi.name || "");
}

function poiCategoryLabel(poi) {
  if (poi?.category === "blitzer" && poi.speed_limit_kmh) return `Speed Camera · ${fmtSpeed(poi.speed_limit_kmh)}`;
  return (PHONE_POI_META[poi?.category] || PHONE_POI_META.custom).label;
}

const MAP_STYLE_ORDER = ["evo", "satellite"];
const MAP_STYLE_LABELS = {
  evo: "World",
  satellite: "Satellite",
};
function normalizeStyle(s) {
  return s === "satellite" ? "satellite" : "evo";
}
const SCALE_OPTIONS = [0.85, 1.0, 1.15, 1.3];

async function apiReq(method, path, body) {
  const opts = { method, headers: {} };
  if (body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// --- Notification Banner & Blitzer Camera Flash ---
const elNotif = document.getElementById("notif-banner");
const elNotifIcon = document.getElementById("notif-icon");
const elNotifTitle = document.getElementById("notif-title");
const elNotifMsg = document.getElementById("notif-msg");
const elBlitzerFlash = document.getElementById("blitzer-flash");
let notifTimer = null;

function triggerBlitzerFlash() {
  if (!elBlitzerFlash) return;
  elBlitzerFlash.classList.remove("active");
  void elBlitzerFlash.offsetWidth;
  elBlitzerFlash.classList.add("active");
}

function showNotif(title, message, icon = "★", durationMs = 3100, variant = "default") {
  elNotifTitle.textContent = unitText(title);
  elNotifMsg.textContent = unitText(message);
  elNotifIcon.textContent = moneyText(icon);
  elNotif.classList.remove("blitzer", "warn", "clear");
  if (variant === "blitzer" || variant === "warn" || variant === "clear") {
    elNotif.classList.add(variant);
  }
  elNotif.classList.remove("hidden");
  if (variant === "blitzer") {
    triggerBlitzerFlash();
  }
  clearTimeout(notifTimer);
  notifTimer = setTimeout(() => {
    elNotif.classList.add("hidden");
    elNotif.classList.remove("blitzer", "warn", "clear");
  }, durationMs);
}

function formatEur(val, decimals = 2) {
  const n = Number(val) || 0;
  const sign = n < 0 ? "-" : "";
  return `${sign}${currencySign()}${Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function getActiveServiceOffer() {
  return state.nordschleife?.live?.pending_exam_offer || null;
}

function renderServiceModal() {
  const modal = document.getElementById("service-modal");
  const card = document.getElementById("service-modal-card");
  if (!modal || !card) return;
  const offer = getActiveServiceOffer();
  if (!offer) {
    modal.classList.add("hidden");
    state.lastServiceOfferKey = null;
    state.serviceOfferBusy = false;
    return;
  }
  const isExam = offer.kind === "exam";
  const isRepair = offer.kind === "repair";
  const key = isExam
    ? `exam:${offer.lap_number}:${offer.cost_eur}:${offer.can_afford}:${offer.car_damaged}`
    : `${offer.kind}:${offer.poi_id}:${offer.cost_eur}`;
  if (key !== state.lastServiceOfferKey) {
    state.lastServiceOfferKey = key;
    state.serviceOfferFocus = isExam && (!offer.can_afford || offer.car_damaged) ? 0 : 1;
    state.serviceOfferBusy = false;
  }
  card.classList.toggle("repair", isRepair);
  card.classList.toggle("exam", isExam);
  const acceptBtn = document.getElementById("svc-btn-accept");
  if (isExam) {
    const lapNum = Number(offer.lap_number || 1);
    const req = Number(offer.required_laps || 3);
    const fee = Number(offer.cost_eur || 40);
    const blocked = Boolean(offer.car_damaged || !offer.can_afford);
    document.getElementById("sm-icon").textContent = "🏁";
    document.getElementById("sm-kicker").textContent = `NURBTAXI EXAM · LAP ${lapNum} OF ${req}`;
    document.getElementById("sm-title").textContent = offer.title || "Touristenfahrten Gate";
    document.getElementById("sm-amount").textContent = formatEur(fee, 0);
    document.getElementById("sm-meta").textContent = `Run ${lapNum}/${req} · consecutive laps auto-bill ${formatEur(fee, 0)}`;
    if (offer.car_damaged) {
      document.getElementById("sm-note").textContent = `Car is heavily damaged (${Math.round(offer.damage_pts || 0)} dmg). Repair it before testing for your NurbTaxi license.`;
      if (acceptBtn) {
        acceptBtn.textContent = "Damaged";
        acceptBtn.disabled = true;
      }
    } else if (!offer.can_afford) {
      document.getElementById("sm-note").textContent = `Insufficient EifelBank funds (${formatEur(fee, 0)} required per exam run). Drive away to dismiss.`;
      if (acceptBtn) {
        acceptBtn.textContent = `Need ${formatEur(fee, 0)}`;
        acceptBtn.disabled = true;
      }
    } else {
      document.getElementById("sm-note").textContent = `You are about to start a NurbTaxi exam lap. Finish Bridge-to-Gantry without wrecking or resetting. Stay on track for consecutive laps (${formatEur(fee, 0)} each) until you exit or pass ${req}/${req}.`;
      if (acceptBtn) {
        acceptBtn.textContent = `Start · ${formatEur(fee, 0)}`;
        acceptBtn.disabled = false;
      }
    }
    if (blocked) state.serviceOfferFocus = 0;
  } else {
    document.getElementById("sm-icon").textContent = isRepair ? "🔧" : "⛽";
    document.getElementById("sm-kicker").textContent = isRepair
      ? "EIFELBANK · SERVICE QUOTE"
      : "EIFELBANK · FUEL AUTHORIZATION";
    document.getElementById("sm-title").textContent = isRepair
      ? offer.shop_name || "BMW M Test Centre"
      : offer.station_name || "Fuel Station";
    document.getElementById("sm-amount").textContent = formatEur(offer.cost_eur, isRepair ? 0 : 2);
    document.getElementById("sm-meta").textContent = isRepair
      ? `${Math.round(offer.damage_pts || 0)} dmg · bodywork service`
      : `${volumeValue(offer.current_fuel)} → ${fmtVolume(offer.target_fuel || offer.max_fuel)} (+${fmtVolume(offer.liters)} @ ${fmtFuelPrice(offer.price_per_l || 1.89)})`;
    document.getElementById("sm-note").textContent = isRepair
      ? "External read-only mode: this logs & pays in EifelBank. Trigger the actual repair inside ACE."
      : "External read-only mode: this logs & pays to your setup fuel. Refuel inside ACE (app cannot write game memory).";
    if (acceptBtn) {
      acceptBtn.textContent = `Pay ${formatEur(offer.cost_eur, isRepair ? 0 : 2)}`;
      acceptBtn.disabled = false;
    }
  }
  modal.classList.remove("hidden");
  renderFocus();
}

async function respondServiceOffer(accept) {
  const offer = getActiveServiceOffer();
  if (state.serviceOfferBusy || !offer) return;
  const isExam = offer.kind === "exam";
  if (isExam && accept && (offer.car_damaged || !offer.can_afford)) {
    return;
  }
  state.serviceOfferBusy = true;
  const isRepair = offer.kind === "repair";
  try {
    const base = isExam ? "/api/taxi/exam" : isRepair ? "/api/economy/repair" : "/api/economy/fuel";
    const res = await apiReq("POST", `${base}/${accept ? "accept" : "decline"}`);
    if (res.economy) {
      state.economy = res.economy;
      renderEconomy();
    }
    if (isExam) {
      if (res.nordschleife) mergeNordschleifeSnapshot(res.nordschleife);
      else if (state.nordschleife?.live) state.nordschleife.live.pending_exam_offer = null;
      renderTaxi();
    } else if (isRepair) {
      state.economyStatus.pending_repair_offer = null;
    } else {
      state.economyStatus.pending_fuel_offer = null;
    }
    renderServiceModal();
    renderFocus();
    if (!accept) {
      showNotif(
        isExam ? "Exam Declined" : isRepair ? "Repair Declined" : "Refuel Declined",
        isExam ? "Unpaid laps are practice only — won't count for NurbTaxi." : "Pull out and back in to request again.",
        isExam ? "🏁" : isRepair ? "🔧" : "⛽",
        2800
      );
    }
  } catch (err) {
    state.serviceOfferBusy = false;
    showNotif(isExam ? "Exam Error" : isRepair ? "Repair Error" : "Refuel Error", err.message, "!");
  }
}

function renderEconomyContext() {
  const st = state.economyStatus || {};
  const zoneEl = document.getElementById("bank-zone-strip");
  if (zoneEl) {
    if (st.fuel_pump) {
      const fp = st.fuel_pump;
      zoneEl.textContent = `⛽ ${fp.station_name} · +${fmtVolume(fp.liters)} (${formatEur(fp.cost_eur, 2)})`;
      zoneEl.classList.remove("hidden");
    } else {
      zoneEl.classList.add("hidden");
    }
  }
  renderServiceModal();
}

const TX_ICON_MAP = { blitzer: "!", fuel: "⛽", repair: "🔧", exam: "🏁", income: "+", purchase: "🔑", sale: "€" };
const RE_FUEL_DETAIL = new RegExp("\\+([\\d.]+)\\s*L(?:\\s*\\((\\d+×)\\))?(?:\\s*@\\s*€([\\d.]+)/L)?", "i");
const RE_REPAIR_DETAIL = new RegExp("-?([\\d.]+)\\s*dmg(?:\\s*\\(([^)]+)\\))?", "i");
const RE_JOB_DETAIL = new RegExp("^(.+?)\\s*\\(([^)]+)\\)(?:\\s*·\\s*(.+))?$");

function splitTitleSubject(rawTitle) {
  const txt = String(rawTitle || "").trim();
  const sep = txt.indexOf("·");
  return sep >= 0 ? txt.slice(sep + 1).trim() : txt;
}

function summarizeTransaction(tx) {
  const kind = tx.kind || "other";
  const subj = splitTitleSubject(tx.title);
  const rawTitle = String(tx.title || "").trim();
  const clk = tx.game_clock ? tx.game_clock.slice(0, 5) : "";
  let label = rawTitle || "Transaction";
  let place = subj;
  let kicker = "TRANSACTION";

  if (kind === "blitzer") {
    label = "Speeding Ticket";
    place = cleanCameraName(subj);
    kicker = "SPEEDING TICKET";
  } else if (kind === "fuel") {
    label = "Fuel";
    place = subj || "Gas Station";
    kicker = "FUEL RECEIPT";
  } else if (kind === "repair") {
    label = "Vehicle Repair";
    place = subj || "Service";
    kicker = "REPAIR RECEIPT";
  } else if (kind === "exam") {
    label = "NurbTaxi Exam";
    place = subj || "Lap Entry";
    kicker = "EXAM ENTRY FEE";
  } else if (kind === "income") {
    if (rawTitle.startsWith("Job ·")) {
      label = "Courier Payout";
      kicker = "COURIER PAYOUT";
    } else if (rawTitle.startsWith("Ride ·")) {
      label = "Passenger Ride";
      kicker = "RIDE PAYOUT";
    } else if (rawTitle.startsWith("NurbTaxi ·") || rawTitle.startsWith("Ring-Taxi ·")) {
      label = "NurbTaxi Lap";
      kicker = "NURBTAXI PAYOUT";
    } else if (rawTitle.startsWith("Quest ·")) {
      label = "Special Quest";
      kicker = "QUEST PAYOUT";
    } else {
      label = "Deposit";
      kicker = "DEPOSIT";
    }
    place = subj;
  } else if (kind === "purchase") {
    label = rawTitle.startsWith("Starter ·") ? "Starter Vehicle" : "Vehicle Purchase";
    place = subj || tx.car_model || "";
    kicker = rawTitle.startsWith("Starter ·") ? "STARTER CLAIM" : "VEHICLE PURCHASE";
  } else if (kind === "sale") {
    label = "Vehicle Sale";
    place = subj || tx.car_model || "";
    kicker = "VEHICLE SALE";
  }
  const subParts = [];
  if (place) subParts.push(place);
  if (clk) subParts.push(clk);
  return {
    label,
    place,
    sub: subParts.join(" · "),
    kicker,
    icon: moneyText(TX_ICON_MAP[kind] || "€"),
  };
}

function findTicketForTx(tx) {
  const tickets = state.economy?.tickets || [];
  if (!tickets.length) return null;
  if (tx.created_at) {
    const exact = tickets.find((tk) => tk.created_at && tk.created_at === tx.created_at);
    if (exact) return exact;
  }
  const fine = Math.abs(Number(tx.amount || 0));
  const loc = cleanCameraName(splitTitleSubject(tx.title)).toLowerCase();
  return (
    tickets.find(
      (tk) =>
        Math.abs(Number(tk.fine_eur || 0) - fine) < 0.01 &&
        (!tx.game_clock || tk.game_clock === tx.game_clock) &&
        cleanCameraName(tk.camera_name).toLowerCase() === loc
    ) || null
  );
}

function formatSignedEur(val, forceDecimals = null) {
  const n = Number(val) || 0;
  const dec = forceDecimals !== null ? forceDecimals : Math.abs(n) % 1 === 0 ? 0 : 2;
  return (n > 0 ? "+" : "") + formatEur(n, dec);
}

function openBankDetail(item) {
  state.selectedBankItem = item || null;
  renderBankDetail();
}

function closeBankDetail() {
  state.selectedBankItem = null;
  document.getElementById("bank-detail-sheet")?.classList.add("hidden");
  if (state.screen === "bank") renderFocus();
}

function renderBankDetail() {
  const sheet = document.getElementById("bank-detail-sheet");
  if (!sheet) return;
  const sel = state.selectedBankItem;
  if (!sel) {
    sheet.classList.add("hidden");
    return;
  }

  const badge = document.getElementById("bd-badge");
  const kickerEl = document.getElementById("bd-kicker");
  const amtEl = document.getElementById("bd-amount");
  const titleEl = document.getElementById("bd-title");
  const rowsEl = document.getElementById("bd-rows");
  rowsEl.innerHTML = "";

  const addRow = (label, value, cls = "") => {
    if (value == null || value === "") return;
    const r = document.createElement("div");
    r.className = "gd-row";
    const s = document.createElement("span");
    s.textContent = label;
    const st = document.createElement("strong");
    if (cls) st.className = cls;
    st.textContent = unitText(value);
    r.append(s, st);
    rowsEl.appendChild(r);
  };

  const tx = sel.tx;
  if (!tx) {
    sheet.classList.add("hidden");
    return;
  }
  const kind = tx.kind || "other";
  const info = summarizeTransaction(tx);
  const val = Number(tx.amount || 0);
  const detail = String(tx.detail || "").trim(); // stays metric: the patterns below parse it

  badge.className = `tx-badge ${kind}`;
  badge.textContent = info.icon;
  kickerEl.textContent = info.kicker;
  amtEl.textContent = formatSignedEur(val, 2);
  amtEl.classList.toggle("pos", val >= 0);
  titleEl.textContent = info.label;

  if (kind === "blitzer") {
    const tk = findTicketForTx(tx);
    addRow("Location", tk ? cleanCameraName(tk.camera_name) : info.place);
    if (tk) {
      addRow("Speed Limit", fmtSpeed(tk.speed_limit_kmh));
      addRow("Recorded Speed", fmtSpeed(tk.speed_kmh));
      addRow("After Tolerance", fmtSpeed(tk.effective_speed_kmh));
      addRow("Over Limit", `+${speedValue(tk.effective_speed_kmh) - speedValue(tk.speed_limit_kmh)} ${isImperial() ? "mph" : "km/h"}`, "warn");
      const pts = Number(tk.points || 0);
      addRow("Penalty Points", pts > 0 ? `+${pts} ${pts === 1 ? "pt" : "pts"}` : "None", pts > 0 ? "warn" : "");
    } else if (detail) {
      addRow("Citation", detail);
    }
    if (detail.includes("TEST")) addRow("Note", "Diagnostic test ticket");
  } else if (kind === "fuel") {
    addRow("Station", info.place);
    const fm = detail.match(RE_FUEL_DETAIL);
    if (fm) {
      addRow("Fuel Added", fmtVolume(fm[1]));
      if (fm[2]) addRow("Pump Taps", fm[2]);
      if (fm[3]) addRow(isImperial() ? "Price per Gallon" : "Price per Liter", fmtFuelPrice(fm[3]).replace("/", " / "));
    } else if (detail) {
      addRow("Details", detail);
    }
  } else if (kind === "repair") {
    addRow("Location", info.place);
    const rm = detail.match(RE_REPAIR_DETAIL);
    if (rm) {
      addRow("Damage Fixed", `${rm[1]} pts`);
      if (rm[2]) addRow("Service Type", rm[2]);
    } else if (detail) {
      addRow("Details", detail);
    }
  } else if (kind === "income") {
    const srcLbl =
      info.label === "Courier Payout"
        ? "Cargo"
        : info.label === "Passenger Ride"
        ? "Passenger"
        : info.label === "NurbTaxi Lap"
        ? "Guest"
        : "Source";
    addRow(srcLbl, info.place);
    const jm = detail.match(RE_JOB_DETAIL);
    if (jm) {
      addRow(info.label === "NurbTaxi Lap" ? "Circuit" : "Destination", jm[1].trim());
      addRow(
        info.label === "NurbTaxi Lap"
          ? "Lap Summary"
          : info.label === "Passenger Ride"
          ? "Ride Summary"
          : "Run Summary",
        jm[2].trim(),
        "pos"
      );
      if (jm[3]) addRow("Notes", jm[3].trim());
    } else if (detail) {
      addRow("Details", detail);
    }
  } else if (kind === "exam") {
    addRow("Entry", info.place || "Lap Entry");
    if (detail) addRow("Details", detail);
  } else if (kind === "purchase" || kind === "sale") {
    addRow("Vehicle", info.place);
    if (detail) addRow("Details", detail);
  } else if (detail) {
    addRow("Details", detail);
  }

  if (kind !== "purchase" && kind !== "sale") {
    addRow("Vehicle", tx.car_model);
  }
  addRow("Time", tx.game_clock ? tx.game_clock.slice(0, 8) : "");
  if (tx.balance_after != null) {
    addRow("Balance After", formatEur(tx.balance_after, 2));
  }
  sheet.classList.remove("hidden");
}

function renderBankSummary(feed, econ) {
  const w = econ.wallet || {};
  const s = econ.summary || {};
  const startBal = Number(s.starting_balance ?? w.starting_balance ?? 5000);
  const net = Number(s.net_eur ?? Number(w.balance ?? startBal) - startBal);
  const incTotal = Number(s.income_total ?? w.total_earned ?? 0);
  const expTotal = Number(s.expense_total ?? 0);

  const hero = document.createElement("div");
  hero.className = "sum-hero";

  const top = document.createElement("div");
  top.className = "sum-net-top";
  const lbl = document.createElement("span");
  lbl.className = "sum-net-lbl";
  lbl.textContent = "Net Gain / Loss";
  const st = document.createElement("span");
  st.className = "sum-net-start";
  st.textContent = `Start ${formatEur(startBal, 0)}`;
  top.append(lbl, st);

  const netEl = document.createElement("div");
  netEl.className = `sum-net-val${net >= 0 ? " pos" : ""}`;
  netEl.textContent = formatSignedEur(net, 2);

  const split = document.createElement("div");
  split.className = "sum-split";
  const cIn = document.createElement("div");
  cIn.className = "sum-split-cell";
  cIn.innerHTML = "<span>Total Earned</span>";
  const vIn = document.createElement("strong");
  vIn.className = "pos";
  vIn.textContent = incTotal > 0 ? formatSignedEur(incTotal, 2) : moneyText("€0.00");
  cIn.appendChild(vIn);

  const cOut = document.createElement("div");
  cOut.className = "sum-split-cell";
  cOut.innerHTML = "<span>Total Spent</span>";
  const vOut = document.createElement("strong");
  vOut.textContent = expTotal > 0 ? formatSignedEur(-expTotal, 2) : moneyText("€0.00");
  cOut.appendChild(vOut);

  split.append(cIn, cOut);
  hero.append(top, netEl, split);
  feed.appendChild(hero);

  const buildGroup = (heading, rows, isIncome) => {
    const grp = document.createElement("div");
    grp.className = "sum-group";
    const h = document.createElement("div");
    h.className = "sum-group-title";
    h.textContent = heading;
    grp.appendChild(h);
    for (const item of rows) {
      const r = document.createElement("div");
      r.className = "sum-row";
      const left = document.createElement("div");
      left.className = "sum-row-left";
      const nm = document.createElement("span");
      nm.className = "sum-row-name";
      nm.textContent = item.label;
      left.appendChild(nm);
      if (item.meta) {
        const mt = document.createElement("span");
        mt.className = "sum-row-meta";
        mt.textContent = item.meta;
        left.appendChild(mt);
      }
      const val = Number(item.amount || 0);
      const rv = document.createElement("span");
      rv.className = `sum-row-val${val === 0 ? " zero" : isIncome ? " pos" : ""}`;
      rv.textContent = val === 0 ? moneyText("€0") : formatSignedEur(isIncome ? val : -val);
      r.append(left, rv);
      grp.appendChild(r);
    }
    feed.appendChild(grp);
  };

  const incRows = (s.income_sources || []).map((src) => ({
    label: src.label,
    amount: src.amount,
    meta: `${src.count} ${src.count === 1 ? "payout" : "payouts"}`,
  }));
  buildGroup("Income by Source", incRows, true);

  const expRows = (s.expenses || []).map((exp) => {
    let meta = "";
    if (exp.key === "tickets") {
      const cnt = Number(exp.count || 0);
      const pts = Number(exp.points || 0);
      meta = `${cnt} ${cnt === 1 ? "ticket" : "tickets"}${pts > 0 ? ` · ${pts} ${pts === 1 ? "pt" : "pts"}` : ""}`;
    } else if (exp.key === "fuel") {
      const cnt = Number(exp.count || 0);
      meta = `${fmtVolume(exp.liters)} · ${cnt} ${cnt === 1 ? "stop" : "stops"}`;
    } else if (exp.count > 0) {
      meta = `${exp.count} ${exp.count === 1 ? "charge" : "charges"}`;
    }
    return { label: exp.label, amount: exp.amount, meta };
  });
  buildGroup("Expenses", expRows, false);
}

function renderVehicleRecord() {
  const kmEl = document.getElementById("veh-rec-km");
  const jobsEl = document.getElementById("veh-rec-jobs");
  const tkEl = document.getElementById("veh-rec-tickets");
  const fineEl = document.getElementById("veh-rec-fines");
  if (!kmEl || !jobsEl || !tkEl || !fineEl) return;

  const t = state.telemetry;
  const rawModel = String((t?.connected ? t.driver?.car_model : "") || "").trim();
  const gCur = state.garage?.current || {};
  const ownedCar =
    gCur.owned_car_id != null
      ? (state.garage?.owned || []).find((c) => c.id === gCur.owned_car_id) || null
      : null;

  if (!rawModel) {
    kmEl.textContent = fmtKm(0);
    jobsEl.textContent = "No active car";
    tkEl.textContent = "0";
    tkEl.classList.remove("warn");
    fineEl.textContent = "—";
    return;
  }

  if (ownedCar) {
    kmEl.textContent = fmtKm(ownedCar.km_driven);
    const jc = Number(ownedCar.jobs_completed || 0);
    jobsEl.textContent = `${jc} ${jc === 1 ? "job" : "jobs"} completed`;
  } else {
    const sessKm = Number(t?.car?.distance_km || 0);
    kmEl.textContent = fmtKm(sessKm);
    jobsEl.textContent = "Session · unowned";
  }

  const matchNames = new Set([rawModel.toLowerCase()]);
  if (ownedCar) {
    if (ownedCar.name) matchNames.add(String(ownedCar.name).trim().toLowerCase());
    for (const a of ownedCar.aliases || []) {
      const norm = String(a || "").trim().toLowerCase();
      if (norm) matchNames.add(norm);
    }
  }
  const byCar = state.economy?.summary?.tickets_by_car || {};
  let cnt = 0;
  let fines = 0;
  let pts = 0;
  for (const [cm, rec] of Object.entries(byCar)) {
    if (matchNames.has(cm.trim().toLowerCase())) {
      cnt += Number(rec.count || 0);
      fines += Number(rec.fines_eur || 0);
      pts += Number(rec.points || 0);
    }
  }
  tkEl.textContent = String(cnt);
  tkEl.classList.toggle("warn", cnt > 0);
  if (cnt === 0) {
    fineEl.textContent = "Clean record";
  } else {
    fineEl.textContent = `${formatEur(fines, 0)}${pts > 0 ? ` · ${pts} ${pts === 1 ? "pt" : "pts"}` : ""}`;
  }
}

function renderEconomy() {
  const econ = state.economy || {};
  const w = econ.wallet || {};
  const bal = Number(w.balance ?? 5000);
  const isNeg = bal < 0;

  // Home screen compact balance chip
  const hcBal = document.getElementById("hc-balance");
  if (hcBal) {
    hcBal.textContent = formatEur(bal, 0);
    hcBal.classList.toggle("negative", isNeg);
  }

  const card = document.getElementById("bank-card");
  if (card) card.classList.toggle("negative", isNeg);
  const balEl = document.getElementById("bank-balance");
  if (balEl) balEl.textContent = formatEur(bal, 2);

  document.querySelectorAll(".btab[data-bank-tab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.bankTab === state.bankTab);
  });

  renderEconomyContext();
  syncGarageBalance();
  renderVehicleRecord();

  const feed = document.getElementById("bank-feed");
  if (!feed) return;
  feed.innerHTML = "";

  if (state.bankTab === "summary") {
    renderBankSummary(feed, econ);
    return;
  }

  const txs = econ.transactions || [];
  if (!txs.length) {
    feed.innerHTML = '<div class="mini-empty">No activity yet.</div>';
    if (state.selectedBankItem) renderBankDetail();
    return;
  }
  for (const tx of txs) {
    const info = summarizeTransaction(tx);
    const row = document.createElement("button");
    row.type = "button";
    row.className = "tx-row nav-item";

    const badge = document.createElement("div");
    badge.className = `tx-badge ${tx.kind || ""}`;
    badge.textContent = info.icon;

    const body = document.createElement("div");
    body.className = "tx-body";
    const title = document.createElement("div");
    title.className = "tx-title";
    title.textContent = info.label;
    const sub = document.createElement("div");
    sub.className = "tx-sub";
    sub.textContent = info.sub;
    body.append(title, sub);

    const amt = document.createElement("div");
    const val = Number(tx.amount || 0);
    amt.className = `tx-amt${val >= 0 ? " pos" : ""}`;
    amt.textContent = formatSignedEur(val);

    const chev = document.createElement("span");
    chev.className = "tx-chev";
    chev.textContent = "›";

    row.append(badge, body, amt, chev);
    row.addEventListener("click", () => openBankDetail({ type: "tx", tx }));
    feed.appendChild(row);
  }
  if (state.selectedBankItem) renderBankDetail();
}

// --- Phase 4A: Virtual Garage & Dealership ---
function round10(val) {
  return Math.round((Number(val) || 0) / 10) * 10;
}

function mergeGarageSnapshot(snap) {
  if (!snap || typeof snap !== "object") return;
  const prevCatalog = state.garage?.catalog || [];
  const prevTiers = state.garage?.tiers || [];
  state.garage = {
    ...state.garage,
    ...snap,
    catalog: Array.isArray(snap.catalog) ? snap.catalog : prevCatalog,
    tiers: Array.isArray(snap.tiers) ? snap.tiers : prevTiers,
    owned: Array.isArray(snap.owned) ? snap.owned : state.garage.owned || [],
    config: snap.config ? { ...state.garage.config, ...snap.config } : state.garage.config,
    current: snap.current ? { ...state.garage.current, ...snap.current } : state.garage.current,
  };
}

function clearGarageArm() {
  state.garageArmedKey = null;
  clearTimeout(state.garageArmedTimer);
  state.garageArmedTimer = null;
}

function armGarageAction(key) {
  if (state.garageArmedKey === key) {
    clearGarageArm();
    return true;
  }
  clearGarageArm();
  state.garageArmedKey = key;
  state.garageArmedTimer = setTimeout(() => {
    state.garageArmedKey = null;
    if (state.screen === "garage") renderGarage();
  }, 3500);
  renderGarage();
  return false;
}

function syncGarageBalance() {
  const bal = Number(state.economy?.wallet?.balance ?? 5000);
  const el = document.getElementById("gc-bal");
  if (el) {
    el.textContent = formatEur(bal, 0);
    el.classList.toggle("negative", bal < 0);
  }
  if (state.screen === "garage" && state.garageTab === "dealer") {
    renderGarage();
  } else if (state.screen === "garage" && state.selectedCarId) {
    renderCarDetail();
  }
}

function renderGarageCurrent() {
  const g = state.garage || {};
  const cur = g.current || {};
  const enforce = cur.enforce_garage !== false && g.config?.enforce_garage !== false;
  const raw = cur.raw_model || "";

  const hcOwn = document.getElementById("hc-own");
  if (hcOwn) {
    if (raw) {
      hcOwn.textContent = cur.owned ? "OWNED" : "UNOWNED";
      hcOwn.classList.toggle("owned", Boolean(cur.owned));
      hcOwn.classList.toggle("unowned", !cur.owned);
      hcOwn.classList.remove("hidden");
    } else {
      hcOwn.classList.add("hidden");
    }
  }

  const lockBtn = document.getElementById("gar-lock-btn");
  if (lockBtn) {
    lockBtn.textContent = enforce ? "Lock ON" : "Lock OFF";
    lockBtn.classList.toggle("off", !enforce);
  }

  const card = document.getElementById("gar-current");
  const modelEl = document.getElementById("gc-model");
  const chipEl = document.getElementById("gc-chip");
  const subEl = document.getElementById("gc-sub");
  const balEl = document.getElementById("gc-bal");
  if (!card || !modelEl || !chipEl || !subEl) return;

  const bal = Number(state.economy?.wallet?.balance ?? 5000);
  if (balEl) {
    balEl.textContent = formatEur(bal, 0);
    balEl.classList.toggle("negative", bal < 0);
  }

  card.classList.toggle("owned", Boolean(raw && cur.owned));
  card.classList.toggle("unowned", Boolean(raw && !cur.owned));
  chipEl.classList.toggle("owned", Boolean(raw && cur.owned));
  chipEl.classList.toggle("unowned", Boolean(raw && !cur.owned));

  if (!raw) {
    modelEl.textContent = "No Active Car";
    chipEl.textContent = "NO CAR";
    subEl.textContent = cur.needs_starter ? "Claim a free T1 starter below" : "Load Eifel Free Roam in ACE";
  } else if (cur.owned) {
    modelEl.textContent = cur.owned_car_name || raw;
    chipEl.textContent = "OWNED";
    const tTxt = cur.tier_code ? `${cur.tier_code} ${cur.tier_label || ""}`.trim() : "Owned";
    subEl.textContent = `${tTxt} · ${Number(cur.payout_mult || 1)}× job pay`;
  } else {
    modelEl.textContent = raw;
    chipEl.textContent = "UNOWNED";
    if (cur.catalog_price_eur != null) {
      const isFree = cur.needs_starter && cur.tier === "starter";
      subEl.textContent = isFree
        ? `${cur.tier_code || "T1"} · FREE starter claim`
        : `${cur.tier_code || ""} Dealer: ${formatEur(cur.catalog_price_eur, 0)}`.trim();
    } else {
      subEl.textContent = "Unlisted — link or import below";
    }
  }
  if (state.screen === "vehicle") renderVehicleRecord();
}

async function buyGarageCar(payload, label) {
  if (state.garageBusy) return;
  state.garageBusy = true;
  clearGarageArm();
  try {
    const res = await apiReq("POST", "/api/garage/buy", payload);
    if (res.economy) {
      state.economy = res.economy;
      renderEconomy();
    }
    if (res.garage) mergeGarageSnapshot(res.garage);
    state.garageTab = "owned";
    renderGarage();
    renderContracts();
  } catch (err) {
    showNotif(label || "Purchase Failed", err.message, "!", 3200, "warn");
  } finally {
    state.garageBusy = false;
  }
}

async function sellGarageCar(carId) {
  if (state.garageBusy) return;
  state.garageBusy = true;
  clearGarageArm();
  try {
    const res = await apiReq("POST", "/api/garage/sell", { car_id: carId });
    if (res.economy) {
      state.economy = res.economy;
      renderEconomy();
    }
    if (res.garage) mergeGarageSnapshot(res.garage);
    renderGarage();
    renderContracts();
  } catch (err) {
    showNotif("Sale Failed", err.message, "!", 3000, "warn");
  } finally {
    state.garageBusy = false;
  }
}

async function linkGarageCar(carId) {
  if (state.garageBusy) return;
  state.garageBusy = true;
  try {
    const res = await apiReq("POST", "/api/garage/link", { car_id: carId });
    if (res.garage) mergeGarageSnapshot(res.garage);
    renderGarage();
    renderContracts();
  } catch (err) {
    showNotif("Link Failed", err.message, "!", 3200, "warn");
  } finally {
    state.garageBusy = false;
  }
}

function formatPiBadge(item) {
  if (item?.pi == null) return null;
  const pill = document.createElement("span");
  pill.className = `gar-pi-pill${item.pi_verified ? " verified" : ""}`;
  pill.textContent = item.pi_verified ? `PI ${item.pi}` : `PI ~${item.pi}`;
  pill.title = item.pi_verified ? "Verified ACE 0.10 index" : "Estimated index (tap car to edit)";
  return pill;
}

function buildSpecLine(item) {
  const line = document.createElement("div");
  line.className = "gar-spec-line";
  const left = document.createElement("span");
  const parts = [];
  if (item?.power_hp != null) parts.push(`${item.power_hp} hp`);
  if (item?.weight_kg != null) parts.push(fmtMass(item.weight_kg));
  if (item?.drivetrain) parts.push(item.drivetrain);
  left.textContent = parts.length ? parts.join(" · ") : "Custom vehicle";
  const chev = document.createElement("span");
  chev.className = "gar-spec-chev";
  chev.textContent = "Specs ›";
  line.append(left, chev);
  return line;
}

function openCarDetail(catalogId) {
  state.selectedCarId = catalogId || null;
  state.piEditorOpen = false;
  clearGarageArm();
  renderCarDetail();
}

function closeCarDetail() {
  state.selectedCarId = null;
  state.piEditorOpen = false;
  clearGarageArm();
  document.getElementById("gar-detail-sheet")?.classList.add("hidden");
  if (state.screen === "garage") renderFocus();
}

async function saveCarPi(catalogId, rawValue) {
  if (state.garageBusy || !catalogId) return;
  const trimmed = rawValue == null ? "" : String(rawValue).trim();
  let acePi = null;
  if (trimmed !== "") {
    const parsed = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 9999) {
      showNotif("Invalid Index", "Enter a whole number between 1 and 9999.", "!", 2600, "warn");
      return;
    }
    acePi = parsed;
  }
  state.garageBusy = true;
  try {
    const res = await apiReq("POST", "/api/garage/pi", { catalog_id: catalogId, ace_pi: acePi });
    if (res.garage) mergeGarageSnapshot(res.garage);
    state.piEditorOpen = false;
    renderGarage();
    showNotif(
      acePi != null ? `ACE Index · ${acePi}` : "Index Reset",
      acePi != null ? "Saved verified rating." : "Reverted to estimated index.",
      "★",
      2200
    );
  } catch (err) {
    showNotif("Save Failed", err.message, "!", 2800, "warn");
  } finally {
    state.garageBusy = false;
  }
}

function renderCarDetail() {
  const sheet = document.getElementById("gar-detail-sheet");
  if (!sheet) return;
  const cid = state.selectedCarId;
  if (!cid) {
    sheet.classList.add("hidden");
    return;
  }
  const g = state.garage || {};
  const owned = g.owned || [];
  const catalog = g.catalog || [];
  const cur = g.current || {};
  const ownedEntry = owned.find((c) => c.catalog_id === cid) || null;
  const catEntry = catalog.find((c) => c.id === cid) || null;
  const item = ownedEntry || catEntry;
  if (!item) {
    sheet.classList.add("hidden");
    state.selectedCarId = null;
    return;
  }

  const tierKey = item.tier || "starter";
  const tierEl = document.getElementById("gd-tier");
  tierEl.className = `gar-tier-tag ${tierKey}`;
  tierEl.textContent = `${item.tier_code || "T1"} ${item.tier_label || "Starter"}`;

  const catParts = [];
  if (item.year) catParts.push(String(item.year));
  if (item.category) catParts.push(item.category);
  document.getElementById("gd-cat").textContent = catParts.join(" · ") || "Custom Import";

  document.getElementById("gd-make").textContent = item.make || "ACE Vehicle";
  document.getElementById("gd-name").textContent = item.name || cid;

  const isDriving = Boolean(ownedEntry && cur.owned_car_id === ownedEntry.id);
  const stTag = document.getElementById("gd-status-tag");
  if (isDriving || ownedEntry) {
    stTag.textContent = isDriving ? "DRIVING" : "OWNED";
    stTag.classList.remove("hidden");
  } else {
    stTag.classList.add("hidden");
  }

  const piBox = document.getElementById("gd-pi-box");
  const verified = Boolean(item.pi_verified && item.pi != null);
  piBox.classList.toggle("verified", verified);
  document.getElementById("gd-pi-val").textContent =
    item.pi == null ? "--" : verified ? String(item.pi) : `~${item.pi}`;
  document.getElementById("gd-pi-lbl").textContent =
    item.pi == null ? "NO INDEX" : verified ? "ACE INDEX" : "EST. INDEX";
  document.getElementById("gd-mult-pill").textContent = `${Number(item.payout_mult || 1)}× job pay`;
  const pct = item.pi == null ? 0 : Math.max(4, Math.min(100, (Number(item.pi) / 1000) * 100));
  document.getElementById("gd-pi-fill").style.width = `${pct}%`;

  const editor = document.getElementById("gd-pi-editor");
  const clearBtn = document.getElementById("gd-pi-clear-btn");
  editor.classList.toggle("hidden", !state.piEditorOpen);
  clearBtn.classList.toggle("hidden", !verified);

  document.getElementById("gd-hp").textContent = item.power_hp != null ? `${item.power_hp} hp` : "--";
  document.getElementById("gd-tq").textContent = item.torque_nm != null ? fmtTorque(item.torque_nm) : "--";
  document.getElementById("gd-wt").textContent =
    item.weight_kg != null ? fmtMass(item.weight_kg) : "--";
  document.getElementById("gd-pw").textContent = item.hp_per_ton != null ? fmtPowerPerTon(item.hp_per_ton) : "--";
  document.getElementById("gd-kp").textContent = item.kg_per_hp != null ? fmtMassPerHp(item.kg_per_hp) : "";
  document.getElementById("gd-drv").textContent = item.drivetrain || "--";
  document.getElementById("gd-gbx").textContent = item.gearbox || "--";

  const needsStarter = owned.length === 0;
  const isFree = !ownedEntry && needsStarter && tierKey === "starter";
  const bal = Number(state.economy?.wallet?.balance ?? 5000);
  const price = isFree ? 0 : Number((catEntry || item).price_eur ?? item.purchase_price ?? 0);
  const resale = Number(item.resale_eur || 0);

  const rowsEl = document.getElementById("gd-rows");
  rowsEl.innerHTML = "";
  const addRow = (label, value, cls = "") => {
    const r = document.createElement("div");
    r.className = "gd-row";
    const s = document.createElement("span");
    s.textContent = label;
    const st = document.createElement("strong");
    if (cls) st.className = cls;
    st.textContent = value;
    r.append(s, st);
    rowsEl.appendChild(r);
  };
  if (item.engine) addRow("Engine", item.engine);
  if (ownedEntry) {
    addRow(
      "Acquired",
      ownedEntry.is_starter ? "Free starter" : formatEur(ownedEntry.purchase_price || 0, 0),
      ownedEntry.is_starter ? "pos" : ""
    );
    addRow("Trade-In (70%)", resale > 0 ? formatEur(resale, 0) : moneyText("€0 (starter)"));
    const jobs = Number(ownedEntry.jobs_completed || 0);
    addRow("Career Stats", `${fmtKm(ownedEntry.km_driven)} · ${jobs} ${jobs === 1 ? "job" : "jobs"}`);
  } else {
    addRow("Dealer Price", isFree ? "FREE" : formatEur(price, 0), isFree ? "pos" : "gold");
    addRow("Trade-In (70%)", isFree ? moneyText("€0 (starter)") : formatEur(resale, 0));
    if (!isFree && bal < price) {
      addRow("Shortfall", `Need ${formatEur(price - bal, 0)} more`, "warn");
    }
  }

  const noteEl = document.getElementById("gd-note");
  if (item.power_hp == null) {
    noteEl.textContent = "Custom-imported ACE vehicle. Tap Edit above to record its in-game index.";
  } else if (verified) {
    noteEl.textContent = "Index verified by you. Reference HP, torque & weight may vary by ACE trim or setup.";
  } else {
    noteEl.textContent =
      "Reference specs & estimated PI — ACE packs official ratings inside content.kspkg. Tap Edit above to save ACE's exact index.";
  }

  const actEl = document.getElementById("gd-actions");
  actEl.innerHTML = "";
  if (ownedEntry) {
    if (cur.can_link) {
      const lBtn = document.createElement("button");
      lBtn.className = "gar-act-btn link";
      lBtn.textContent = "Link Current";
      lBtn.addEventListener("click", () => linkGarageCar(ownedEntry.id));
      actEl.appendChild(lBtn);
    }
    if (!cur.can_link) {
      const info = document.createElement("div");
      info.className = "gd-owned-banner";
      info.textContent = isDriving ? "✓ Currently Driving" : "Owned — visit a Garage to change car";
      actEl.appendChild(info);
    }
    if (owned.length > 1) {
      const armKey = `sell:${ownedEntry.id}`;
      const armed = state.garageArmedKey === armKey;
      const sBtn = document.createElement("button");
      sBtn.className = `gar-act-btn ${armed ? "armed" : "sell"}`;
      sBtn.textContent = armed ? "Confirm?" : resale > 0 ? `Sell · +${formatEur(resale, 0)}` : "Remove Starter";
      sBtn.addEventListener("click", async () => {
        if (armGarageAction(armKey)) {
          await sellGarageCar(ownedEntry.id);
        }
      });
      actEl.appendChild(sBtn);
    }
  } else if (catEntry) {
    const canAfford = isFree || bal >= price;
    const armKey = `buy:${catEntry.id}`;
    const armed = state.garageArmedKey === armKey;
    const bBtn = document.createElement("button");
    bBtn.className = `gar-act-btn ${armed ? "armed" : isFree ? "free" : "buy"}${!canAfford ? " unaffordable" : ""}`;
    bBtn.textContent = armed
      ? "Confirm Purchase?"
      : isFree
      ? "Claim Free Starter"
      : `Buy · ${formatEur(price, 0)}`;
    bBtn.addEventListener("click", () => {
      if (!canAfford) {
        showNotif("Insufficient Funds", `Need ${formatEur(price - bal, 0)} more for ${catEntry.name}.`, "€", 2800, "warn");
        return;
      }
      if (isFree || armGarageAction(armKey)) {
        buyGarageCar({ catalog_id: catEntry.id }, isFree ? "Starter Claim Failed" : "Purchase Failed");
      }
    });
    actEl.appendChild(bBtn);
  }

  sheet.classList.remove("hidden");
}

function buildCatalogCard(entry, { isOwned, needsStarter, balance, starterMode }) {
  const isFree = needsStarter && entry.tier === "starter";
  const price = isFree ? 0 : Number(entry.price_eur || 0);
  const canAfford = isOwned || isFree || balance >= price;

  const card = document.createElement("div");
  card.className = `gar-card${!canAfford ? " unaffordable" : ""}`;
  card.addEventListener("click", () => openCarDetail(entry.id));

  const top = document.createElement("div");
  top.className = "gar-row-top";
  const badges = document.createElement("div");
  badges.className = "gar-badges";
  const tTag = document.createElement("span");
  tTag.className = `gar-tier-tag ${entry.tier}`;
  tTag.textContent = `${entry.tier_code} ${entry.tier_label}`;
  const piPill = formatPiBadge(entry);
  const mult = document.createElement("span");
  mult.className = "gar-mult";
  mult.textContent = `${Number(entry.payout_mult || 1)}× pay`;
  if (piPill) badges.append(tTag, piPill, mult);
  else badges.append(tTag, mult);

  const pr = document.createElement("span");
  pr.className = `gar-price${isFree ? " free" : ""}`;
  pr.textContent = isFree ? "FREE" : formatEur(price, 0);
  top.append(badges, pr);

  const name = document.createElement("div");
  name.className = "gar-name";
  name.textContent = entry.name;

  const specLine = buildSpecLine(entry);

  const foot = document.createElement("div");
  foot.className = "gar-row-foot";
  const stat = document.createElement("span");
  stat.className = "gar-stat";
  stat.textContent = isFree
    ? "Free starter vehicle"
    : canAfford
    ? `${entry.category || entry.make} · Resale ${formatEur(entry.resale_eur || 0, 0)}`
    : `Need ${formatEur(price - balance, 0)} more`;

  const btns = document.createElement("div");
  btns.className = "gar-btns";
  if (isOwned) {
    const tag = document.createElement("span");
    tag.className = "gar-owned-pill";
    tag.textContent = "OWNED";
    btns.appendChild(tag);
  } else {
    const armKey = `buy:${entry.id}`;
    const armed = state.garageArmedKey === armKey;
    const btn = document.createElement("button");
    btn.className = `gar-act-btn nav-item ${armed ? "armed" : isFree ? "free" : "buy"}`;
    btn.textContent = armed ? "Confirm?" : isFree ? "Claim Free" : "Buy";
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (!canAfford) {
        showNotif("Insufficient Funds", `Need ${formatEur(price - balance, 0)} more for ${entry.name}.`, "€", 2800, "warn");
        return;
      }
      if (isFree && starterMode) {
        buyGarageCar({ catalog_id: entry.id }, "Starter Claim Failed");
        return;
      }
      if (isFree || armGarageAction(armKey)) {
        buyGarageCar({ catalog_id: entry.id }, "Purchase Failed");
      }
    });
    btns.appendChild(btn);
  }

  foot.append(stat, btns);
  card.append(top, name, specLine, foot);
  return card;
}

function renderGarage() {
  renderGarageCurrent();
  const g = state.garage || {};
  const owned = g.owned || [];
  const catalog = g.catalog || [];
  const tiers = g.tiers || [];
  const cur = g.current || {};
  const needsStarter = owned.length === 0;
  const bal = Number(state.economy?.wallet?.balance ?? 5000);

  const tabOwned = document.getElementById("gtab-owned");
  if (tabOwned) tabOwned.textContent = owned.length ? `My Cars (${owned.length})` : "My Cars";
  document.querySelectorAll(".btab[data-garage-tab]").forEach((b) =>
    b.classList.toggle("active", b.dataset.garageTab === state.garageTab)
  );

  const tierBar = document.getElementById("gar-tier-bar");
  if (tierBar) {
    tierBar.classList.toggle("hidden", state.garageTab !== "dealer");
    tierBar.querySelectorAll(".gt-pill").forEach((p) =>
      p.classList.toggle("active", p.dataset.garTier === state.garageTier)
    );
  }

  const customCard = document.getElementById("gar-custom-card");
  if (customCard) {
    const showCustom = Boolean(cur.uncataloged) && (state.garageTab === "dealer" || needsStarter);
    customCard.classList.toggle("hidden", !showCustom);
    if (showCustom) {
      document.getElementById("gcc-name").textContent = cur.raw_model;
      document.getElementById("gcc-sub").textContent = needsStarter
        ? "Unlisted car — claim as your free T1 starter or buy at its tier:"
        : "Import your live car directly (or use Link Current on an owned car):";
      const wrap = document.getElementById("gcc-tiers");
      wrap.innerHTML = "";
      for (const t of tiers) {
        const isFree = needsStarter && t.key === "starter";
        const price = isFree ? 0 : Number(t.custom_price || 5000);
        const canAfford = isFree || bal >= price;
        const armKey = `custom:${t.key}`;
        const armed = state.garageArmedKey === armKey;
        const btn = document.createElement("button");
        btn.className = `gcc-tbtn nav-item${armed ? " armed" : isFree ? " free" : ""}${!canAfford ? " unaffordable" : ""}`;
        btn.textContent = armed ? "OK?" : `${t.code}\n${isFree ? "FREE" : `${currencySign()}${Math.round(price / 1000)}k`}`;
        btn.style.whiteSpace = "pre-line";
        btn.addEventListener("click", () => {
          if (!canAfford) {
            showNotif("Insufficient Funds", `Need ${formatEur(price - bal, 0)} more for ${t.code} import.`, "€", 2600, "warn");
            return;
          }
          if (isFree || armGarageAction(armKey)) {
            buyGarageCar({ tier: t.key, raw_model: cur.raw_model }, "Import Failed");
          }
        });
        wrap.appendChild(btn);
      }
    }
  }

  const feed = document.getElementById("gar-feed");
  if (!feed) return;
  feed.innerHTML = "";

  if (state.garageTab === "owned") {
    if (needsStarter) {
      const intro = document.createElement("div");
      intro.className = "gar-starter-intro";
      intro.innerHTML = moneyText("<strong>Pick Your Free Starter</strong><p>Claim 1 Tier 1 car for €0 to start career contracts and keep your €5,000 bankroll. Visit a Garage in ACE to change cars.</p>");
      feed.appendChild(intro);
      const starters = catalog.filter((c) => c.tier === "starter");
      if (!starters.length) {
        const empty = document.createElement("div");
        empty.className = "mini-empty";
        empty.textContent = "Loading starter catalog…";
        feed.appendChild(empty);
      } else {
        for (const entry of starters) {
          feed.appendChild(
            buildCatalogCard(entry, { isOwned: false, needsStarter: true, balance: bal, starterMode: true })
          );
        }
      }
      if (state.screen === "garage") renderFocus();
      if (state.selectedCarId) renderCarDetail();
      return;
    }

    for (const car of owned) {
      const isDriving = cur.owned_car_id === car.id;
      const card = document.createElement("div");
      card.className = `gar-card${isDriving ? " driving" : ""}`;
      card.addEventListener("click", () => openCarDetail(car.catalog_id));

      const top = document.createElement("div");
      top.className = "gar-row-top";
      const badges = document.createElement("div");
      badges.className = "gar-badges";
      const tTag = document.createElement("span");
      tTag.className = `gar-tier-tag ${car.tier}`;
      tTag.textContent = `${car.tier_code} ${car.tier_label}`;
      const piPill = formatPiBadge(car);
      const mult = document.createElement("span");
      mult.className = "gar-mult";
      mult.textContent = `${Number(car.payout_mult || 1)}× pay`;
      if (piPill) badges.append(tTag, piPill, mult);
      else badges.append(tTag, mult);
      top.appendChild(badges);
      if (isDriving) {
        const drv = document.createElement("span");
        drv.className = "gar-driving-tag";
        drv.textContent = "DRIVING";
        top.appendChild(drv);
      }

      const name = document.createElement("div");
      name.className = "gar-name";
      name.textContent = car.name;

      const specLine = buildSpecLine(car);

      const foot = document.createElement("div");
      foot.className = "gar-row-foot";
      const stat = document.createElement("span");
      stat.className = "gar-stat";
      const jobs = Number(car.jobs_completed || 0);
      stat.textContent = `${fmtKm(car.km_driven)} · ${jobs} ${jobs === 1 ? "job" : "jobs"}`;

      const btns = document.createElement("div");
      btns.className = "gar-btns";
      if (cur.can_link) {
        const lBtn = document.createElement("button");
        lBtn.className = "gar-act-btn link nav-item";
        lBtn.textContent = "Link Current";
        lBtn.title = `Bind live ACE string '${cur.raw_model}' to ${car.name}`;
        lBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          linkGarageCar(car.id);
        });
        btns.appendChild(lBtn);
      }
      if (owned.length > 1) {
        const armKey = `sell:${car.id}`;
        const armed = state.garageArmedKey === armKey;
        const refund = Number(car.resale_eur || 0);
        const sBtn = document.createElement("button");
        sBtn.className = `gar-act-btn nav-item ${armed ? "armed" : "sell"}`;
        sBtn.textContent = armed ? "Confirm?" : refund > 0 ? `Sell ${formatEur(refund, 0)}` : "Remove";
        sBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          if (armGarageAction(armKey)) sellGarageCar(car.id);
        });
        btns.appendChild(sBtn);
      }
      foot.append(stat, btns);
      card.append(top, name, specLine, foot);
      feed.appendChild(card);
    }
    if (state.screen === "garage") renderFocus();
    if (state.selectedCarId) renderCarDetail();
    return;
  }

  // Dealership tab
  const ownedIds = new Set(owned.map((c) => c.catalog_id));
  const items =
    state.garageTier === "all" ? catalog : catalog.filter((c) => c.tier === state.garageTier);
  if (!items.length) {
    feed.innerHTML = '<div class="mini-empty">No dealership vehicles in this tier.</div>';
    if (state.selectedCarId) renderCarDetail();
    return;
  }
  for (const entry of items) {
    feed.appendChild(
      buildCatalogCard(entry, {
        isOwned: ownedIds.has(entry.id),
        needsStarter,
        balance: bal,
        starterMode: false,
      })
    );
  }
  if (state.screen === "garage") renderFocus();
  if (state.selectedCarId) renderCarDetail();
}

// --- Compact Embedded EVO Vector Map ---
const mapStage = document.getElementById("pm-map-stage");
const mapCanvas = document.getElementById("phone-map-canvas");
const mapCtx = mapCanvas.getContext("2d");
const mapLayer = new MapTileLayer();
const vectorMap = new EvoVectorMap();
const pMap = {
  width: 300,
  height: 480,
  pxPerMeter: 0.56,
  savedDriveZoom: 0.62,
  headingUp: true,
  follow: true,
  overviewMode: false,
  camX: 4030.0,
  camZ: 4801.0,
  camHeading: Math.PI,
  hasCar: false,
  lastFrameMs: 0,
  dragging: false,
  panning: false,
  dragStartPt: { x: 0, y: 0 },
  dragMoved: 0,
  lastPt: { x: 0, y: 0 },
};

const MAP_DRAG_THRESHOLD_PX = 8;

function isNavModeActive() {
  return true;
}

function isNavTiltActive() {
  return !pMap.overviewMode;
}

function getMapViewHeading() {
  if (pMap.overviewMode) return Math.PI;
  return pMap.headingUp ? pMap.camHeading : Math.PI;
}

function getFollowCameraTarget(car, viewHeading) {
  // In 3D Nav Mode anchor car right on the 3D pivot (50% X, 74% canvas Y = 72% down screen)
  const tiltFactor = isNavTiltActive() ? 0.24 : 0.13;
  const lookAheadM = pMap.headingUp && !pMap.overviewMode
    ? (tiltFactor * pMap.height) / Math.max(0.08, pMap.pxPerMeter)
    : 0;
  return {
    x: car.x - Math.sin(viewHeading) * lookAheadM,
    z: car.z + Math.cos(viewHeading) * lookAheadM,
  };
}

function resizePhoneMap() {
  const cw = mapCanvas.offsetWidth;
  const ch = mapCanvas.offsetHeight;
  if (cw < 20 || ch < 20) return;
  const dpr = window.devicePixelRatio || 1;
  pMap.width = cw;
  pMap.height = ch;
  mapCanvas.width = Math.round(cw * dpr);
  mapCanvas.height = Math.round(ch * dpr);
  mapCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function eventToCanvasCoords(ev) {
  const stageRect = (mapStage || mapCanvas).getBoundingClientRect();
  const sx = ev.clientX - stageRect.left;
  const sy = ev.clientY - stageRect.top;
  if (mapCanvas.classList.contains("nav-3d")) {
    return {
      x: sx + stageRect.width * 0.31,
      y: sy + stageRect.height * 0.54,
    };
  }
  return { x: sx, y: sy };
}
window.addEventListener("resize", resizePhoneMap);

mapCanvas.addEventListener(
  "wheel",
  (ev) => {
    ev.preventDefault();
    const f = ev.deltaY < 0 ? 1.2 : 1 / 1.2;
    pMap.pxPerMeter = Math.max(0.08, Math.min(4.5, pMap.pxPerMeter * f));
  },
  { passive: false }
);
const elPmCenter = document.getElementById("pm-center");
const elPmRecenterPill = document.getElementById("pm-recenter-pill");
const elPmAttrib = document.getElementById("pm-attrib");
function syncFollowBtn() {
  elPmCenter?.classList.toggle("following", pMap.follow);
  if (elPmCenter) elPmCenter.title = pMap.follow ? "Following car" : "Re-center on car";
  if (elPmRecenterPill) {
    elPmRecenterPill.classList.toggle("hidden", pMap.follow && !pMap.overviewMode);
    elPmRecenterPill.classList.toggle("lifted", Boolean(state.inspectedPoi));
  }
  if (elPmAttrib) {
    elPmAttrib.classList.toggle("lifted", Boolean(state.inspectedPoi));
  }
  syncMapNavMode();
}
syncFollowBtn();

function syncMapNavMode() {
  const sec = document.getElementById("screen-maps");
  const navOn = isNavModeActive();
  const showChrome = navOn && !state.placesOpen;
  const tilted = isNavTiltActive();
  const wasTilted = Boolean(mapCanvas?.classList.contains("nav-3d"));
  sec?.classList.toggle("nav-active", navOn);
  sec?.classList.toggle("nav-tilted", tilted);
  mapCanvas?.classList.toggle("nav-3d", tilted);
  if (wasTilted !== tilted && state.screen === "maps") {
    resizePhoneMap();
  }
  document.getElementById("pm-right-rail")?.classList.toggle("hidden", !showChrome);
  document.getElementById("pm-trip-dock")?.classList.toggle("hidden", !showChrome);
  const styleBtn = document.getElementById("pm-rr-style");
  if (styleBtn) {
    const isSat = state.mapStyle === "satellite";
    styleBtn.classList.toggle("sat-on", isSat);
    styleBtn.title = isSat ? "Satellite View — tap for World Map" : "World Map — tap for Satellite";
  }
  const ovBtn = document.getElementById("pm-rr-overview");
  if (ovBtn) {
    ovBtn.classList.toggle("hidden", !state.waypoint);
    ovBtn.classList.toggle("active", Boolean(pMap.overviewMode));
    ovBtn.title = pMap.overviewMode ? "Return to 3D Drive View" : "Show Full Route Overview";
  }
  const compBtn = document.getElementById("pm-rr-compass");
  if (compBtn) {
    compBtn.classList.toggle("active", !pMap.headingUp && !pMap.overviewMode);
    compBtn.title = pMap.headingUp ? "Car-Up — tap for North-Up" : "North-Up — tap for Car-Up";
  }
}

function cancelMapDrag() {
  pMap.dragging = false;
  pMap.panning = false;
  pMap.dragMoved = 0;
}

mapCanvas.addEventListener("pointerdown", (ev) => {
  if (ev.button !== 0 && ev.pointerType === "mouse") return;
  ev.preventDefault();
  pMap.dragging = true;
  pMap.panning = false;
  pMap.dragMoved = 0;
  pMap.dragStartPt = { x: ev.clientX, y: ev.clientY };
  pMap.lastPt = { x: ev.clientX, y: ev.clientY };
  try { mapCanvas.setPointerCapture(ev.pointerId); } catch {}
});
mapCanvas.addEventListener("pointermove", (ev) => {
  if (!pMap.dragging || state.screen !== "maps") return;
  const totalDist = Math.hypot(ev.clientX - pMap.dragStartPt.x, ev.clientY - pMap.dragStartPt.y);
  pMap.dragMoved = Math.max(pMap.dragMoved, totalDist);
  if (!pMap.panning) {
    if (totalDist < MAP_DRAG_THRESHOLD_PX) return;
    pMap.panning = true;
    pMap.lastPt = { x: ev.clientX, y: ev.clientY };
    if (pMap.follow) {
      pMap.follow = false;
      syncFollowBtn();
    }
    return;
  }
  const dx = ev.clientX - pMap.lastPt.x;
  const dy = ev.clientY - pMap.lastPt.y;
  pMap.lastPt = { x: ev.clientX, y: ev.clientY };
  const h = getMapViewHeading();
  const rightM = -dx / pMap.pxPerMeter;
  const fwdM = dy / pMap.pxPerMeter;
  pMap.camX += rightM * -Math.cos(h) + fwdM * -Math.sin(h);
  pMap.camZ += rightM * -Math.sin(h) + fwdM * Math.cos(h);
});
function endMapDrag(ev) {
  if (!pMap.dragging) return;
  const wasPanning = pMap.panning;
  pMap.dragging = false;
  pMap.panning = false;
  try { mapCanvas.releasePointerCapture(ev.pointerId); } catch {}
  if (ev.type === "pointerup" && !wasPanning && state.screen === "maps") {
    const pt = eventToCanvasCoords(ev);
    const hit = findPoiNearScreen(pt.x, pt.y, 22);
    state.inspectedPoi = hit || null;
    renderInspectCard();
  }
}
mapCanvas.addEventListener("pointerup", endMapDrag);
mapCanvas.addEventListener("pointercancel", endMapDrag);
mapCanvas.addEventListener("lostpointercapture", cancelMapDrag);
window.addEventListener("blur", cancelMapDrag);

mapCanvas.addEventListener("contextmenu", (ev) => {
  ev.preventDefault();
  if (state.screen !== "maps") return;
  const pt = eventToCanvasCoords(ev);
  const sx = pt.x;
  const sy = pt.y;

  // Right-click on active waypoint clears navigation
  if (state.waypoint) {
    const wsp = worldToPhoneScreen(state.waypoint.x, state.waypoint.z);
    if (Math.hypot(sx - wsp.x, sy - wsp.y) <= 22) {
      clearWaypoint(true);
      return;
    }
  }
  const hit = findPoiNearScreen(sx, sy, 24);
  if (hit) {
    setWaypointFromPoi(hit);
  } else {
    const wpt = screenToPhoneWorld(sx, sy);
    setWaypoint({
      x: wpt.x,
      z: wpt.z,
      name: "Custom Waypoint",
      category: "custom",
      poiId: null,
      radius_m: 30,
    });
  }
});

function screenToPhoneWorld(sx, sy) {
  const h = getMapViewHeading();
  const rightM = (sx - pMap.width / 2) / pMap.pxPerMeter;
  const fwdM = (pMap.height / 2 - sy) / pMap.pxPerMeter;
  return {
    x: pMap.camX + rightM * -Math.cos(h) + fwdM * -Math.sin(h),
    z: pMap.camZ + rightM * -Math.sin(h) + fwdM * Math.cos(h),
  };
}

function findPoiNearScreen(sx, sy, maxPx = 22) {
  let best = null;
  let bestD = maxPx;
  for (const poi of state.pois) {
    const sp = worldToPhoneScreen(poi.x, poi.z);
    // Markers sit slightly above (sp.x, sp.y), centered near (sp.x, sp.y - 10)
    const d = Math.min(Math.hypot(sx - sp.x, sy - sp.y), Math.hypot(sx - sp.x, sy - (sp.y - 10)));
    if (d <= bestD) {
      bestD = d;
      best = poi;
    }
  }
  return best;
}

function renderInspectCard() {
  const card = document.getElementById("pm-inspect-card");
  if (!card) return;
  const poi = state.inspectedPoi;
  if (!poi) {
    card.classList.add("hidden");
    syncFollowBtn();
    return;
  }
  syncFollowBtn();
  const meta = PHONE_POI_META[poi.category] || PHONE_POI_META.custom;
  const badge = document.getElementById("mic-badge");
  badge.style.background = meta.color;
  badge.textContent = poi.category === "blitzer" && poi.speed_limit_kmh ? String(speedValue(poi.speed_limit_kmh)) : meta.glyph;
  document.getElementById("mic-title").textContent = displayPoiName(poi);
  const car = state.telemetry?.connected ? state.telemetry.car : null;
  const dStr = car ? ` · ${formatDist(Math.hypot(poi.x - car.x, poi.z - car.z))}` : "";
  document.getElementById("mic-sub").textContent = `${poiCategoryLabel(poi)}${dStr}`;
  card.classList.remove("hidden");
}

function formatEtaClock(etaSec) {
  const addMin = Math.max(0, Math.round(etaSec / 60));
  const clk = state.telemetry?.clock;
  if (clk && Number.isFinite(Number(clk.hour)) && Number.isFinite(Number(clk.minute))) {
    const totalMin = ((Number(clk.hour) * 60 + Number(clk.minute) + addMin) % 1440 + 1440) % 1440;
    const hh = String(Math.floor(totalMin / 60)).padStart(2, "0");
    const mm = String(totalMin % 60).padStart(2, "0");
    return `${hh}:${mm}`;
  }
  const dt = new Date(Date.now() + addMin * 60000);
  return `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
}

function setTripDockAction(mode) {
  const btn = document.getElementById("pm-td-exit");
  if (!btn) return;
  btn.classList.remove("browse", "track");
  btn.dataset.dockAction = mode;
  if (mode === "exit") {
    btn.textContent = "Exit";
    btn.title = "Stop GPS Navigation";
  } else if (mode === "taxi") {
    btn.textContent = "Taxi";
    btn.title = "Open NurbTaxi Details";
    btn.classList.add("track");
  } else {
    btn.textContent = "Places";
    btn.title = "Places, Nearest Gas & Garages";
    btn.classList.add("browse");
  }
}

function updateTripDock(distM, car) {
  const etaEl = document.getElementById("pm-td-eta");
  const metaEl = document.getElementById("pm-td-meta");
  if (!etaEl || !metaEl) return;
  const wp = state.waypoint;
  if (!wp) return;

  setTripDockAction("exit");
  etaEl.classList.remove("warn", "danger", "cruise");
  const isJobWp = Boolean(wp.jobKey);
  const isRideWp = wp.jobType === "passenger";
  const isTaxiWp = wp.jobType === "taxi";
  const cl = state.contractLive;

  if (isJobWp && cl?.vehicle_locked) {
    etaEl.textContent = "Car Locked";
    etaEl.classList.add("danger");
    metaEl.textContent = isRideWp || isTaxiWp ? "Switch to owned 2+ seat car" : "Switch to an owned car";
    return;
  }
  if (isJobWp && cl?.in_zone) {
    etaEl.classList.add("warn");
    if (isRideWp || isTaxiWp) {
      etaEl.textContent = cl.dwell_sec > 0
        ? `${cl.stage === "to_dropoff" ? "Drop-off" : "Boarding"} ${cl.dwell_sec.toFixed(1)}s`
        : "Stop 1.5s";
      metaEl.textContent = wp.name || "Zone reached";
    } else {
      etaEl.textContent = cl.dwell_sec > 0
        ? `${cl.stage === "to_dropoff" ? "Unloading" : "Loading"} ${cl.dwell_sec.toFixed(1)}s`
        : "Stop 1.5s";
      metaEl.textContent = wp.name || "Zone reached";
    }
    return;
  }

  const speedMs = Math.max(0, Number(car?.speed_kmh || 0)) / 3.6;
  // Realistic Eifel cruise speed (~78 km/h) smoothly blended with live speed
  const cruiseMs = 21.7;
  const effSpeedMs = speedMs >= 8 ? speedMs * 0.45 + cruiseMs * 0.55 : cruiseMs;
  const etaSec = distM / Math.max(8, effSpeedMs);
  if (etaSec < 45) {
    etaEl.textContent = "< 1 min";
  } else {
    const mins = Math.max(1, Math.round(etaSec / 60));
    if (mins >= 60) {
      const hrs = Math.floor(mins / 60);
      const remM = mins % 60;
      etaEl.textContent = remM ? `${hrs} hr ${remM} min` : `${hrs} hr`;
    } else {
      etaEl.textContent = `${mins} min`;
    }
  }
  const arrClk = formatEtaClock(etaSec);
  const starTxt =
    (isRideWp || isTaxiWp) && wp.jobStage === "to_dropoff" && cl?.stars != null
      ? ` · ★ ${Number(cl.stars).toFixed(1)}`
      : "";
  metaEl.textContent = `${formatDist(distM)} · ${arrClk}${starTxt}`;
}

function updateTripDockTrackLap(isTaxi, clLive, nordLive) {
  const etaEl = document.getElementById("pm-td-eta");
  const metaEl = document.getElementById("pm-td-meta");
  if (!etaEl || !metaEl) return;
  etaEl.classList.remove("warn", "danger", "cruise");
  setTripDockAction("taxi");
  if (isTaxi && clLive?.vehicle_locked) {
    etaEl.textContent = "Car Locked";
    etaEl.classList.add("danger");
    metaEl.textContent = "Switch to owned 2+ seat car";
    return;
  }
  if (isTaxi) {
    if (clLive?.lap_armed || nordLive?.armed || nordLive?.active) {
      etaEl.textContent = formatClockSec(clLive?.elapsed_sec || nordLive?.elapsed_sec || 0);
      const starTxt = clLive?.stars != null ? ` · ★ ${Number(clLive.stars).toFixed(1)}` : "";
      const dmg = clLive?.damage_taken ?? nordLive?.damage_taken ?? 0;
      const maxDmg = clLive?.max_new_damage || nordLive?.max_new_damage || 100;
      metaEl.textContent = `${dmg}/${maxDmg} dmg${starTxt}`;
    } else {
      etaEl.textContent = "Enter Track";
      etaEl.classList.add("warn");
      metaEl.textContent = `${formatDist(clLive?.distance_m || 0)} to Antoniusbuche`;
    }
    return;
  }
  const elapsed = Number(nordLive?.elapsed_sec || 0);
  const dmg = Math.round(Number(nordLive?.damage_taken || 0));
  const maxDmg = Math.round(Number(nordLive?.max_new_damage || state.nordschleife?.rules?.max_new_damage || 100));
  const isExam = Boolean(nordLive?.exam_session_active || nordLive?.is_exam);
  const lic = state.nordschleife?.license || {};
  const reqLaps = Math.max(1, Number(lic.required_laps || 3));
  const curExamLap = Math.min(reqLaps, Number(lic.valid_laps || 0) + 1);
  const aq = state.messages?.active_quest;
  const lapTag =
    aq && aq.kind === "btg_lap"
      ? aq.title || "BTG Quest"
      : isExam
      ? `Exam ${curExamLap}/${reqLaps}`
      : "BTG Lap";
  if (nordLive?.armed || nordLive?.active) {
    etaEl.textContent = formatClockSec(elapsed);
    metaEl.textContent = `${lapTag} · ${dmg}/${maxDmg} dmg`;
  } else {
    etaEl.textContent = isExam ? "Exam Active" : "Nordschleife";
    etaEl.classList.add("warn");
    metaEl.textContent = "Cross Antoniusbuche Bridge to start";
  }
}

function updateTripDockFreeRoam(nearestText, subText) {
  const etaEl = document.getElementById("pm-td-eta");
  const metaEl = document.getElementById("pm-td-meta");
  if (!etaEl || !metaEl) return;
  etaEl.classList.remove("warn", "danger");
  etaEl.classList.add("cruise");
  etaEl.textContent = nearestText || "Eifel Free Roam";
  metaEl.textContent = subText || "Right-click map to route · Tap pin";
  setTripDockAction("places");
}

function isActiveTrackMission() {
  const activeMission = state.contracts?.active;
  const nordLive = state.nordschleife?.live;
  const aq = state.messages?.active_quest;
  const onTaxiLap = Boolean(activeMission?.job_type === "taxi" && activeMission.stage === "on_lap");
  const onExam = Boolean(nordLive?.exam_session_active || nordLive?.is_exam);
  const onBtgQuest = Boolean(aq && aq.kind === "btg_lap" && (nordLive?.armed || nordLive?.active));
  return { onTaxiLap, onExam, onBtgQuest, any: onTaxiLap || onExam || onBtgQuest };
}

function updateMapBottomCard() {
  const card = document.getElementById("pm-bottom-card");
  const titleEl = document.getElementById("pm-nearest");
  const subEl = document.getElementById("pm-coords");
  const clearBtn = document.getElementById("pm-nav-clear");
  const car = state.telemetry?.connected ? state.telemetry.car : null;

  const clLive = state.contractLive;
  const nordLive = state.nordschleife?.live;
  const tm = isActiveTrackMission();
  if (!state.waypoint && tm.any) {
    card?.classList.add("navigating");
    clearBtn?.classList.add("hidden");
    updateTripDockTrackLap(tm.onTaxiLap, clLive, nordLive);
    updateGpsNavBanner();
    syncMapNavMode();
    return;
  }

  if (state.waypoint) {
    card?.classList.add("navigating");
    clearBtn?.classList.remove("hidden");
    const dist = state.routeRemainingM || (car ? Math.hypot(state.waypoint.x - car.x, state.waypoint.z - car.z) : 0);
    updateTripDock(dist, car);
    syncMapNavMode();
    const isJobWp = Boolean(state.waypoint.jobKey);
    const isQuestWp = state.waypoint.jobType === "quest";
    const isRideWp = state.waypoint.jobType === "passenger";
    const isTaxiWp = state.waypoint.jobType === "taxi";
    const cl = state.contractLive;
    const aq = state.messages?.active_quest;
    titleEl.textContent = isJobWp
      ? isQuestWp
        ? `★ Quest: ${state.waypoint.name}`
        : isTaxiWp
        ? `🏁 ${state.waypoint.jobStage === "to_dropoff" ? "Drop off" : "Pick up"}: ${state.waypoint.name}`
        : isRideWp
        ? `🧑 ${state.waypoint.jobStage === "to_dropoff" ? "Drop off" : "Pick up"}: ${state.waypoint.name}`
        : `📦 ${state.waypoint.jobStage === "to_dropoff" ? "Deliver" : "Pick up"}: ${state.waypoint.name}`
      : `➤ ${state.waypoint.name}`;
    if (isQuestWp && aq) {
      const tag = state.routeMode === "road" ? "via road" : "direct bearing";
      subEl.textContent = `${formatDist(dist)} · ${tag} · ${aq.title}`;
    } else if (isJobWp && cl?.vehicle_locked) {
      subEl.textContent =
        isRideWp || isTaxiWp
          ? "🔒 Switch to an owned 2+ seat car"
          : "🔒 Switch to an owned car to continue";
    } else if (isJobWp && cl?.in_zone) {
      if (isRideWp || isTaxiWp) {
        subEl.textContent =
          cl.dwell_sec > 0
            ? `${cl.stage === "to_dropoff" ? "Dropping off" : "Boarding"} ${cl.dwell_sec.toFixed(1)} / ${cl.dwell_required_sec.toFixed(1)}s`
            : `Stop 1.5s to ${cl.stage === "to_dropoff" ? "drop off" : "board"}`;
      } else {
        subEl.textContent =
          cl.dwell_sec > 0
            ? `${cl.stage === "to_dropoff" ? "Unloading" : "Loading"} ${cl.dwell_sec.toFixed(1)} / ${cl.dwell_required_sec.toFixed(1)}s`
            : `Stop 1.5s to ${cl.stage === "to_dropoff" ? "deliver" : "load"}`;
      }
    } else {
      const tag = state.routeMode === "road" ? "via road" : "direct bearing";
      const starTxt =
        (isRideWp || isTaxiWp) && state.waypoint.jobStage === "to_dropoff" && cl?.stars != null
          ? ` · ★ ${Number(cl.stars).toFixed(1)}`
          : "";
      subEl.textContent = `${formatDist(dist)} · ${tag}${starTxt}`;
    }
    return;
  }

  card?.classList.remove("navigating");
  clearBtn?.classList.add("hidden");
  let nearLabel = "Eifel Free Roam";
  let nearSub = "Right-click map to navigate";
  if (car) {
    nearSub = "Right-click map to route · Tap pin";
    if (state.pois.length) {
      let best = null;
      let bestD = Infinity;
      for (const p of state.pois) {
        const d = Math.hypot(p.x - car.x, p.z - car.z);
        if (d < bestD) { bestD = d; best = p; }
      }
      if (best) {
        nearLabel = `${displayPoiName(best)} · ${formatDist(bestD)}`;
      }
    }
  }
  titleEl.textContent = nearLabel;
  subEl.textContent = nearSub;
  updateTripDockFreeRoam(nearLabel, nearSub);
  updateGpsNavBanner();
  syncMapNavMode();
}

async function fetchWaypointRoute(isRecalc = false) {
  const wp = state.waypoint;
  const car = state.telemetry?.connected ? state.telemetry.car : null;
  if (!wp || !car) return;
  const reqId = ++state.routeReqId;
  state.lastRouteFetchMs = performance.now();
  if (isRecalc) {
    const nowMs = performance.now();
    if (nowMs - state.gpsVoiceLastRecalcMs >= 12000 && state.gpsVoiceStartAnnounced) {
      state.gpsVoiceLastRecalcMs = nowMs;
      speakGps("Recalculating.", { urgent: false, clips: ["s_recalc"] });
    }
  }
  try {
    const hdg = Number(car.heading || 0).toFixed(4);
    const spd = Math.max(0, Number(car.speed_kmh || 0)).toFixed(1);
    const qs = `sx=${car.x.toFixed(1)}&sz=${car.z.toFixed(1)}&tx=${wp.x.toFixed(1)}&tz=${wp.z.toFixed(1)}&hdg=${hdg}&spd=${spd}`;
    const res = await apiReq("GET", `/api/nav/route?${qs}`);
    if (reqId !== state.routeReqId || !state.waypoint) return;
    if (Array.isArray(res.points) && res.points.length >= 2) {
      state.routePoints = res.points;
      state.routeManeuvers = Array.isArray(res.maneuvers) ? res.maneuvers.map((m) => ({ ...m })) : [];
      state.routeInitialUturn = Boolean(res.initial_uturn);
      state.routeMode = res.mode === "road" ? "road" : "direct";
      state.routeRemainingM = Number(res.distance_m) || Math.hypot(wp.x - car.x, wp.z - car.z);
      updateMapBottomCard();
      evaluateGpsVoice(car, { onRouteFetched: true, isRecalc });
    }
  } catch {
    if (reqId !== state.routeReqId || !state.waypoint) return;
    state.routePoints = [[car.x, car.z], [wp.x, wp.z]];
    state.routeManeuvers = [];
    state.routeInitialUturn = false;
    state.routeMode = "direct";
    state.routeRemainingM = Math.hypot(wp.x - car.x, wp.z - car.z);
    updateMapBottomCard();
    updateGpsNavBanner();
  }
}

function setWaypoint(wp, notify = true) {
  state.waypoint = wp;
  state.inspectedPoi = null;
  renderInspectCard();
  setPlacesOpen(false);
  const car = state.telemetry?.connected ? state.telemetry.car : null;
  state.routePoints = car ? [[car.x, car.z], [wp.x, wp.z]] : [];
  state.routeManeuvers = [];
  state.routeInitialUturn = false;
  state.routeMode = "direct";
  state.routeRemainingM = car ? Math.hypot(wp.x - car.x, wp.z - car.z) : 0;
  state.wrongWaySinceMs = 0;
  pMap.overviewMode = false;
  pMap.follow = true;
  pMap.headingUp = true;
  if (pMap.pxPerMeter < 0.5) pMap.pxPerMeter = 0.62;
  resetGpsVoiceForRoute(wp);
  syncFollowBtn();
  updateMapBottomCard();
  updateGpsNavBanner();
  if (notify) showNotif("Route Set", wp.name, "➤", 2200);
  fetchWaypointRoute(false);
}

function syncJobWaypoint(force = false) {
  const active = state.contracts?.active;
  const activeQuest = state.messages?.active_quest;
  if (!active && activeQuest) {
    if (activeQuest.kind === "btg_lap" && (state.nordschleife?.live?.armed || state.nordschleife?.live?.active)) {
      if (state.waypoint?.jobKey) clearWaypoint(false);
      return;
    }
    const qKey = `quest:${activeQuest.quest_id}:${activeQuest.current_stop_idx || 0}`;
    if (!force && state.waypoint?.jobKey === qKey) return;
    setWaypoint(
      {
        x: activeQuest.target_x,
        z: activeQuest.target_z,
        name: activeQuest.target_name || activeQuest.title,
        category: "quest",
        poiId: null,
        radius_m: Math.max(Number(activeQuest.target_radius_m || 0), 75),
        jobKey: qKey,
        jobStage: "quest",
        jobType: "quest",
      },
      false
    );
    return;
  }
  if (active?.job_type === "taxi" && active.stage === "on_lap") {
    const armed = Boolean(state.contractLive?.lap_armed || state.nordschleife?.live?.armed);
    if (armed) {
      if (state.waypoint?.jobKey) clearWaypoint(false);
      return;
    }
    const gKey = `${active.id}:to_gate`;
    if (!force && state.waypoint?.jobKey === gKey) return;
    setWaypoint(
      {
        x: 3979.2,
        z: 4883.8,
        name: "Touristenfahrten Gate",
        category: "landmark",
        poiId: null,
        radius_m: 40,
        jobKey: gKey,
        jobStage: "to_gate",
        jobType: "taxi",
      },
      false
    );
    return;
  }
  if (!active || active.stage === "on_lap") {
    if (state.waypoint?.jobKey) clearWaypoint(false);
    return;
  }
  const stage = active.stage === "to_dropoff" ? "to_dropoff" : "to_pickup";
  const stop = stage === "to_dropoff" ? active.dropoff : active.pickup;
  if (!stop) return;
  const key = `${active.id}:${stage}`;
  if (!force && state.waypoint?.jobKey === key) return;
  setWaypoint(
    {
      x: stop.x,
      z: stop.z,
      name: stop.name,
      category: stop.category,
      poiId: stop.poi_id,
      radius_m: Math.max(Number(stop.radius_m || 0), 75),
      jobKey: key,
      jobStage: stage,
      jobType: active.job_type === "taxi" ? "taxi" : active.job_type === "passenger" ? "passenger" : "courier",
    },
    false
  );
}

function formatLapTime(sec) {
  const v = Number(sec || 0);
  if (!Number.isFinite(v) || v <= 0) return "--:--.-";
  const m = Math.floor(v / 60);
  const r = v - m * 60;
  return `${m}:${r < 10 ? "0" : ""}${r.toFixed(1)}`;
}

function formatCooldownMMSS(sec) {
  const s = Math.max(0, Math.ceil(Number(sec) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function updateRideRefreshButton() {
  const btn = document.getElementById("ride-refresh-btn");
  const hint = document.getElementById("ride-refresh-hint");
  if (!btn) return;
  const rem = Math.max(0, Number(state.contracts?.ride_refresh_remaining_sec || 0));
  const hasOffers = (state.contracts?.ride_offers || []).length > 0;
  if (state.rideRefreshBusy) {
    btn.disabled = true;
    btn.textContent = "…";
    btn.classList.remove("cooldown");
    return;
  }
  if (rem > 0 && hasOffers) {
    const mmss = formatCooldownMMSS(rem);
    btn.disabled = true;
    btn.textContent = `↻ ${mmss}`;
    btn.classList.add("cooldown");
    if (hint) {
      hint.textContent = `Next manual refresh in ${mmss} in-game`;
      hint.classList.remove("hidden");
    }
  } else {
    btn.disabled = false;
    btn.textContent = "↻ New";
    btn.classList.remove("cooldown");
    hint?.classList.add("hidden");
  }
}

function updateTaxiRefreshButton() {
  const btn = document.getElementById("taxi-refresh-btn");
  const hint = document.getElementById("taxi-refresh-hint");
  if (!btn) return;
  const rem = Math.max(0, Number(state.contracts?.taxi_refresh_remaining_sec || 0));
  const hasOffers = (state.contracts?.taxi_offers || []).length > 0;
  if (state.taxiRefreshBusy) {
    btn.disabled = true;
    btn.textContent = "…";
    btn.classList.remove("cooldown");
    return;
  }
  if (rem > 0 && hasOffers) {
    const mmss = formatCooldownMMSS(rem);
    btn.disabled = true;
    btn.textContent = `↻ ${mmss}`;
    btn.classList.add("cooldown");
    if (hint) {
      hint.textContent = `Next client refresh in ${mmss} in-game`;
      hint.classList.remove("hidden");
    }
  } else {
    btn.disabled = false;
    btn.textContent = "↻ New";
    btn.classList.remove("cooldown");
    hint?.classList.add("hidden");
  }
}

function getTaxiLockReason() {
  const lic = state.nordschleife?.license || {};
  if (!lic.unlocked) {
    const req = Number(lic.required_laps || 3);
    const done = Number(lic.valid_laps || 0);
    const rem = Math.max(1, req - done);
    return `Complete ${rem} more non-wrecked Nordschleife ${rem === 1 ? "lap" : "laps"} to unlock (${done}/${req}).`;
  }
  const cur = state.garage?.current || {};
  if (cur.has_passenger_seat === false) {
    return "NurbTaxi requires a 2+ seat car — switch out of this single-seater in ACE.";
  }
  if (cur.allowed_for_jobs === false) {
    return cur.reason || "Switch to an owned car in ACE first.";
  }
  const dmgArr = state.telemetry?.car?.car_damage;
  const totalDmg = Array.isArray(dmgArr) && dmgArr.length >= 5 ? Number(dmgArr[4] || 0) : 0;
  const maxTot = Number(state.nordschleife?.rules?.max_total_damage || 120);
  if (state.telemetry?.connected && state.telemetry.physics_valid !== false && totalDmg >= maxTot) {
    return "Car is heavily damaged — repair it before taking a NurbTaxi guest.";
  }
  return "";
}

function navigateToTfEntrance() {
  const unlocked = Boolean(state.nordschleife?.license?.unlocked);
  if (!unlocked) {
    setWaypoint(
      { x: 3979.2, z: 4883.8, name: "Touristenfahrten Exam Gate", category: "landmark", poiId: 0, radius_m: 22 },
      true
    );
    openScreen("maps");
    recenterMap();
    return;
  }
  const tf = (state.pois || []).find((p) => {
    const n = String(p.name || "").toLowerCase();
    return n.includes("devil's diner") || n.includes("devils diner") || (n.includes("touristenfahrten") && p.category === "landmark");
  });
  setWaypoint(
    tf
      ? { x: tf.x, z: tf.z, name: displayPoiName(tf), category: tf.category, poiId: tf.id, radius_m: tf.radius_m || 45 }
      : { x: 3996.74, z: 4838.93, name: "Touristenfahrten / Devil's Diner", category: "landmark", poiId: 0, radius_m: 45 },
    true
  );
  openScreen("maps");
  recenterMap();
}

function mergeNordschleifeSnapshot(snap) {
  if (!snap || typeof snap !== "object") return;
  const prevPoly = state.nordschleife?.polyline || [];
  state.nordschleife = {
    ...state.nordschleife,
    ...snap,
    polyline: Array.isArray(snap.polyline) && snap.polyline.length ? snap.polyline : prevPoly,
  };
}

function formatClockSec(totalSec) {
  const s = Math.max(0, Math.floor(Number(totalSec) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

function getRideLockReason() {
  const cur = state.garage?.current || {};
  if (cur.allowed_for_jobs === false) {
    return cur.reason || "Switch to an owned car in ACE first.";
  }
  if (cur.has_passenger_seat === false && cur.enforce_garage !== false) {
    return "No passenger seat in this single-seater — switch to a 2+ seat car in ACE.";
  }
  return "";
}

function renderJobLockBanner() {
  const cur = state.garage?.current || {};
  const active = state.contracts?.active || null;
  const activeQuest = state.messages?.active_quest || null;
  const aType = active ? active.job_type || "courier" : "";
  const activeIsRide = aType === "passenger";
  const activeIsTaxi = aType === "taxi";
  const activeIsCourier = aType === "courier";

  const setOtherBanner = (bannerId, msgId, btnId, show, msg, screen, btnText) => {
    const b = document.getElementById(bannerId);
    if (!b) return;
    b.classList.toggle("hidden", !show);
    if (show) {
      const m = document.getElementById(msgId);
      const btn = document.getElementById(btnId);
      if (m) m.textContent = msg;
      if (btn) {
        btn.dataset.open = screen;
        btn.textContent = btnText;
      }
    }
  };

  const banner = document.getElementById("job-lock-banner");
  const msgEl = document.getElementById("job-lock-msg");
  if (banner && msgEl) {
    const lockedMid = Boolean(activeIsCourier && state.contractLive?.vehicle_locked);
    const show = lockedMid || cur.allowed_for_jobs === false;
    banner.classList.toggle("hidden", !show);
    if (show) {
      msgEl.textContent = cur.reason || "Switch to an owned car in ACE to accept or complete jobs.";
    }
  }
  setOtherBanner(
    "job-other-banner",
    "job-other-msg",
    "job-other-btn",
    activeIsRide || activeIsTaxi || (!active && Boolean(activeQuest)),
    activeIsTaxi
      ? "NurbTaxi lap currently in progress."
      : activeIsRide
      ? "Passenger ride currently in progress."
      : "Special quest currently in progress.",
    activeIsTaxi ? "taxi" : activeIsRide ? "rides" : "messages",
    activeIsTaxi ? "NurbTaxi ›" : activeIsRide ? "Rides ›" : "Messages ›"
  );

  const rBanner = document.getElementById("ride-lock-banner");
  const rMsg = document.getElementById("ride-lock-msg");
  if (rBanner && rMsg) {
    const reason = getRideLockReason();
    const lockedMid = Boolean(activeIsRide && state.contractLive?.vehicle_locked);
    const show = lockedMid || Boolean(reason);
    rBanner.classList.toggle("hidden", !show);
    if (show) {
      rMsg.textContent = reason || "Switch to an owned 2+ seat car in ACE to pick up riders.";
    }
  }
  setOtherBanner(
    "ride-other-banner",
    "ride-other-msg",
    "ride-other-btn",
    activeIsCourier || activeIsTaxi || (!active && Boolean(activeQuest)),
    activeIsTaxi
      ? "NurbTaxi lap currently in progress."
      : activeIsCourier
      ? "Courier delivery currently in progress."
      : "Special quest currently in progress.",
    activeIsTaxi ? "taxi" : activeIsCourier ? "jobs" : "messages",
    activeIsTaxi ? "NurbTaxi ›" : activeIsCourier ? "Courier ›" : "Messages ›"
  );

  const tBanner = document.getElementById("taxi-lock-banner");
  const tMsg = document.getElementById("taxi-lock-msg");
  if (tBanner && tMsg) {
    const licUnlocked = Boolean(state.nordschleife?.license?.unlocked);
    const tReason = licUnlocked ? getTaxiLockReason() : "";
    const lockedMid = Boolean(activeIsTaxi && state.contractLive?.vehicle_locked);
    const show = lockedMid || Boolean(tReason);
    tBanner.classList.toggle("hidden", !show);
    if (show) {
      tMsg.textContent = tReason || "Switch to an owned 2+ seat car to run NurbTaxi.";
    }
  }
  setOtherBanner(
    "taxi-other-banner",
    "taxi-other-msg",
    "taxi-other-btn",
    activeIsCourier || activeIsRide || (!active && Boolean(activeQuest)),
    activeIsRide
      ? "Passenger ride currently in progress."
      : activeIsCourier
      ? "Courier delivery currently in progress."
      : "Special quest currently in progress.",
    activeIsRide ? "rides" : activeIsCourier ? "jobs" : "messages",
    activeIsRide ? "Rides ›" : activeIsCourier ? "Courier ›" : "Messages ›"
  );
}

function renderNordschleifeLive() {
  const nl = state.nordschleife?.live || {};
  const fee = Number(state.nordschleife?.rules?.exam_fee_eur || 40);
  const examBanner = document.getElementById("taxi-exam-banner");
  const examMsg = document.getElementById("txe-msg");
  if (examBanner && examMsg) {
    const showExam = Boolean(nl.exam_session_active);
    examBanner.classList.toggle("hidden", !showExam);
    if (showExam) {
      if (nl.awaiting_consecutive) {
        examMsg.textContent = `Exam active · keep going for next lap (${currencySign()}${fee}) or park at Diner to exit.`;
      } else if (nl.armed) {
        examMsg.textContent = `Exam lap paid (${currencySign()}${fee}) · stay off the barriers to pass.`;
      } else {
        examMsg.textContent = `Exam ticket paid (${currencySign()}${fee}) · cross Antoniusbuche Bridge to start.`;
      }
    }
  }
  const pill = document.getElementById("taxi-lap-pill");
  if (!pill) return;
  const activeTaxiLap = Boolean(state.contracts?.active?.job_type === "taxi" && state.contracts.active.stage === "on_lap");
  if (activeTaxiLap) {
    pill.classList.add("hidden");
    return;
  }
  if (nl.invalid_reason) {
    pill.textContent = `✕ LAP INVALID · ${nl.invalid_reason}`;
    pill.classList.add("invalid");
    pill.classList.remove("hidden");
  } else if (nl.active) {
    const tag = nl.is_exam ? "EXAM" : "BTG";
    const secName = nl.current_section || "Nordschleife";
    pill.textContent = `🏁 ${tag} · ${secName} · ${nl.damage_taken}/${nl.max_new_damage} dmg`;
    pill.classList.remove("invalid");
    pill.classList.remove("hidden");
  } else {
    pill.classList.add("hidden");
  }
}

function renderTaxi() {
  const data = state.contracts || {};
  const nord = state.nordschleife || {};
  const lic = nord.license || { valid_laps: 0, required_laps: 3, unlocked: false };
  const req = Math.max(1, Number(lic.required_laps || 3));
  const valid = Math.max(0, Number(lic.valid_laps || 0));
  const unlocked = Boolean(lic.unlocked);

  const pill = document.getElementById("taxi-lic-pill");
  if (pill) {
    pill.textContent = unlocked ? "LICENSED" : `${Math.min(valid, req)}/${req} LAPS`;
    pill.classList.toggle("unlocked", unlocked);
  }
  const licCard = document.getElementById("taxi-license-card");
  if (licCard) {
    licCard.classList.toggle("unlocked", unlocked);
    const st = document.getElementById("txl-status");
    const sub = document.getElementById("txl-sub");
    const rules = document.getElementById("txl-rules");
    if (st) st.textContent = unlocked ? "NurbTaxi License Active" : "NurbTaxi License Locked";
    if (sub) {
      const pb = lic.best_lap_sec ? ` · PB ${formatLapTime(lic.best_lap_sec)}` : "";
      sub.textContent = unlocked
        ? `${valid} clean ${valid === 1 ? "lap" : "laps"} logged${pb}`
        : `${Math.min(valid, req)} of ${req} clean Nordschleife laps${pb}`;
    }
    if (rules) {
      const fee = Number(nord.rules?.exam_fee_eur || 40);
      const maxNew = Number(nord.rules?.max_new_damage || 100);
      const maxTot = Number(nord.rules?.max_total_damage || 120);
      rules.textContent = unlocked
        ? `Qualified for high-payout BTG laps. Keep lap dmg <${maxNew} (total <${maxTot}) with no reset.`
        : `Pull up to the Touristenfahrten toll gates (${currencySign()}${fee}/lap; consecutive laps auto-bill until exit or ${req}/${req}). Max ${maxNew} new / ${maxTot} total dmg, no reset.`;
    }
    const pips = document.getElementById("txl-pips");
    if (pips) {
      pips.querySelectorAll(".txl-pip").forEach((el, i) => el.classList.toggle("filled", i < valid));
    }
  }
  renderNordschleifeLive();

  const active = data.active && data.active.job_type === "taxi" ? data.active : null;
  const activeCard = document.getElementById("taxi-active-card");
  const boardWrap = document.getElementById("taxi-board-wrap");
  if (!activeCard || !boardWrap) return;

  if (active) {
    activeCard.classList.remove("hidden");
    boardWrap.classList.add("hidden");
    const stgKey = active.stage || "on_lap";
    const stg = document.getElementById("ta-stage");
    if (stg) {
      stg.textContent =
        stgKey === "to_dropoff"
          ? "STEP 2 · RETURN TO DINER"
          : "STEP 1 · NORDSCHLEIFE LAP";
      stg.classList.toggle("deliver", stgKey === "to_dropoff");
    }
    const aMult = Number(active.payout_mult || 1);
    document.getElementById("ta-pay").textContent =
      aMult > 1 ? `${formatEur(active.base_eur, 0)} · ${aMult}×` : formatEur(active.base_eur, 0);
    document.getElementById("ta-name").textContent = active.passenger_name || "VIP Guest";
    document.getElementById("ta-role").textContent = active.passenger_role || "NurbTaxi Co-Driver";
    const sKey = active.ride_style || "tourist";
    const sTag = document.getElementById("ta-style-tag");
    sTag.className = `taxi-style-tag ${sKey}`;
    sTag.textContent = active.style_label || "Hotlap";
    document.getElementById("ta-meter-lbl").textContent = active.meter_label || "Thrill";
    document.getElementById("ta-hint").textContent =
      stgKey === "to_dropoff"
        ? "Pull into Touristenfahrten / Devil's Diner and stop 1.5 s to collect payout."
        : "Head through the Touristenfahrten gate and cross Antoniusbuche Bridge — finish cleanly at Gantry.";
    if (state.screen === "taxi") renderFocus();
    return;
  }

  activeCard.classList.add("hidden");
  boardWrap.classList.remove("hidden");
  updateTaxiRefreshButton();
  document.querySelectorAll(".btab[data-taxi-tab]").forEach((b) =>
    b.classList.toggle("active", b.dataset.taxiTab === state.taxiTab)
  );
  const sumEl = document.getElementById("taxi-summary");
  const feed = document.getElementById("taxi-feed");
  if (!feed) return;
  feed.innerHTML = "";

  if (state.taxiTab === "laps") {
    const tStats = data.taxi_stats || {};
    const tDone = Number(tStats.completed || 0);
    const tHist = data.taxi_history || [];
    const laps = nord.laps || [];
    if (sumEl) {
      if (tDone > 0 || valid > 0) {
        const parts = [`${valid} valid ${valid === 1 ? "lap" : "laps"}`];
        if (lic.best_lap_sec) parts.push(`PB ${formatLapTime(lic.best_lap_sec)}`);
        if (tDone > 0) parts.push(`${tDone} taxi (+${formatEur(tStats.earned, 0)})`);
        sumEl.textContent = parts.join(" · ");
        sumEl.classList.remove("hidden");
      } else {
        sumEl.classList.add("hidden");
      }
    }
    if (!laps.length && !tHist.length) {
      feed.innerHTML = '<div class="mini-empty">No Nordschleife laps logged yet. Enter past Devil\'s Diner and cross Antoniusbuche Bridge to start timing!</div>';
      return;
    }
    if (tHist.length) {
      const sep1 = document.createElement("div");
      sep1.className = "lap-log-sep";
      sep1.textContent = "NurbTaxi Payouts";
      feed.appendChild(sep1);
      for (const h of tHist) {
        const row = document.createElement("div");
        row.className = "tx-row";
        const badge = document.createElement("div");
        badge.className = "tx-badge income";
        badge.textContent = "🏁";
        const body = document.createElement("div");
        body.className = "tx-body";
        const title = document.createElement("div");
        title.className = "tx-title";
        title.textContent = h.cargo;
        const sub = document.createElement("div");
        sub.className = "tx-sub";
        sub.textContent = `${h.car_model || "Nordschleife BTG"}${h.on_time ? " · pace bonus" : ""}`;
        body.append(title, sub);
        const amt = document.createElement("div");
        amt.className = "tx-amt pos";
        amt.textContent = `+${formatEur(h.total_eur, 0)}`;
        row.append(badge, body, amt);
        feed.appendChild(row);
      }
    }
    if (laps.length) {
      const sep2 = document.createElement("div");
      sep2.className = "lap-log-sep";
      sep2.textContent = "Recorded BTG Laps";
      feed.appendChild(sep2);
      for (const lp of laps) {
        const row = document.createElement("div");
        row.className = "tx-row";
        const badge = document.createElement("div");
        badge.className = `tx-badge ${lp.valid ? "income" : "lap-badge-inv"}`;
        badge.textContent = lp.valid ? "✓" : "✕";
        const body = document.createElement("div");
        body.className = "tx-body";
        const title = document.createElement("div");
        title.className = "tx-title";
        title.textContent = lp.valid
          ? `${formatLapTime(lp.lap_time_sec)} BTG${lp.is_taxi ? " · Taxi" : ""}`
          : lp.invalid_reason || "Invalid Lap";
        const sub = document.createElement("div");
        sub.className = "tx-sub";
        sub.textContent = `${lp.car_model || "Unknown"} · ${Math.round(lp.damage_taken || 0)} dmg${lp.game_clock ? ` · ${lp.game_clock}` : ""}`;
        body.append(title, sub);
        const tag = document.createElement("div");
        tag.className = `tx-amt${lp.valid ? " pos" : ""}`;
        tag.textContent = lp.valid ? "VALID" : "VOID";
        row.append(badge, body, tag);
        feed.appendChild(row);
      }
    }
    return;
  }

  sumEl?.classList.add("hidden");
  const offers = data.taxi_offers || [];
  if (!offers.length) {
    feed.innerHTML = '<div class="mini-empty">No NurbTaxi contracts available.</div>';
    return;
  }
  const lockReason = getTaxiLockReason();
  const hasOther = Boolean(data.active && data.active.job_type !== "taxi");
  const allowed = !lockReason && !hasOther;
  const gCur = state.garage?.current || {};
  const pMult = Math.max(1, Number(gCur.payout_mult || 1));

  for (const o of offers) {
    const sKey = o.ride_style || "tourist";
    const btn = document.createElement("button");
    btn.className = `job-card taxi-card nav-item${!allowed ? " locked" : ""}`;

    const top = document.createElement("div");
    top.className = "jc-top";
    const tag = document.createElement("span");
    tag.className = `taxi-style-tag ${sKey}`;
    tag.textContent = o.target_sec ? `${o.style_label} · <${formatClockSec(o.target_sec)}` : o.style_label || "Hotlap";

    const payWrap = document.createElement("div");
    payWrap.className = "jc-pay-wrap";
    if (pMult > 1) {
      const mTag = document.createElement("span");
      mTag.className = "jc-mult";
      mTag.textContent = `${pMult}×`;
      payWrap.appendChild(mTag);
    }
    const dispBase = pMult > 1 ? round10(Number(o.base_eur || 0) * pMult) : Number(o.base_eur || 0);
    const dispTip = pMult > 1 ? round10(Number(o.clean_bonus_eur || 0) * pMult) : Number(o.clean_bonus_eur || 0);
    const dispTime =
      Number(o.time_bonus_eur || 0) > 0
        ? pMult > 1
          ? round10(Number(o.time_bonus_eur) * pMult)
          : Number(o.time_bonus_eur)
        : 0;
    const pay = document.createElement("span");
    pay.className = "jc-pay";
    pay.textContent = formatEur(dispBase, 0);
    const bonus = document.createElement("span");
    bonus.className = "jc-bonus";
    bonus.textContent = dispTip + dispTime > 0 ? `+${formatEur(dispTip + dispTime, 0)}` : "";
    payWrap.append(pay, bonus);
    top.append(tag, payWrap);

    const rider = document.createElement("div");
    rider.className = "jc-cargo";
    rider.textContent = `${o.passenger_name || "Guest"} · ${o.passenger_role || "VIP"}`;

    const quote = document.createElement("div");
    quote.className = "rc-quote";
    quote.textContent = moneyText(`“${o.passenger_quote || o.passenger_brief || ""}”`);

    const foot = document.createElement("div");
    foot.className = "jc-foot";
    const meta = document.createElement("span");
    const metaParts = [`${fmtKm(19.1)} BTG`];
    if (o.max_new_damage && Number(o.max_new_damage) < 100) metaParts.push(`Max ${Math.round(o.max_new_damage)} dmg`);
    if (o.max_off_tracks != null) metaParts.push(`<${o.max_off_tracks} off-tracks`);
    meta.textContent = metaParts.length > 1 ? metaParts.join(" · ") : `${fmtKm(19.1)} BTG · Devil's Diner loop`;
    const cta = document.createElement("span");
    cta.className = "jc-cta";
    cta.textContent = !unlocked ? `🔒 ${Math.min(valid, req)}/${req} Laps` : hasOther ? "Busy" : lockReason ? "Locked" : "Accept ›";
    foot.append(meta, cta);

    btn.append(top, rider, quote, foot);
    btn.addEventListener("click", () => acceptContractOffer(o.id, "taxi"));
    feed.appendChild(btn);
  }
  if (state.screen === "taxi") renderFocus();
}

function renderContractLive() {
  const active = state.contracts?.active;
  const cl = state.contractLive;
  renderJobLockBanner();
  const isRide = Boolean(active && active.job_type === "passenger");
  const isTaxi = Boolean(active && active.job_type === "taxi");
  const homeStrip = document.getElementById("home-job-strip");
  if (homeStrip) {
    if (active) {
      const stage = cl?.stage || active.stage;
      const isLap = isTaxi && stage === "on_lap";
      const isDrop = stage === "to_dropoff";
      const stop = isDrop ? active.dropoff : active.pickup;
      const dTxt = cl ? ` · ${formatDist(cl.distance_m)}` : "";
      const starTxt = (isRide || isTaxi) && (isDrop || isLap) && (cl?.stars ?? active.stars) != null
        ? ` · ★ ${Number(cl?.stars ?? active.stars).toFixed(1)}`
        : "";
      homeStrip.dataset.open = isTaxi ? "taxi" : isRide ? "rides" : "jobs";
      homeStrip.classList.remove("quest");
      homeStrip.classList.toggle("ride", isRide);
      homeStrip.classList.toggle("taxi", isTaxi);
      const secName = cl?.current_section || state.nordschleife?.live?.current_section || "Nordschleife";
      homeStrip.textContent = isLap
        ? cl?.lap_armed
          ? `🏁 NurbTaxi · ${secName}${starTxt}`
          : `🏁 NurbTaxi: Cross Bridge${dTxt}`
        : isTaxi
        ? `🏁 ${isDrop ? "Drop off" : "Pick up"}: ${stop.name}${dTxt}${starTxt}`
        : isRide
        ? `🧑 ${isDrop ? "Drop off" : "Pick up"}: ${stop.name}${dTxt}${starTxt}`
        : `📦 ${isDrop ? "Deliver" : "Pick up"}: ${stop.name}${dTxt}`;
      homeStrip.classList.remove("hidden");
    } else if (state.messages?.active_quest) {
      const aq = state.messages.active_quest;
      const car = state.telemetry?.connected ? state.telemetry.car : null;
      const qDist = car && aq.target_x != null ? ` · ${formatDist(Math.hypot(aq.target_x - car.x, aq.target_z - car.z))}` : "";
      homeStrip.dataset.open = "messages";
      homeStrip.classList.remove("ride", "taxi");
      homeStrip.classList.add("quest");
      homeStrip.textContent = `★ ${aq.title}${qDist}`;
      homeStrip.classList.remove("hidden");
    } else {
      homeStrip.classList.remove("ride", "taxi", "quest");
      homeStrip.classList.add("hidden");
    }
  }
  if (!active) return;

  const stageNow = cl?.stage || active.stage;
  const isDrop = stageNow === "to_dropoff";
  if (isTaxi) {
    const isLap = stageNow === "on_lap";
    const sat = Math.max(0, Math.min(100, Number(cl?.satisfaction ?? active.satisfaction ?? 80)));
    const stars = Number(cl?.stars ?? active.stars ?? (1 + (sat / 100) * 4));
    const starsEl = document.getElementById("ta-stars-lbl");
    if (starsEl) starsEl.textContent = `★ ${stars.toFixed(1)} · ${Math.round(sat)}%`;
    const bar = document.getElementById("ta-sat-bar");
    if (bar) {
      bar.style.width = `${sat}%`;
      bar.classList.toggle("mid", sat >= 45 && sat < 75);
      bar.classList.toggle("low", sat < 45);
    }
    const maxNew = Number(cl?.max_new_damage || active.max_new_damage || state.nordschleife?.rules?.max_new_damage || 100);
    const dmgVal = Math.max(0, Number(cl?.damage_taken ?? active.damage_taken ?? 0));
    const dmgLbl = document.getElementById("ta-dmg-lbl");
    if (dmgLbl) dmgLbl.textContent = `${Math.round(dmgVal)} / ${maxNew} dmg`;
    const dmgBar = document.getElementById("ta-dmg-bar");
    if (dmgBar) {
      const dpct = Math.min(100, (dmgVal / maxNew) * 100);
      dmgBar.style.width = `${dpct}%`;
      dmgBar.classList.toggle("high", dpct >= 60);
    }
    const qEl = document.getElementById("ta-quote");
    const mood = cl?.mood_text || active.mood_text || active.passenger_quote || "";
    if (qEl && mood) qEl.textContent = moneyText(`“${mood}”`);
    const secEl = document.getElementById("ta-sector-lbl");
    const clkEl = document.getElementById("ta-clock-lbl");
    const gateEl = document.getElementById("ta-gate-lbl");
    if (isLap) {
      const secName = cl?.current_section || state.nordschleife?.live?.current_section || "Nordschleife";
      if (secEl) secEl.textContent = cl?.lap_armed ? secName.toUpperCase() : "AWAITING BRIDGE START";
      if (clkEl) clkEl.textContent = cl?.lap_armed ? formatClockSec(cl.elapsed_sec || 0) : "--:--";
      if (gateEl) gateEl.textContent = `Next: ${cl?.stop_name || "Antoniusbuche / Bridge"} (${formatDist(cl?.distance_m || 0)})`;
    } else if (isDrop) {
      if (secEl) secEl.textContent = "LAP COMPLETE · BTG";
      if (clkEl) clkEl.textContent = formatLapTime(cl?.btg_sec || active.btg_sec || active.elapsed_sec);
      if (gateEl) gateEl.textContent = `Return to ${active.dropoff?.name || "Devil's Diner"}`;
    } else {
      if (secEl) secEl.textContent = "TOURISTENFAHRTEN";
      if (clkEl) clkEl.textContent = cl ? formatDist(cl.distance_m) : "—";
      if (gateEl) gateEl.textContent = `Meet ${active.passenger_name || "guest"} at Devil's Diner`;
    }
    const distEl = document.getElementById("ta-dist-chip");
    if (distEl) {
      distEl.textContent = isLap
        ? `${fmtKm(19.1)} BTG`
        : cl?.in_zone
        ? isDrop ? "IN DROP ZONE" : "IN PICKUP ZONE"
        : cl ? formatDist(cl.distance_m) : `${fmtKm(19.1)} BTG`;
    }
    const estTip = round10(Number(active.clean_bonus_eur || 0) * (sat / 100));
    const tipEl = document.getElementById("ta-tip-chip");
    if (tipEl) {
      tipEl.classList.toggle("ok", sat >= 50);
      tipEl.classList.toggle("lost", sat < 25);
      tipEl.textContent = `Est. tip +${formatEur(estTip, 0)}`;
    }
    const timeEl = document.getElementById("ta-time-chip");
    if (timeEl) {
      if (active.target_sec) {
        const elap = isDrop ? (cl?.btg_sec || active.btg_sec || 0) : (cl?.elapsed_sec || 0);
        const expired = (isDrop || (isLap && cl?.lap_armed)) && elap > active.target_sec;
        timeEl.textContent = `Pace <${formatClockSec(active.target_sec)} (+${formatEur(active.time_bonus_eur, 0)})`;
        timeEl.classList.toggle("lost", expired);
        timeEl.classList.remove("hidden");
      } else {
        timeEl.classList.add("hidden");
      }
    }
    const faultEl = document.getElementById("ta-fault-chip");
    if (faultEl) {
      const maxOff = cl?.max_off_tracks ?? active.max_off_tracks ?? null;
      if (maxOff != null) {
        const offCnt = Math.max(0, Number(cl?.off_track_count ?? active.off_track_count ?? 0));
        faultEl.textContent = `Off-Track ${offCnt}/${maxOff}`;
        faultEl.classList.toggle("warn", offCnt > 0);
        faultEl.classList.toggle("exp", offCnt === 0);
        faultEl.classList.remove("hidden");
      } else {
        faultEl.classList.add("hidden");
      }
    }
    const dwellWrap = document.getElementById("ta-dwell-wrap");
    if (dwellWrap) {
      if (!isLap && cl?.in_zone && cl.dwell_sec > 0) {
        const pct = Math.min(100, (cl.dwell_sec / (cl.dwell_required_sec || 1.5)) * 100);
        document.getElementById("ta-dwell-lbl").textContent = `${isDrop ? "Finishing lap" : "Strapping in guest"}… ${cl.dwell_sec.toFixed(1)} / ${(cl.dwell_required_sec || 1.5).toFixed(1)}s`;
        document.getElementById("ta-dwell-bar").style.width = `${pct}%`;
        dwellWrap.classList.remove("hidden");
      } else {
        dwellWrap.classList.add("hidden");
      }
    }
    return;
  }
  if (isRide) {
    const sat = Math.max(0, Math.min(100, Number(cl?.satisfaction ?? active.satisfaction ?? 100)));
    const stars = Number(cl?.stars ?? active.stars ?? (1 + (sat / 100) * 4));
    const starsEl = document.getElementById("ra-stars-lbl");
    if (starsEl) starsEl.textContent = `★ ${stars.toFixed(1)} · ${Math.round(sat)}%`;
    const bar = document.getElementById("ra-sat-bar");
    if (bar) {
      bar.style.width = `${sat}%`;
      bar.classList.toggle("mid", sat >= 45 && sat < 75);
      bar.classList.toggle("low", sat < 45);
    }
    const qEl = document.getElementById("ra-quote");
    const mood = cl?.mood_text || active.mood_text || active.passenger_quote || "";
    if (qEl && mood) qEl.textContent = moneyText(`“${mood}”`);
    const distEl = document.getElementById("ra-dist-chip");
    if (distEl) {
      distEl.textContent = cl
        ? cl.in_zone
          ? isDrop
            ? "IN DROP ZONE"
            : "IN PICKUP ZONE"
          : formatDist(cl.distance_m)
        : fmtKm(active.distance_km);
    }
    const estTip = round10(Number(active.clean_bonus_eur || 0) * (sat / 100));
    const tipEl = document.getElementById("ra-tip-chip");
    if (tipEl) {
      tipEl.classList.toggle("ok", sat >= 50);
      tipEl.classList.toggle("lost", sat < 25);
      tipEl.textContent = `Est. tip +${formatEur(estTip, 0)}`;
    }
    const timeEl = document.getElementById("ra-time-chip");
    if (timeEl) {
      if (active.target_sec) {
        const elapsed = cl ? cl.elapsed_sec : active.elapsed_sec || 0;
        const expired = isDrop && elapsed > active.target_sec;
        timeEl.textContent = isDrop
          ? `${formatClockSec(elapsed)} / ${formatClockSec(active.target_sec)}`
          : `Target ${formatClockSec(active.target_sec)} (+${formatEur(active.time_bonus_eur, 0)})`;
        timeEl.classList.toggle("lost", expired);
        timeEl.classList.remove("hidden");
      } else {
        timeEl.classList.add("hidden");
      }
    }
    const dwellWrap = document.getElementById("ra-dwell-wrap");
    if (dwellWrap) {
      if (cl?.in_zone && cl.dwell_sec > 0) {
        const pct = Math.min(100, (cl.dwell_sec / (cl.dwell_required_sec || 1.5)) * 100);
        document.getElementById("ra-dwell-lbl").textContent = `${isDrop ? "Dropping off" : "Boarding"} passenger… ${cl.dwell_sec.toFixed(1)} / ${(cl.dwell_required_sec || 1.5).toFixed(1)}s`;
        document.getElementById("ra-dwell-bar").style.width = `${pct}%`;
        dwellWrap.classList.remove("hidden");
      } else {
        dwellWrap.classList.add("hidden");
      }
    }
    return;
  }
  const distEl = document.getElementById("ja-dist-chip");
  if (distEl) {
    distEl.textContent = cl
      ? cl.in_zone
        ? isDrop
          ? "IN DROP ZONE"
          : "IN PICKUP ZONE"
        : formatDist(cl.distance_m)
      : fmtKm(active.distance_km);
  }
  const clean = cl ? Boolean(cl.clean) : active.clean !== false;
  const cleanEl = document.getElementById("ja-clean-chip");
  if (cleanEl) {
    cleanEl.classList.toggle("ok", clean);
    cleanEl.classList.toggle("lost", !clean);
    cleanEl.textContent = clean ? `Clean +${formatEur(active.clean_bonus_eur, 0)}` : "Clean Lost";
  }
  const timeEl = document.getElementById("ja-time-chip");
  if (timeEl) {
    if (active.target_sec) {
      const elapsed = cl ? cl.elapsed_sec : active.elapsed_sec || 0;
      const expired = isDrop && elapsed > active.target_sec;
      timeEl.textContent = isDrop
        ? `${formatClockSec(elapsed)} / ${formatClockSec(active.target_sec)}`
        : `Target ${formatClockSec(active.target_sec)} (+${formatEur(active.time_bonus_eur, 0)})`;
      timeEl.classList.toggle("lost", expired);
      timeEl.classList.remove("hidden");
    } else {
      timeEl.classList.add("hidden");
    }
  }
  const dwellWrap = document.getElementById("ja-dwell-wrap");
  if (dwellWrap) {
    if (cl?.in_zone && cl.dwell_sec > 0) {
      const pct = Math.min(100, (cl.dwell_sec / (cl.dwell_required_sec || 1.5)) * 100);
      document.getElementById("ja-dwell-lbl").textContent = `${isDrop ? "Unloading" : "Loading"} cargo… ${cl.dwell_sec.toFixed(1)} / ${(cl.dwell_required_sec || 1.5).toFixed(1)}s`;
      document.getElementById("ja-dwell-bar").style.width = `${pct}%`;
      dwellWrap.classList.remove("hidden");
    } else {
      dwellWrap.classList.add("hidden");
    }
  }
}

function renderContracts() {
  const data = state.contracts || {};
  const active = data.active || null;
  const activeCourier = active && active.job_type === "courier" ? active : null;
  const stats = data.stats || {};
  const donePill = document.getElementById("jobs-done-pill");
  if (donePill) donePill.textContent = `${Number(stats.completed || 0)} done`;
  renderStreakStrips();

  const activeCard = document.getElementById("job-active-card");
  const boardWrap = document.getElementById("job-board-wrap");
  renderJobLockBanner();
  if (activeCourier && activeCard && boardWrap) {
    activeCard.classList.remove("hidden");
    boardWrap.classList.add("hidden");
    const isDrop = activeCourier.stage === "to_dropoff";
    const stg = document.getElementById("ja-stage");
    stg.textContent = isDrop ? "STEP 2 · DELIVER" : "STEP 1 · PICK UP";
    stg.classList.toggle("deliver", isDrop);
    const aMult = Number(activeCourier.payout_mult || 1);
    document.getElementById("ja-pay").textContent =
      aMult > 1 ? `${formatEur(activeCourier.base_eur, 0)} · ${aMult}×` : formatEur(activeCourier.base_eur, 0);
    document.getElementById("ja-cargo").textContent = activeCourier.cargo || "Courier Parcel";
    document.getElementById("ja-pick-name").textContent = activeCourier.pickup?.name || "—";
    document.getElementById("ja-drop-name").textContent = activeCourier.dropoff?.name || "—";
    document.getElementById("ja-stop-pick").classList.toggle("done", isDrop);
    document.getElementById("ja-hint").textContent = isDrop
      ? "Stop inside the drop-off zone for 1.5 s to deliver & get paid."
      : "Stop inside the pickup zone for 1.5 s to load cargo.";
    renderRides();
    renderContractLive();
    renderFocus();
    return;
  }

  activeCard?.classList.add("hidden");
  boardWrap?.classList.remove("hidden");
  document.querySelectorAll(".btab[data-jobs-tab]").forEach((b) =>
    b.classList.toggle("active", b.dataset.jobsTab === state.jobsTab)
  );
  const sumEl = document.getElementById("jobs-summary");
  const feed = document.getElementById("jobs-feed");
  if (!feed) return;
  feed.innerHTML = "";

  if (state.jobsTab === "history") {
    const hist = data.history || [];
    if (sumEl) {
      if (stats.completed > 0) {
        sumEl.textContent = `${stats.completed} runs · ${fmtKm(stats.total_km)} · +${formatEur(stats.earned, 0)}`;
        sumEl.classList.remove("hidden");
      } else {
        sumEl.classList.add("hidden");
      }
    }
    if (!hist.length) {
      feed.innerHTML = '<div class="mini-empty">No completed deliveries yet. Accept a contract to earn cash!</div>';
      renderRides();
      renderContractLive();
      return;
    }
    for (const h of hist) {
      const row = document.createElement("div");
      row.className = "tx-row";
      const badge = document.createElement("div");
      badge.className = "tx-badge income";
      badge.textContent = "✓";
      const body = document.createElement("div");
      body.className = "tx-body";
      const title = document.createElement("div");
      title.className = "tx-title";
      title.textContent = h.cargo;
      const sub = document.createElement("div");
      sub.className = "tx-sub";
      const flags = [fmtKm(h.distance_km)];
      if (h.clean) flags.push("clean");
      if (h.on_time) flags.push("express");
      sub.textContent = `${h.dropoff_name} · ${flags.join(" · ")}`;
      body.append(title, sub);
      const amt = document.createElement("div");
      amt.className = "tx-amt pos";
      amt.textContent = `+${formatEur(h.total_eur, 0)}`;
      row.append(badge, body, amt);
      feed.appendChild(row);
    }
    renderRides();
    renderContractLive();
    return;
  }

  sumEl?.classList.add("hidden");
  const offers = data.offers || [];
  if (!offers.length) {
    feed.innerHTML = '<div class="mini-empty">No offers loaded yet — tap ↻ New to generate routes.</div>';
    renderRides();
    renderContractLive();
    return;
  }
  const tierLabels = { short: "Short Hop", mid: "Mid Run", long: "Long Haul", express: "Express" };
  const gCur = state.garage?.current || {};
  const jobAllowed = gCur.allowed_for_jobs !== false;
  const pMult = Math.max(1, Number(gCur.payout_mult || 1));
  for (const o of offers) {
    const btn = document.createElement("button");
    btn.className = `job-card nav-item${o.tier === "express" ? " express" : ""}${!jobAllowed ? " locked" : ""}`;

    const top = document.createElement("div");
    top.className = "jc-top";
    const tier = document.createElement("span");
    tier.className = `jc-tier ${o.tier}`;
    tier.textContent =
      o.tier === "express" && o.target_sec
        ? `Express · ${formatClockSec(o.target_sec)}`
        : tierLabels[o.tier] || "Courier";
    const payWrap = document.createElement("div");
    payWrap.className = "jc-pay-wrap";
    if (pMult > 1) {
      const mTag = document.createElement("span");
      mTag.className = "jc-mult";
      mTag.textContent = `${pMult}×`;
      payWrap.appendChild(mTag);
    }
    const dispBase = pMult > 1 ? round10(Number(o.base_eur || 0) * pMult) : Number(o.base_eur || 0);
    const dispClean = pMult > 1 ? round10(Number(o.clean_bonus_eur || 0) * pMult) : Number(o.clean_bonus_eur || 0);
    const dispTime =
      Number(o.time_bonus_eur || 0) > 0
        ? pMult > 1
          ? round10(Number(o.time_bonus_eur) * pMult)
          : Number(o.time_bonus_eur)
        : 0;
    const pay = document.createElement("span");
    pay.className = "jc-pay";
    pay.textContent = formatEur(dispBase, 0);
    const bonusSum = dispClean + dispTime;
    const bonus = document.createElement("span");
    bonus.className = "jc-bonus";
    bonus.textContent = bonusSum > 0 ? `+${formatEur(bonusSum, 0)}` : "";
    payWrap.append(pay, bonus);
    top.append(tier, payWrap);

    const cargo = document.createElement("div");
    cargo.className = "jc-cargo";
    cargo.textContent = o.cargo;

    const stops = document.createElement("div");
    stops.className = "jc-stops";
    const s1 = document.createElement("div");
    const a1 = document.createElement("span");
    a1.className = "jc-arrow-up";
    a1.textContent = "↑";
    s1.append(a1, document.createTextNode(o.pickup?.name || "Pickup"));
    const s2 = document.createElement("div");
    const a2 = document.createElement("span");
    a2.className = "jc-arrow-dn";
    a2.textContent = "↓";
    s2.append(a2, document.createTextNode(o.dropoff?.name || "Drop-off"));
    stops.append(s1, s2);

    const foot = document.createElement("div");
    foot.className = "jc-foot";
    const meta = document.createElement("span");
    const appTxt = o.has_approach ? ` · ${fmtKm(o.approach_km)} away` : "";
    meta.textContent = `${fmtKm(o.distance_km)} road${appTxt}`;
    const cta = document.createElement("span");
    cta.className = "jc-cta";
    cta.textContent = jobAllowed ? "Accept ›" : "Locked";
    foot.append(meta, cta);

    btn.append(top, cargo, stops, foot);
    btn.addEventListener("click", () => acceptContractOffer(o.id, "courier"));
    feed.appendChild(btn);
  }
  renderRides();
  renderTaxi();
  renderContractLive();
  if (state.screen === "jobs") renderFocus();
}

// --- Phase 4D: NPC Messages & Special Quests ---
function updateMessageUnreadBadge() {
  const badge = document.getElementById("msg-unread-badge");
  const total = Number(state.messages?.unread_total || 0);
  if (badge) {
    badge.classList.toggle("hidden", total <= 0);
    badge.textContent = total > 9 ? "9+" : String(total);
  }
  const pill = document.getElementById("msg-quest-pill");
  if (pill) {
    const done = Number(state.messages?.quests_completed || 0);
    const tot = Number(state.messages?.quests_total || 8);
    pill.textContent = `${done}/${tot} Quests`;
  }
}

function renderQuestLive() {
  const aq = state.messages?.active_quest || null;
  const card = document.getElementById("quest-active-card");
  if (!card) return;
  if (!aq) {
    card.classList.add("hidden");
    return;
  }
  card.classList.remove("hidden");
  const car = state.telemetry?.connected ? state.telemetry.car : null;
  const distM = car && aq.target_x != null ? Math.hypot(aq.target_x - car.x, aq.target_z - car.z) : null;
  const isBtg = aq.kind === "btg_lap";

  document.getElementById("qa-kicker").textContent = isBtg
    ? "TRACK BENCHMARK QUEST"
    : `STOP ${(Number(aq.current_stop_idx || 0) + 1)} OF ${Math.max(1, Number(aq.total_stops || 1))}`;
  document.getElementById("qa-pay").textContent = formatEur(aq.payout_eur || 0, 0);
  document.getElementById("qa-title").textContent = aq.title || "Special Quest";
  document.getElementById("qa-sub").textContent = `${aq.contact_name || "Contact"} · ${aq.subtitle || ""}`;
  document.getElementById("qa-brief").textContent = unitText(aq.brief || "");

  if (isBtg) {
    const nl = state.nordschleife?.live || {};
    document.getElementById("qa-step-lbl").textContent = nl.active
      ? (nl.current_section || "NORDSCHLEIFE").toUpperCase()
      : "TARGET BTG LAP";
    document.getElementById("qa-dist-lbl").textContent = nl.active
      ? formatClockSec(nl.elapsed_sec || 0)
      : aq.target_btg_sec
      ? `< ${formatLapTime(aq.target_btg_sec)}`
      : "--:--";
    document.getElementById("qa-target-lbl").textContent = nl.active
      ? `Target under ${formatLapTime(aq.target_btg_sec || 0)} · ${Math.round(nl.damage_taken || 0)} dmg`
      : `Drive to ${aq.target_name || "Touristenfahrten Gate"}${distM != null ? ` (${formatDist(distM)})` : ""}`;
  } else {
    document.getElementById("qa-step-lbl").textContent = "NEXT CHECKPOINT";
    document.getElementById("qa-dist-lbl").textContent = distM != null ? formatDist(distM) : "--";
    document.getElementById("qa-target-lbl").textContent = aq.target_name || "Waypoint";
  }

  const stopsEl = document.getElementById("qa-stops");
  stopsEl.innerHTML = "";
  const curIdx = Number(aq.current_stop_idx || 0);
  const stops = aq.stops || [];
  stops.forEach((st, i) => {
    const row = document.createElement("div");
    row.className = `qa-stop${i < curIdx ? " done" : i === curIdx ? " cur" : ""}`;
    row.textContent = `${i < curIdx ? "✓" : i === curIdx ? "➤" : "•"} ${i + 1}. ${st.name}`;
    stopsEl.appendChild(row);
  });

  const chipsEl = document.getElementById("qa-chips");
  chipsEl.innerHTML = "";
  const addChip = (txt, cls = "") => {
    const s = document.createElement("span");
    s.className = `ja-chip${cls ? ` ${cls}` : ""}`;
    s.textContent = txt;
    chipsEl.appendChild(s);
  };
  if (aq.no_tickets) addChip(`Tickets: ${Number(aq.tickets_taken || 0)} / 0`, "exp");
  if (aq.max_new_damage != null) addChip(`Dmg: ${Math.round(aq.damage_taken || 0)} / ${Math.round(aq.max_new_damage)}`, "ok");
  if (aq.target_btg_sec) addChip(`Goal < ${formatLapTime(aq.target_btg_sec)}`, "exp");
  if (aq.min_tier) addChip(`${String(aq.min_tier).toUpperCase()}+`);
}

function buildQuestOfferCard(q) {
  const card = document.createElement("div");
  card.className = `msg-quest-card${q.completed ? " completed" : !q.can_accept && !q.active ? " locked" : ""}`;

  const top = document.createElement("div");
  top.className = "mqc-top";
  const title = document.createElement("span");
  title.className = "mqc-title";
  title.textContent = q.title;
  const pay = document.createElement("span");
  pay.className = "mqc-pay";
  pay.textContent = `+${formatEur(q.payout_eur || 0, 0)}`;
  top.append(title, pay);

  const brief = document.createElement("div");
  brief.className = "mqc-brief";
  brief.textContent = unitText(q.brief || q.subtitle || "");

  const chips = document.createElement("div");
  chips.className = "mqc-chips";
  const pushChip = (txt, isRule = false) => {
    const sp = document.createElement("span");
    sp.className = `mqc-chip${isRule ? " rule" : ""}`;
    sp.textContent = txt;
    chips.appendChild(sp);
  };
  if (Array.isArray(q.stops) && q.stops.length) {
    pushChip(`${q.stops.length} stops`);
  } else if (q.target_btg_formatted) {
    pushChip(`BTG < ${q.target_btg_formatted}`, true);
  }
  if (q.no_tickets) pushChip("No tickets", true);
  if (q.max_new_damage != null && q.kind !== "btg_lap") pushChip(`Max ${Math.round(q.max_new_damage)} dmg`, true);
  if (q.min_tier_label) pushChip(`${q.min_tier_label}+`, true);
  if (q.require_license) pushChip("NurbTaxi License", true);

  const btn = document.createElement("button");
  btn.className = `mqc-btn nav-item${q.completed ? " done" : ""}`;
  if (q.completed) {
    btn.textContent = q.best_lap_sec ? `✓ Completed · ${formatLapTime(q.best_lap_sec)}` : "✓ Completed";
    btn.disabled = true;
  } else if (q.active) {
    btn.textContent = "★ Active Quest";
    btn.disabled = true;
  } else if (!q.can_accept) {
    btn.textContent = q.blocked_reason || "Locked";
    btn.disabled = true;
  } else {
    btn.textContent = "Accept Quest ›";
    btn.addEventListener("click", () => acceptSpecialQuest(q.id));
  }

  card.append(top, brief, chips, btn);
  return card;
}

async function acceptSpecialQuest(questId) {
  if (state.questBusy) return;
  state.questBusy = true;
  try {
    const res = await apiReq("POST", "/api/quests/accept", { quest_id: questId });
    if (res.messages) state.messages = res.messages;
    state.selectedContactId = null;
    renderContracts();
    renderMessages();
    syncJobWaypoint(true);
    updateMapBottomCard();
    updateDynamicIsland();
    showNotif("Quest Accepted", res.quest?.title || "Special Quest", "★", 3000);
  } catch (err) {
    showNotif("Cannot Start Quest", err.message, "!", 3400, "warn");
  } finally {
    state.questBusy = false;
  }
}

async function markThreadRead(contactId) {
  try {
    const res = await apiReq("POST", "/api/messages/read", { contact_id: contactId });
    if (res.messages) {
      state.messages = res.messages;
      renderMessages();
    }
  } catch {}
}

function openMessageThread(contactId) {
  state.selectedContactId = contactId;
  const contact = (state.messages?.contacts || []).find((c) => c.id === contactId);
  renderMessages();
  if (contact && contact.unread_count > 0) {
    markThreadRead(contactId);
  }
  if (state.screen === "messages") renderFocus();
}

function closeMessageThread() {
  state.selectedContactId = null;
  renderMessages();
  if (state.screen === "messages") renderFocus();
}

function renderMessages() {
  updateMessageUnreadBadge();
  renderJobLockBanner();
  renderQuestLive();

  const data = state.messages || {};
  const contacts = data.contacts || [];
  const aq = data.active_quest || null;
  const activeContract = state.contracts?.active || null;

  const otherBanner = document.getElementById("msg-other-banner");
  const otherMsg = document.getElementById("msg-other-msg");
  const otherBtn = document.getElementById("msg-other-btn");
  if (otherBanner && otherMsg && otherBtn) {
    const showOther = Boolean(activeContract && !aq);
    otherBanner.classList.toggle("hidden", !showOther);
    if (showOther) {
      const jt = activeContract.job_type || "courier";
      otherMsg.textContent =
        jt === "taxi"
          ? "NurbTaxi lap currently in progress."
          : jt === "passenger"
          ? "Passenger ride currently in progress."
          : "Courier delivery currently in progress.";
      otherBtn.dataset.open = jt === "taxi" ? "taxi" : jt === "passenger" ? "rides" : "jobs";
      otherBtn.textContent = jt === "taxi" ? "NurbTaxi ›" : jt === "passenger" ? "Rides ›" : "Courier ›";
    }
  }

  const inboxEl = document.getElementById("msg-inbox-list");
  const threadEl = document.getElementById("msg-thread-view");
  if (!inboxEl || !threadEl) return;

  const selId = state.selectedContactId;
  const selContact = selId ? contacts.find((c) => c.id === selId) : null;
  if (!selContact) {
    inboxEl.classList.remove("hidden");
    threadEl.classList.add("hidden");
    inboxEl.innerHTML = "";
    if (!contacts.length) {
      inboxEl.innerHTML = '<div class="mini-empty">Loading contacts…</div>';
      return;
    }
    for (const c of contacts) {
      const row = document.createElement("button");
      row.className = `msg-contact-row nav-item${c.unread_count > 0 ? " unread" : ""}`;

      const av = document.createElement("div");
      av.className = "msg-avatar";
      av.style.background = c.accent || "rgba(56,189,248,0.16)";
      av.style.color = c.color || "#38bdf8";
      av.textContent = c.badge || "NPC";

      const body = document.createElement("div");
      body.className = "msg-row-body";
      const top = document.createElement("div");
      top.className = "msg-row-top";
      const nm = document.createElement("strong");
      nm.textContent = c.name;
      const meta = document.createElement("div");
      meta.className = "msg-row-meta";
      if (c.available_quests > 0) {
        const qp = document.createElement("span");
        qp.className = "msg-q-pill";
        qp.textContent = `${c.available_quests} quest${c.available_quests === 1 ? "" : "s"}`;
        meta.appendChild(qp);
      } else if (c.completed_quests > 0) {
        const dp = document.createElement("span");
        dp.className = "msg-q-pill done";
        dp.textContent = "✓";
        meta.appendChild(dp);
      }
      if (c.unread_count > 0) {
        const ud = document.createElement("span");
        ud.className = "msg-unread-dot";
        ud.textContent = String(c.unread_count);
        meta.appendChild(ud);
      }
      top.append(nm, meta);

      const role = document.createElement("div");
      role.className = "msg-row-role";
      role.textContent = c.role || "";

      const prev = document.createElement("div");
      prev.className = "msg-row-preview";
      prev.textContent = unitText(c.last_body || "No messages yet.");

      body.append(top, role, prev);
      row.append(av, body);
      row.addEventListener("click", () => openMessageThread(c.id));
      inboxEl.appendChild(row);
    }
    return;
  }

  inboxEl.classList.add("hidden");
  threadEl.classList.remove("hidden");
  const avEl = document.getElementById("mt-avatar");
  avEl.textContent = selContact.badge || "NPC";
  avEl.style.background = selContact.accent || "rgba(56,189,248,0.16)";
  avEl.style.color = selContact.color || "#38bdf8";
  document.getElementById("mt-name").textContent = selContact.name;
  document.getElementById("mt-role").textContent = selContact.role || "";

  const bubblesEl = document.getElementById("mt-bubbles");
  bubblesEl.innerHTML = "";
  const msgs = (data.threads && data.threads[selId]) || [];
  const quests = (data.quests || []).filter((q) => q.contact_id === selId && q.unlocked);
  const renderedQuestIds = new Set();

  for (const m of msgs) {
    const bub = document.createElement("div");
    bub.className = `msg-bubble${m.read ? "" : " unread"}`;
    const p = document.createElement("div");
    p.textContent = unitText(m.body);
    const meta = document.createElement("div");
    meta.className = "msg-bubble-meta";
    meta.textContent = m.game_clock ? `${selContact.name.split(" ")[0]} · ${m.game_clock.slice(0, 5)}` : selContact.name;
    bub.append(p, meta);
    bubblesEl.appendChild(bub);

    if (m.quest_id) {
      const q = quests.find((item) => item.id === m.quest_id);
      if (q && !renderedQuestIds.has(q.id)) {
        renderedQuestIds.add(q.id);
        bubblesEl.appendChild(buildQuestOfferCard(q));
      }
    }
  }
  for (const q of quests) {
    if (!renderedQuestIds.has(q.id)) {
      bubblesEl.appendChild(buildQuestOfferCard(q));
    }
  }
}

function renderRides() {
  const data = state.contracts || {};
  const active = data.active && data.active.job_type === "passenger" ? data.active : null;
  const stats = data.ride_stats || {};
  const doneCnt = Number(stats.completed || 0);
  const donePill = document.getElementById("rides-done-pill");
  if (donePill) donePill.textContent = `${doneCnt} ${doneCnt === 1 ? "ride" : "rides"}`;
  renderStreakStrips();

  const activeCard = document.getElementById("ride-active-card");
  const boardWrap = document.getElementById("ride-board-wrap");
  if (!activeCard || !boardWrap) return;

  if (active) {
    activeCard.classList.remove("hidden");
    boardWrap.classList.add("hidden");
    const isDrop = active.stage === "to_dropoff";
    const stg = document.getElementById("ra-stage");
    stg.textContent = isDrop ? "STEP 2 · DROP OFF" : "STEP 1 · PICK UP";
    stg.classList.toggle("deliver", isDrop);
    const aMult = Number(active.payout_mult || 1);
    document.getElementById("ra-pay").textContent =
      aMult > 1 ? `${formatEur(active.base_eur, 0)} · ${aMult}×` : formatEur(active.base_eur, 0);
    document.getElementById("ra-name").textContent = active.passenger_name || active.cargo || "Passenger";
    document.getElementById("ra-role").textContent = active.passenger_role || "EifelRide Guest";
    const stTag = document.getElementById("ra-style-tag");
    const styleKey = active.ride_style || "chill";
    stTag.className = `ride-style-tag ${styleKey}`;
    stTag.textContent = active.style_label || "Comfort";
    document.getElementById("ra-meter-lbl").textContent = active.meter_label || (styleKey === "thrill" ? "Thrill" : "Comfort");
    document.getElementById("ra-pick-name").textContent = active.pickup?.name || "—";
    document.getElementById("ra-drop-name").textContent = active.dropoff?.name || "—";
    document.getElementById("ra-stop-pick").classList.toggle("done", isDrop);
    document.getElementById("ra-hint").textContent = isDrop
      ? active.passenger_brief || "Stop inside the drop-off zone for 1.5 s to finish the ride."
      : "Stop inside the pickup zone for 1.5 s to board your rider.";
    if (state.screen === "rides") renderFocus();
    return;
  }

  activeCard.classList.add("hidden");
  boardWrap.classList.remove("hidden");
  updateRideRefreshButton();
  document.querySelectorAll(".btab[data-rides-tab]").forEach((b) =>
    b.classList.toggle("active", b.dataset.ridesTab === state.ridesTab)
  );
  const sumEl = document.getElementById("rides-summary");
  const feed = document.getElementById("rides-feed");
  if (!feed) return;
  feed.innerHTML = "";

  if (state.ridesTab === "history") {
    const hist = data.ride_history || [];
    if (sumEl) {
      if (doneCnt > 0) {
        sumEl.textContent = `${doneCnt} ${doneCnt === 1 ? "ride" : "rides"} · ${fmtKm(stats.total_km)} · +${formatEur(stats.earned, 0)}`;
        sumEl.classList.remove("hidden");
      } else {
        sumEl.classList.add("hidden");
      }
    }
    if (!hist.length) {
      feed.innerHTML = '<div class="mini-empty">No completed passenger rides yet.</div>';
      return;
    }
    for (const h of hist) {
      const row = document.createElement("div");
      row.className = "tx-row";
      const badge = document.createElement("div");
      badge.className = "tx-badge income";
      badge.textContent = "★";
      const body = document.createElement("div");
      body.className = "tx-body";
      const title = document.createElement("div");
      title.className = "tx-title";
      title.textContent = h.cargo;
      const sub = document.createElement("div");
      sub.className = "tx-sub";
      sub.textContent = `${h.dropoff_name} · ${fmtKm(h.distance_km)}`;
      body.append(title, sub);
      const amt = document.createElement("div");
      amt.className = "tx-amt pos";
      amt.textContent = `+${formatEur(h.total_eur, 0)}`;
      row.append(badge, body, amt);
      feed.appendChild(row);
    }
    return;
  }

  sumEl?.classList.add("hidden");
  const offers = data.ride_offers || [];
  if (!offers.length) {
    feed.innerHTML = '<div class="mini-empty">No ride requests yet — tap ↻ New to refresh.</div>';
    return;
  }
  const lockReason = getRideLockReason();
  const hasOther = Boolean(data.active && data.active.job_type !== "passenger");
  const allowed = !lockReason && !hasOther;
  const gCur = state.garage?.current || {};
  const pMult = Math.max(1, Number(gCur.payout_mult || 1));

  for (const o of offers) {
    const styleKey = o.ride_style || "chill";
    const btn = document.createElement("button");
    btn.className = `job-card ride-card nav-item${!allowed ? " locked" : ""}`;

    const top = document.createElement("div");
    top.className = "jc-top";
    const tag = document.createElement("span");
    tag.className = `ride-style-tag ${styleKey}`;
    tag.textContent =
      styleKey === "vip" && o.target_sec
        ? `VIP · ${formatClockSec(o.target_sec)}`
        : o.style_label || "Comfort";

    const payWrap = document.createElement("div");
    payWrap.className = "jc-pay-wrap";
    if (pMult > 1) {
      const mTag = document.createElement("span");
      mTag.className = "jc-mult";
      mTag.textContent = `${pMult}×`;
      payWrap.appendChild(mTag);
    }
    const dispBase = pMult > 1 ? round10(Number(o.base_eur || 0) * pMult) : Number(o.base_eur || 0);
    const dispTip = pMult > 1 ? round10(Number(o.clean_bonus_eur || 0) * pMult) : Number(o.clean_bonus_eur || 0);
    const dispTime =
      Number(o.time_bonus_eur || 0) > 0
        ? pMult > 1
          ? round10(Number(o.time_bonus_eur) * pMult)
          : Number(o.time_bonus_eur)
        : 0;
    const pay = document.createElement("span");
    pay.className = "jc-pay";
    pay.textContent = formatEur(dispBase, 0);
    const bonusSum = dispTip + dispTime;
    const bonus = document.createElement("span");
    bonus.className = "jc-bonus";
    bonus.textContent = bonusSum > 0 ? `+${formatEur(bonusSum, 0)} tip` : "";
    payWrap.append(pay, bonus);
    top.append(tag, payWrap);

    const rider = document.createElement("div");
    rider.className = "jc-cargo";
    rider.textContent = `${o.passenger_name || "Rider"} · ${o.passenger_role || "Guest"}`;

    const quote = document.createElement("div");
    quote.className = "rc-quote";
    quote.textContent = moneyText(`“${o.passenger_quote || o.passenger_brief || ""}”`);

    const stops = document.createElement("div");
    stops.className = "jc-stops";
    const s1 = document.createElement("div");
    const a1 = document.createElement("span");
    a1.className = "jc-arrow-up";
    a1.textContent = "↑";
    s1.append(a1, document.createTextNode(o.pickup?.name || "Pickup"));
    const s2 = document.createElement("div");
    const a2 = document.createElement("span");
    a2.className = "jc-arrow-dn";
    a2.textContent = "↓";
    s2.append(a2, document.createTextNode(o.dropoff?.name || "Drop-off"));
    stops.append(s1, s2);

    const foot = document.createElement("div");
    foot.className = "jc-foot";
    const meta = document.createElement("span");
    const appTxt = o.has_approach ? ` · ${fmtKm(o.approach_km)} away` : "";
    meta.textContent = `${fmtKm(o.distance_km)} road${appTxt}`;
    const cta = document.createElement("span");
    cta.className = "jc-cta";
    cta.textContent = hasOther ? "Busy" : lockReason ? "Locked" : "Accept ›";
    foot.append(meta, cta);

    btn.append(top, rider, quote, stops, foot);
    btn.addEventListener("click", () => acceptContractOffer(o.id, "passenger"));
    feed.appendChild(btn);
  }
  if (state.screen === "rides") renderFocus();
}

async function acceptContractOffer(offerId, jobType = "courier") {
  if (state.jobBusy) return;
  if (jobType === "taxi") {
    const tLock = getTaxiLockReason();
    if (tLock) {
      showNotif("NurbTaxi Locked", tLock, "🔒", 3800, "warn");
      return;
    }
  } else if (jobType === "passenger") {
    const rLock = getRideLockReason();
    if (rLock) {
      showNotif("Cannot Accept Ride", rLock, "🔒", 3400, "warn");
      return;
    }
  } else {
    const gCur = state.garage?.current || {};
    if (gCur.allowed_for_jobs === false) {
      showNotif("Vehicle Locked", gCur.reason || "Switch to an owned car in Garage first.", "🔒", 3400, "warn");
      return;
    }
  }
  state.jobBusy = true;
  try {
    const res = await apiReq("POST", "/api/contracts/accept", { offer_id: offerId });
    if (res.contracts) state.contracts = res.contracts;
    renderContracts();
    syncJobWaypoint(true);
    openScreen("maps");
    recenterMap();
  } catch (err) {
    const errTitle = jobType === "taxi" ? "Cannot Accept NurbTaxi" : jobType === "passenger" ? "Cannot Accept Ride" : "Cannot Accept Job";
    showNotif(errTitle, err.message, "!");
  } finally {
    state.jobBusy = false;
  }
}

function setWaypointFromPoi(poi) {
  setWaypoint({
    x: poi.x,
    z: poi.z,
    name: displayPoiName(poi),
    category: poi.category,
    poiId: poi.id,
    radius_m: poi.radius_m || 30,
  });
}

function clearWaypoint(notify = false) {
  state.waypoint = null;
  state.routePoints = [];
  state.routeManeuvers = [];
  state.routeInitialUturn = false;
  state.routeMode = "direct";
  state.routeRemainingM = 0;
  state.wrongWaySinceMs = 0;
  state.routeReqId += 1;
  state.gpsVoiceNextNav = null;
  state.gpsVoiceRouteKey = "";
  pMap.overviewMode = false;
  cancelGpsVoice();
  syncFollowBtn();
  updateMapBottomCard();
  updateGpsNavBanner();
  if (notify) showNotif("Route Cleared", "Waypoint removed.", "➤", 1800);
}

function pointToSegDist(px, pz, ax, az, bx, bz) {
  const abx = bx - ax;
  const abz = bz - az;
  const len2 = abx * abx + abz * abz;
  const t = len2 > 1e-4 ? Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / len2)) : 0;
  const qx = ax + abx * t;
  const qz = az + abz * t;
  return Math.hypot(px - qx, pz - qz);
}

function projectOntoPolyline(px, pz, pts, cumD, maxSegIdx = -1) {
  let bestIdx = 0;
  let bestT = 0;
  let bestDist = Infinity;
  const limit = maxSegIdx > 0 ? Math.min(pts.length - 1, maxSegIdx) : pts.length - 1;
  for (let i = 0; i < limit; i++) {
    const ax = pts[i][0];
    const az = pts[i][1];
    const abx = pts[i + 1][0] - ax;
    const abz = pts[i + 1][1] - az;
    const len2 = abx * abx + abz * abz;
    const t = len2 > 1e-4 ? Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / len2)) : 0;
    const d = Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
      bestT = t;
    }
  }
  const segLen = Math.hypot(pts[bestIdx + 1][0] - pts[bestIdx][0], pts[bestIdx + 1][1] - pts[bestIdx][1]);
  return {
    segIdx: bestIdx,
    t: bestT,
    perpDist: bestDist,
    alongM: (cumD[bestIdx] || 0) + bestT * segLen,
  };
}

function updateNavigationProgress(car) {
  const wp = state.waypoint;
  if (!wp || !car) {
    if (state.gpsVoiceNextNav) {
      state.gpsVoiceNextNav = null;
      updateGpsNavBanner();
    }
    return;
  }
  const straight = Math.hypot(wp.x - car.x, wp.z - car.z);
  const arriveR = Math.max(28, Number(wp.radius_m) || 28);
  if (!wp.jobKey && straight <= arriveR) {
    const destName = wp.name;
    clearWaypoint(false);
    showNotif("Arrived", destName, "★", 3400);
    speakGps(destName ? `You have arrived at ${destName}.` : "You have arrived at your destination.", {
      urgent: true,
      clips: ["s_arrived"],
    });
    return;
  }

  const pts = state.routePoints;
  if (state.routeMode === "road" && pts.length >= 2) {
    let bestIdx = 0;
    let bestDist = Infinity;
    // Limit forward scan by road distance (<= 140 m) so tight cloverleaf loops /
    // roundabouts never snap across the loop prematurely.
    let scannedM = 0;
    let scanMax = 0;
    while (scanMax < pts.length - 1 && scanMax < 16) {
      scannedM += Math.hypot(pts[scanMax + 1][0] - pts[scanMax][0], pts[scanMax + 1][1] - pts[scanMax][1]);
      scanMax += 1;
      if (scanMax >= 4 && scannedM >= 140) break;
    }
    for (let i = 0; i < scanMax; i++) {
      const d = pointToSegDist(car.x, car.z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    if (bestIdx > 0 && bestDist <= 38) {
      pts.splice(0, bestIdx);
    }
    const nowMs = performance.now();
    if (bestDist > 35 && nowMs - state.lastRouteFetchMs >= 1600) {
      state.wrongWaySinceMs = 0;
      fetchWaypointRoute(true);
    } else if ((car.speed_kmh || 0) >= 12 && pts.length >= 2) {
      // If driving steadily opposite to the current ribbon (e.g. continuing past a suggested U-turn),
      // trigger a heading-aware forward replan down the road ahead.
      let look = pts[pts.length - 1];
      for (let i = 1; i < pts.length; i++) {
        if (Math.hypot(pts[i][0] - car.x, pts[i][1] - car.z) >= 14) {
          look = pts[i];
          break;
        }
      }
      const ldx = look[0] - car.x;
      const ldz = look[1] - car.z;
      const lLen = Math.hypot(ldx, ldz);
      const h = car.heading || 0;
      const dot = lLen > 1 ? (-Math.sin(h) * ldx + Math.cos(h) * ldz) / lLen : 1;
      if (dot < -0.5) {
        if (!state.wrongWaySinceMs) state.wrongWaySinceMs = nowMs;
        else if (nowMs - state.wrongWaySinceMs >= 1400 && nowMs - state.lastRouteFetchMs >= 1800) {
          state.wrongWaySinceMs = 0;
          fetchWaypointRoute(true);
        }
      } else {
        state.wrongWaySinceMs = 0;
      }
    } else {
      state.wrongWaySinceMs = 0;
    }
    let rem = Math.hypot(pts[1] ? pts[1][0] - car.x : wp.x - car.x, pts[1] ? pts[1][1] - car.z : wp.z - car.z);
    for (let i = 1; i < pts.length - 1; i++) {
      rem += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    }
    state.routeRemainingM = rem;
  } else {
    state.routeRemainingM = straight;
    if (straight >= 40 && performance.now() - state.lastRouteFetchMs >= 4500) {
      fetchWaypointRoute(false);
    }
  }
  evaluateGpsVoice(car, { onRouteFetched: false, isRecalc: false });
}

function setPlacesOpen(open) {
  state.placesOpen = Boolean(open);
  document.getElementById("pm-places-sheet")?.classList.toggle("hidden", !state.placesOpen);
  document.getElementById("pm-places-btn")?.classList.toggle("active", state.placesOpen);
  if (state.placesOpen) {
    state.inspectedPoi = null;
    renderInspectCard();
    renderPlacesList();
  }
  syncMapNavMode();
  updateGpsNavBanner();
}

function renderPlacesList() {
  const el = document.getElementById("ps-list");
  if (!el) return;
  const car = state.telemetry?.connected ? state.telemetry.car : null;
  const f = state.placesFilter;
  const items = state.pois
    .filter((p) => f === "all" || p.category === f)
    .map((p) => ({ poi: p, d: car ? Math.hypot(p.x - car.x, p.z - car.z) : null }))
    .sort((a, b) => (a.d ?? 1e12) - (b.d ?? 1e12));

  el.innerHTML = "";
  if (!items.length) {
    el.innerHTML = '<div class="mini-empty">No matching POIs.</div>';
    return;
  }
  for (const { poi, d } of items) {
    const meta = PHONE_POI_META[poi.category] || PHONE_POI_META.custom;
    const btn = document.createElement("button");
    btn.className = "ps-row";

    const ic = document.createElement("i");
    ic.className = `leg-ic ${poi.category === "blitzer" ? "blz" : ""}`;
    if (poi.category !== "blitzer") ic.style.background = meta.color;
    ic.textContent = poi.category === "blitzer" && poi.speed_limit_kmh ? String(speedValue(poi.speed_limit_kmh)) : meta.glyph;

    const body = document.createElement("div");
    body.className = "ps-row-body";
    const name = document.createElement("div");
    name.className = "ps-row-name";
    name.textContent = displayPoiName(poi);
    const sub = document.createElement("div");
    sub.className = "ps-row-sub";
    sub.textContent = poiCategoryLabel(poi);
    body.append(name, sub);

    const dist = document.createElement("span");
    dist.className = "ps-row-dist";
    dist.textContent = d == null ? "--" : formatDist(d);

    btn.append(ic, body, dist);
    btn.addEventListener("click", () => {
      setWaypointFromPoi(poi);
      recenterMap();
    });
    el.appendChild(btn);
  }
}

function routeToNearest(predicate, emptyMsg) {
  const car = state.telemetry?.connected ? state.telemetry.car : null;
  const matches = state.pois.filter(predicate);
  if (!matches.length) {
    showNotif("Not Found", emptyMsg, "!");
    return;
  }
  matches.sort((a, b) => {
    const da = car ? Math.hypot(a.x - car.x, a.z - car.z) : 0;
    const db = car ? Math.hypot(b.x - car.x, b.z - car.z) : 0;
    return da - db;
  });
  setWaypointFromPoi(matches[0]);
  recenterMap();
}

function worldToPhoneScreen(wx, wz) {
  const h = getMapViewHeading();
  const dx = wx - pMap.camX;
  const dz = wz - pMap.camZ;
  const rightM = dx * -Math.cos(h) + dz * -Math.sin(h);
  const fwdM = dx * -Math.sin(h) + dz * Math.cos(h);
  return {
    x: pMap.width / 2 + rightM * pMap.pxPerMeter,
    y: pMap.height / 2 - fwdM * pMap.pxPerMeter,
  };
}

function drawPoiVectorGlyph(ctx, category, cx, cy, badgeColor) {
  ctx.save();
  ctx.translate(cx, cy);
  if (category === "fuel") {
    // Crisp flat white gas pump with screen cutout and hose nozzle
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(-4.6, -5.0, 6.6, 9.2, 1.2);
    ctx.fill();
    ctx.fillRect(-5.4, 3.8, 8.2, 1.5);
    ctx.fillStyle = badgeColor;
    ctx.fillRect(-3.4, -3.7, 4.2, 2.7);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(2.0, -1.6);
    ctx.lineTo(3.7, -0.5);
    ctx.lineTo(3.7, 2.4);
    ctx.arc(4.5, 2.4, 0.8, Math.PI, 0, true);
    ctx.lineTo(5.3, -2.1);
    ctx.lineTo(3.9, -3.6);
    ctx.stroke();
  } else if (category === "garage") {
    // Crisp flat white angled workshop wrench
    ctx.rotate(-Math.PI / 4);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(-1.45, -2.2, 2.9, 7.2, 1.3);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -3.1, 3.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = badgeColor;
    ctx.beginPath();
    ctx.roundRect(-1.25, -6.4, 2.5, 3.6, 0.7);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 3.5, 0.65, 0, Math.PI * 2);
    ctx.fill();
  } else if (category === "delivery") {
    // Crisp flat white courier cube
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(0, -5.0);
    ctx.lineTo(4.7, -2.5);
    ctx.lineTo(4.7, 2.5);
    ctx.lineTo(0, 5.0);
    ctx.lineTo(-4.7, 2.5);
    ctx.lineTo(-4.7, -2.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = badgeColor;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(-4.7, -2.5);
    ctx.lineTo(0, 0);
    ctx.lineTo(4.7, -2.5);
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 5.0);
    ctx.stroke();
  } else if (category === "landmark") {
    // Crisp 5-point star
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 5.0 : 2.15;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  } else if (category === "village") {
    ctx.fillStyle = "#161611";
    ctx.font = "900 9.5px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("V", 0, 0.5);
  } else {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawPhoneMap() {
  requestAnimationFrame(drawPhoneMap);
  if (state.screen !== "maps") return;
  const w = pMap.width;
  const hPx = pMap.height;
  if (w < 20 || hPx < 20) return;

  const nowMs = performance.now();
  const dtSec = pMap.lastFrameMs > 0 ? Math.min(0.1, Math.max(0.001, (nowMs - pMap.lastFrameMs) / 1000)) : 0.016;
  pMap.lastFrameMs = nowMs;

  const car = state.telemetry?.connected ? state.telemetry.car : null;
  const hasLivePos = Boolean(car && (Math.abs(car.x) > 0.01 || Math.abs(car.z) > 0.01));
  if (hasLivePos) {
    const targetH = car.heading || 0;
    if (!pMap.hasCar) {
      pMap.camHeading = targetH;
      const tgt = getFollowCameraTarget(car, getMapViewHeading());
      pMap.camX = tgt.x;
      pMap.camZ = tgt.z;
      pMap.hasCar = true;
    } else if (pMap.follow) {
      if (pMap.headingUp) {
        const diff = Math.atan2(Math.sin(targetH - pMap.camHeading), Math.cos(targetH - pMap.camHeading));
        if (Math.abs(diff) < 0.0005) {
          pMap.camHeading = targetH;
        } else {
          pMap.camHeading = Math.atan2(
            Math.sin(pMap.camHeading + diff * (1 - Math.exp(-10 * dtSec))),
            Math.cos(pMap.camHeading + diff * (1 - Math.exp(-10 * dtSec)))
          );
        }
      }
      const tgt = getFollowCameraTarget(car, getMapViewHeading());
      pMap.camX = tgt.x;
      pMap.camZ = tgt.z;
    }
  }

  const hdg = car ? car.heading || 0 : Math.PI;
  const viewHeading = getMapViewHeading();
  const rotRad = ((mapLayer.config.rot_deg || 0) * Math.PI) / 180;
  const northAngle = (Math.PI - viewHeading) - rotRad;
  const compassSvg = document.getElementById("pm-rr-compass-svg");
  if (compassSvg && isNavModeActive()) {
    const deg = (northAngle * 180) / Math.PI;
    compassSvg.style.transform = `rotate(${deg.toFixed(1)}deg)`;
  }
  const styleKey = mapLayer.config.style || "evo";

  mapCtx.clearRect(0, 0, w, hPx);
  let drewVec = false;
  if (styleKey === "evo" && vectorMap.ready) {
    drewVec = vectorMap.draw(mapCtx, w, hPx, mapLayer, pMap.camX, pMap.camZ, pMap.pxPerMeter, northAngle);
  }
  if (!drewVec) {
    mapLayer.draw(mapCtx, w, hPx, pMap.camX, pMap.camZ, pMap.pxPerMeter, pMap.headingUp, viewHeading);
  }

  // Active GPS Waypoint Route Ribbon
  if (state.waypoint) {
    const wp = state.waypoint;
    const pts = state.routePoints;
    mapCtx.save();
    mapCtx.lineCap = "round";
    mapCtx.lineJoin = "round";
    if (state.routeMode === "road" && pts.length >= 2) {
      mapCtx.beginPath();
      const first = car ? worldToPhoneScreen(car.x, car.z) : worldToPhoneScreen(pts[0][0], pts[0][1]);
      mapCtx.moveTo(first.x, first.y);
      const startIdx = car && pts.length > 2 ? 1 : 0;
      for (let i = startIdx; i < pts.length; i++) {
        const sp = worldToPhoneScreen(pts[i][0], pts[i][1]);
        mapCtx.lineTo(sp.x, sp.y);
      }
      mapCtx.strokeStyle = "rgba(15, 10, 34, 0.92)";
      mapCtx.lineWidth = 10.5;
      mapCtx.stroke();
      mapCtx.strokeStyle = "#6d4aff";
      mapCtx.lineWidth = 6.6;
      mapCtx.stroke();
      mapCtx.strokeStyle = "rgba(216, 180, 254, 0.52)";
      mapCtx.lineWidth = 2.0;
      mapCtx.stroke();
    } else if (car) {
      const a = worldToPhoneScreen(car.x, car.z);
      const b = worldToPhoneScreen(wp.x, wp.z);
      mapCtx.setLineDash([7, 6]);
      mapCtx.beginPath();
      mapCtx.moveTo(a.x, a.y);
      mapCtx.lineTo(b.x, b.y);
      mapCtx.strokeStyle = "rgba(18, 8, 28, 0.72)";
      mapCtx.lineWidth = 5.5;
      mapCtx.stroke();
      mapCtx.strokeStyle = "#e879f9";
      mapCtx.lineWidth = 3;
      mapCtx.stroke();
    }
    mapCtx.restore();
  }

  // Nordschleife circuit overlay + next sector gate ONLY during an active NurbTaxi, Exam, or BTG Quest
  const showNordLoop = isActiveTrackMission().any;
  const nordPoly = state.nordschleife?.polyline || [];
  if (showNordLoop && nordPoly.length >= 2) {
    mapCtx.save();
    mapCtx.lineJoin = "round";
    mapCtx.lineCap = "round";
    mapCtx.beginPath();
    for (let i = 0; i < nordPoly.length; i++) {
      const sp = worldToPhoneScreen(nordPoly[i][0], nordPoly[i][1]);
      if (i === 0) mapCtx.moveTo(sp.x, sp.y);
      else mapCtx.lineTo(sp.x, sp.y);
    }
    mapCtx.strokeStyle = "rgba(32, 6, 8, 0.72)";
    mapCtx.lineWidth = 7.2;
    mapCtx.stroke();
    mapCtx.strokeStyle = "#ef4444";
    mapCtx.lineWidth = 3.8;
    mapCtx.stroke();
    mapCtx.strokeStyle = "#fde68a";
    mapCtx.lineWidth = 1.4;
    mapCtx.stroke();
    const gx = state.contractLive?.stage === "on_lap" ? state.contractLive.next_gate_x : state.nordschleife?.live?.next_gate_x;
    const gz = state.contractLive?.stage === "on_lap" ? state.contractLive.next_gate_z : state.nordschleife?.live?.next_gate_z;
    if (Number.isFinite(gx) && Number.isFinite(gz)) {
      const gp = worldToPhoneScreen(gx, gz);
      mapCtx.beginPath();
      mapCtx.arc(gp.x, gp.y, 11, 0, Math.PI * 2);
      mapCtx.fillStyle = "rgba(239, 68, 68, 0.28)";
      mapCtx.fill();
      mapCtx.lineWidth = 2.4;
      mapCtx.strokeStyle = "#fde047";
      mapCtx.stroke();
    }
    mapCtx.restore();
  }

  // Always-upright German yellow Ortsschild town & village labels
  vectorMap.drawVillageLabels(mapCtx, w, hPx, mapLayer, pMap.camX, pMap.camZ, pMap.pxPerMeter, northAngle, false);

  // Pinned & Preset POIs with recognizable icons
  const labelBoxes = [];
  const labelCandidates = [];
  for (const poi of state.pois) {
    const meta = PHONE_POI_META[poi.category] || PHONE_POI_META.custom;
    const isWp = state.waypoint && state.waypoint.poiId === poi.id;
    const isSel = state.inspectedPoi && state.inspectedPoi.id === poi.id;
    const sp = worldToPhoneScreen(poi.x, poi.z);
    if (sp.x < -30 || sp.x > w + 30 || sp.y < -30 || sp.y > hPx + 30) continue;

    const effRadius = isWp
      ? Math.max(Number(poi.radius_m || 35), Number(state.waypoint?.radius_m || 0))
      : Number(poi.radius_m || 35);
    const rPx = effRadius * pMap.pxPerMeter;
    if ((isWp || isSel) && rPx >= 4) {
      const inZone = isWp && Boolean(state.waypoint?.jobKey && state.contractLive?.in_zone);
      const zoneColor = inZone ? "#22c55e" : isWp && state.waypoint?.jobKey ? "#d946ef" : meta.color;
      mapCtx.beginPath();
      mapCtx.arc(sp.x, sp.y, rPx, 0, Math.PI * 2);
      mapCtx.fillStyle = `${zoneColor}${inZone ? "33" : "24"}`;
      mapCtx.fill();
      mapCtx.strokeStyle = `${zoneColor}${inZone ? "ee" : "c8"}`;
      mapCtx.lineWidth = isWp ? 2.0 : 1.2;
      mapCtx.stroke();
    }

    const mapTextScale = Math.max(0.85, Math.min(1.45, Number(state.overlayCfg.text_scale ?? 1.0) || 1.0));
    const blitzerScale = Math.min(1.28, mapTextScale);
    if (poi.category === "blitzer") {
      // Unmistakable red-ringed German speed limit sign
      mapCtx.beginPath();
      mapCtx.arc(sp.x, sp.y - 10, (isSel || isWp ? 11.5 : 9.5) * blitzerScale, 0, Math.PI * 2);
      mapCtx.fillStyle = "#f8fafc";
      mapCtx.fill();
      mapCtx.lineWidth = 2.8;
      mapCtx.strokeStyle = "#dc2626";
      mapCtx.stroke();
      mapCtx.fillStyle = "#0f172a";
      mapCtx.font = `900 ${(7.8 * blitzerScale).toFixed(1)}px Segoe UI, sans-serif`;
      mapCtx.textAlign = "center";
      mapCtx.textBaseline = "middle";
      mapCtx.fillText(poi.speed_limit_kmh ? String(speedValue(poi.speed_limit_kmh)) : "!", sp.x, sp.y - 9.8);
    } else {
      const sz = isSel || isWp ? 22 : 19;
      const half = sz / 2;
      const topY = sp.y - sz - 5;
      mapCtx.save();
      mapCtx.shadowColor = "rgba(0, 0, 0, 0.48)";
      mapCtx.shadowBlur = 4;
      mapCtx.shadowOffsetY = 1.5;
      // Ground anchor tail pointing cleanly to exact POI coordinate
      mapCtx.beginPath();
      mapCtx.moveTo(sp.x, sp.y - 0.5);
      mapCtx.lineTo(sp.x - 4.2, topY + sz - 1);
      mapCtx.lineTo(sp.x + 4.2, topY + sz - 1);
      mapCtx.closePath();
      mapCtx.fillStyle = isWp ? "#f0abfc" : isSel ? "#ffffff" : meta.color;
      mapCtx.fill();
      mapCtx.beginPath();
      mapCtx.roundRect(sp.x - half, topY, sz, sz, 5.5);
      mapCtx.fillStyle = meta.color;
      mapCtx.fill();
      mapCtx.lineWidth = isWp || isSel ? 2.1 : 1.4;
      mapCtx.strokeStyle = isWp ? "#f0abfc" : isSel ? "#ffffff" : "#0b1018";
      mapCtx.stroke();
      mapCtx.restore();
      drawPoiVectorGlyph(mapCtx, poi.category, sp.x, topY + half, meta.color);
    }

    if (isWp || isSel || (pMap.pxPerMeter >= 0.36 && (poi.category === "fuel" || poi.category === "garage"))) {
      const prio = isWp ? 3 : isSel ? 2 : poi.category === "fuel" ? 1 : 0;
      const shortTxt = poi.name.length > 20 ? `${poi.name.slice(0, 19)}…` : poi.name;
      labelCandidates.push({
        x: sp.x,
        y: sp.y + 8,
        text: shortTxt,
        prio,
        accent: isWp ? "#f0abfc" : poi.category === "garage" ? "#60a5fa" : "#86efac",
      });
    }
  }

  if (labelCandidates.length) {
    const lblScale = Math.max(0.85, Math.min(1.45, Number(state.overlayCfg.text_scale ?? 1.0) || 1.0));
    labelCandidates.sort((a, b) => b.prio - a.prio);
    mapCtx.font = `700 ${(8.8 * lblScale).toFixed(1)}px Segoe UI, sans-serif`;
    mapCtx.textAlign = "center";
    mapCtx.textBaseline = "middle";
    for (const lc of labelCandidates) {
      const tw = mapCtx.measureText(lc.text).width + Math.round(8 * lblScale);
      const th = Math.round(14 * lblScale);
      const bx = lc.x - tw / 2;
      const by = lc.y - th / 2;
      if (bx < 4 || bx + tw > w - 4 || by < 72 || by + th > hPx - 58) continue;
      if (labelBoxes.some((b) => bx < b.x + b.w + 3 && bx + tw + 3 > b.x && by < b.y + b.h + 2 && by + th + 2 > b.y)) continue;
      labelBoxes.push({ x: bx, y: by, w: tw, h: th });
      mapCtx.beginPath();
      mapCtx.roundRect(bx, by, tw, th, 4);
      mapCtx.fillStyle = "rgba(8, 12, 20, 0.84)";
      mapCtx.fill();
      mapCtx.strokeStyle = lc.accent;
      mapCtx.lineWidth = 0.9;
      mapCtx.stroke();
      mapCtx.fillStyle = "#f8fafc";
      mapCtx.fillText(lc.text, lc.x, lc.y + 0.4);
    }
  }

  // Active Waypoint Marker (no floating duplicate arrow while a road ribbon is drawn)
  if (state.waypoint) {
    const wsp = worldToPhoneScreen(state.waypoint.x, state.waypoint.z);
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 240);
    const onScreen = wsp.x >= 16 && wsp.x <= w - 16 && wsp.y >= 74 && wsp.y <= hPx - 62;
    mapCtx.save();
    if (onScreen) {
      if (state.waypoint.jobKey && !state.waypoint.poiId && state.waypoint.radius_m) {
        const wrPx = Number(state.waypoint.radius_m) * pMap.pxPerMeter;
        if (wrPx >= 4) {
          mapCtx.beginPath();
          mapCtx.arc(wsp.x, wsp.y, wrPx, 0, Math.PI * 2);
          mapCtx.fillStyle = "rgba(217, 70, 239, 0.16)";
          mapCtx.fill();
          mapCtx.strokeStyle = "rgba(232, 121, 249, 0.8)";
          mapCtx.lineWidth = 2.0;
          mapCtx.stroke();
        }
      }
      mapCtx.beginPath();
      mapCtx.arc(wsp.x, wsp.y, 11 + pulse * 8, 0, Math.PI * 2);
      mapCtx.strokeStyle = `rgba(232, 121, 249, ${0.85 - pulse * 0.55})`;
      mapCtx.lineWidth = 2.2;
      mapCtx.stroke();
      if (!state.waypoint.poiId) {
        mapCtx.beginPath();
        mapCtx.moveTo(wsp.x, wsp.y);
        mapCtx.lineTo(wsp.x - 8, wsp.y - 16);
        mapCtx.arc(wsp.x, wsp.y - 17, 8, Math.PI * 0.85, Math.PI * 0.15, false);
        mapCtx.closePath();
        mapCtx.fillStyle = "#d946ef";
        mapCtx.fill();
        mapCtx.lineWidth = 1.8;
        mapCtx.strokeStyle = "#ffffff";
        mapCtx.stroke();
        mapCtx.beginPath();
        mapCtx.arc(wsp.x, wsp.y - 17, 2.8, 0, Math.PI * 2);
        mapCtx.fillStyle = "#ffffff";
        mapCtx.fill();
      }
    } else if (state.routeMode !== "road") {
      // Only show a compact edge distance chip on direct off-road routes (never a car-like chevron)
      const cx = w / 2;
      const topLim = 84;
      const botLim = hPx - 72;
      const cy = (topLim + botLim) / 2;
      const dx = wsp.x - cx;
      const dy = wsp.y - cy;
      const halfW = w / 2 - 26;
      const halfH = (botLim - topLim) / 2;
      const scale = Math.min(
        Math.abs(dx) > 1e-3 ? halfW / Math.abs(dx) : 1e9,
        Math.abs(dy) > 1e-3 ? halfH / Math.abs(dy) : 1e9
      );
      const ex = cx + dx * scale;
      const ey = cy + dy * scale;
      const lbl = formatDist(state.routeRemainingM || 0);
      mapCtx.font = "800 8.5px Cascadia Code, Consolas, monospace";
      const pw = mapCtx.measureText(lbl).width + 10;
      const ph = 15;
      mapCtx.beginPath();
      mapCtx.roundRect(ex - pw / 2, ey - ph / 2, pw, ph, 7.5);
      mapCtx.fillStyle = "rgba(134, 25, 143, 0.94)";
      mapCtx.fill();
      mapCtx.strokeStyle = "#f5d0fe";
      mapCtx.lineWidth = 1.2;
      mapCtx.stroke();
      mapCtx.fillStyle = "#ffffff";
      mapCtx.textAlign = "center";
      mapCtx.textBaseline = "middle";
      mapCtx.fillText(lbl, ex, ey + 0.4);
    }
    mapCtx.restore();
  }

  // Player Marker: original EifelOS rear-angled GT coupe avatar in 3D Nav Mode, ACE split chevron in Browse/Overview
  if (car && pMap.hasCar) {
    const cp = worldToPhoneScreen(car.x, car.z);
    const angle = hdg - viewHeading;
    if (isNavTiltActive()) {
      drawNavCarAvatar(mapCtx, cp.x, cp.y, angle);
    } else {
      mapCtx.save();
      mapCtx.translate(cp.x, cp.y);
      mapCtx.rotate(angle);
      mapCtx.beginPath();
      mapCtx.moveTo(0, -13);
      mapCtx.lineTo(9, 9);
      mapCtx.lineTo(0, 4.5);
      mapCtx.lineTo(-9, 9);
      mapCtx.closePath();
      mapCtx.fillStyle = "#e11d2a";
      mapCtx.fill();
      mapCtx.lineWidth = 2;
      mapCtx.strokeStyle = "#ffffff";
      mapCtx.stroke();
      mapCtx.restore();
    }
  }
}

function drawNavCarAvatar(ctx, cx, cy, angle) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  // Subtle forward directional beam ahead of the car
  const beam = ctx.createLinearGradient(0, -12, 0, -34);
  beam.addColorStop(0, "rgba(147, 197, 253, 0.34)");
  beam.addColorStop(1, "rgba(147, 197, 253, 0)");
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(-7, -12);
  ctx.lineTo(-15, -34);
  ctx.lineTo(15, -34);
  ctx.lineTo(7, -12);
  ctx.closePath();
  ctx.fill();

  // Soft ground shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.48)";
  ctx.beginPath();
  ctx.ellipse(0, 3.5, 11.5, 16.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Sculpted GT coupe body (pearl titanium silver)
  const bodyGrad = ctx.createLinearGradient(-10, -15, 10, 15);
  bodyGrad.addColorStop(0, "#f8fafc");
  bodyGrad.addColorStop(0.5, "#cbd5e1");
  bodyGrad.addColorStop(1, "#94a3b8");
  ctx.fillStyle = bodyGrad;
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, -16);
  ctx.bezierCurveTo(6.5, -16, 9.2, -11, 9.5, -4);
  ctx.lineTo(10.2, 8.5);
  ctx.bezierCurveTo(10.2, 13.5, 7.2, 15, 0, 15);
  ctx.bezierCurveTo(-7.2, 15, -10.2, 13.5, -10.2, 8.5);
  ctx.lineTo(-9.5, -4);
  ctx.bezierCurveTo(-9.2, -11, -6.5, -16, 0, -16);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Hood crease lines
  ctx.strokeStyle = "rgba(15, 23, 42, 0.22)";
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-4.2, -13.2);
  ctx.lineTo(-5.2, -5.2);
  ctx.moveTo(4.2, -13.2);
  ctx.lineTo(5.2, -5.2);
  ctx.stroke();

  // Dark tinted windshield + cockpit roof + rear fastback glass
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.moveTo(-6.2, -5.5);
  ctx.quadraticCurveTo(0, -8.5, 6.2, -5.5);
  ctx.lineTo(5.4, 7.8);
  ctx.quadraticCurveTo(0, 9.6, -5.4, 7.8);
  ctx.closePath();
  ctx.fill();

  // Roof highlight panel
  ctx.fillStyle = "#475569";
  ctx.beginPath();
  ctx.roundRect(-4.0, -2.5, 8.0, 5.8, 2.0);
  ctx.fill();

  // Carbon GT rear wing
  ctx.fillStyle = "#1e293b";
  ctx.beginPath();
  ctx.roundRect(-9.2, 10.6, 18.4, 2.5, 1.0);
  ctx.fill();

  // Glowing crimson LED taillights
  ctx.fillStyle = "#ff2e4c";
  ctx.shadowColor = "rgba(255, 46, 76, 0.85)";
  ctx.shadowBlur = 5;
  ctx.fillRect(-8.0, 13.2, 4.6, 1.8);
  ctx.fillRect(3.4, 13.2, 4.6, 1.8);
  ctx.shadowBlur = 0;

  ctx.restore();
}
requestAnimationFrame(drawPhoneMap);

// --- Screen Switching & D-Pad Focus Management ---
function getNavItems() {
  const sec = document.getElementById(`screen-${state.screen}`);
  if (!sec) return [];
  return Array.from(sec.querySelectorAll(".nav-item")).filter(
    (el) => !el.closest(".hidden")
  );
}

function renderFocus() {
  document.querySelectorAll(".nav-focus").forEach((el) => el.classList.remove("nav-focus"));
}

function openScreen(name) {
  const target = document.getElementById(`screen-${name}`);
  if (!target) return;
  state.screen = name;
  state.focusIndex = 0;
  document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("active", s === target));
  document.querySelectorAll(".dock-btn").forEach((b) =>
    b.classList.toggle("active", b.dataset.open === name)
  );
  if (name === "maps") {
    updateMapBottomCard();
    syncMapNavMode();
    requestAnimationFrame(resizePhoneMap);
  } else if (name === "jobs" && !state.contracts?.active && !(state.contracts?.offers || []).length) {
    apiReq("GET", "/api/contracts")
      .then((res) => {
        if (res.contracts) state.contracts = res.contracts;
        if (res.contract_live !== undefined) state.contractLive = res.contract_live;
        renderContracts();
      })
      .catch(() => {});
  } else if (name === "rides") {
    renderRides();
    if (!state.contracts?.active && !(state.contracts?.ride_offers || []).length) {
      apiReq("GET", "/api/contracts")
        .then((res) => {
          if (res.contracts) state.contracts = res.contracts;
          if (res.contract_live !== undefined) state.contractLive = res.contract_live;
          renderContracts();
        })
        .catch(() => {});
    }
  } else if (name === "taxi") {
    renderTaxi();
    if (!(state.nordschleife?.polyline || []).length) {
      apiReq("GET", "/api/taxi/status")
        .then((res) => {
          if (res.nordschleife) mergeNordschleifeSnapshot(res.nordschleife);
          renderTaxi();
        })
        .catch(() => {});
    }
  } else if (name === "garage") {
    closeCarDetail();
    renderGarage();
    if (!(state.garage?.catalog || []).length) {
      apiReq("GET", "/api/garage")
        .then((res) => {
          if (res.garage) mergeGarageSnapshot(res.garage);
          renderGarage();
        })
        .catch(() => {});
    }
  } else if (name === "messages") {
    closeMessageThread();
    renderMessages();
    if (!(state.messages?.contacts || []).length) {
      apiReq("GET", "/api/messages")
        .then((res) => {
          if (res.messages) state.messages = res.messages;
          renderMessages();
        })
        .catch(() => {});
    }
  } else if (name === "carplay") {
    renderCarPlay();
    if (!(state.carplay.presets || []).length) {
      apiReq("GET", "/api/carplay")
        .then((res) => {
          applyCarPlaySnapshot(res);
          renderCarPlay();
        })
        .catch(() => {});
    }
    if (state.carplay.tab === "nearby" && !state.carplay.nearbyLoaded && !state.carplay.nearbyLoading) {
      syncCarPlayNearby();
    }
  } else if (name === "profile") {
    renderDriverProfile();
  } else if (name === "vehicle") {
    renderVehicleRecord();
    renderDriverProfile();
  } else if (name === "bank") {
    closeBankDetail();
  } else if (name === "settings") {
    closeCareerResetModal();
    closeKeybindModal();
  }
  renderFocus();
}

function handlePhoneNav(action) {
  if (getActiveServiceOffer()) {
    if (action === "left" || action === "right" || action === "up" || action === "down") {
      state.serviceOfferFocus = state.serviceOfferFocus === 0 ? 1 : 0;
      renderFocus();
    } else if (action === "select") {
      respondServiceOffer(state.serviceOfferFocus === 1);
    } else if (action === "back") {
      respondServiceOffer(false);
    }
    return;
  }
  if (action === "home") {
    openScreen("home");
    return;
  }
  if (action === "back") {
    if (state.screen === "settings" && state.keybindTarget) {
      closeKeybindModal();
      return;
    }
    if (state.screen === "settings" && state.careerResetStep > 0) {
      closeCareerResetModal();
      return;
    }
    if (state.screen === "bank" && state.selectedBankItem) {
      closeBankDetail();
      return;
    }
    if (state.screen === "maps" && state.placesOpen) {
      setPlacesOpen(false);
      return;
    }
    if (state.screen === "garage" && state.selectedCarId) {
      closeCarDetail();
      return;
    }
    if (state.screen === "messages" && state.selectedContactId) {
      closeMessageThread();
      return;
    }
    if (state.screen !== "home") openScreen("home");
    return;
  }
  if (state.screen === "maps") {
    if (action === "up") pMap.pxPerMeter = Math.min(4.5, pMap.pxPerMeter * 1.32);
    else if (action === "down") pMap.pxPerMeter = Math.max(0.08, pMap.pxPerMeter / 1.32);
    else if (action === "left") toggleMapOrientation();
    else if (action === "right") recenterMap();
    else if (action === "select") setPlacesOpen(!state.placesOpen);
    return;
  }

  const items = getNavItems();
  if (!items.length) return;
  const cols = state.screen === "home" ? 3 : 1;
  if (action === "right") state.focusIndex += 1;
  else if (action === "left") state.focusIndex -= 1;
  else if (action === "down") state.focusIndex += cols;
  else if (action === "up") state.focusIndex -= cols;
  else if (action === "select") {
    const el = items[((state.focusIndex % items.length) + items.length) % items.length];
    el?.click();
    return;
  }
  renderFocus();
}

function toggleMapOrientation() {
  if (pMap.overviewMode) {
    pMap.overviewMode = false;
    pMap.follow = true;
    pMap.headingUp = true;
    pMap.pxPerMeter = Math.max(0.42, pMap.savedDriveZoom || 0.62);
  } else {
    pMap.headingUp = !pMap.headingUp;
  }
  document.getElementById("pm-orient").textContent = pMap.headingUp ? "Car ↑" : "North ↑";
  if (pMap.follow && state.telemetry?.car) {
    pMap.camHeading = state.telemetry.car.heading || 0;
  }
  syncFollowBtn();
}

function toggleRouteOverview() {
  if (!state.waypoint) return;
  if (pMap.overviewMode) {
    pMap.overviewMode = false;
    pMap.headingUp = true;
    pMap.pxPerMeter = Math.max(0.42, pMap.savedDriveZoom || 0.62);
    recenterMap();
    return;
  }
  if (pMap.pxPerMeter >= 0.25) pMap.savedDriveZoom = pMap.pxPerMeter;
  pMap.overviewMode = true;
  pMap.follow = false;
  cancelMapDrag();

  const car = state.telemetry?.connected ? state.telemetry.car : null;
  const allPts = [];
  if (car && (Math.abs(car.x) > 0.01 || Math.abs(car.z) > 0.01)) allPts.push([car.x, car.z]);
  for (const pt of state.routePoints) allPts.push(pt);
  allPts.push([state.waypoint.x, state.waypoint.z]);

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const pt of allPts) {
    if (pt[0] < minX) minX = pt[0];
    if (pt[0] > maxX) maxX = pt[0];
    if (pt[1] < minZ) minZ = pt[1];
    if (pt[1] > maxZ) maxZ = pt[1];
  }
  const spanX = Math.max(180, maxX - minX);
  const spanZ = Math.max(180, maxZ - minZ);
  const stageW = (mapStage || mapCanvas).offsetWidth || pMap.width;
  const stageH = (mapStage || mapCanvas).offsetHeight || pMap.height;
  const availW = Math.max(120, stageW - 72);
  const availH = Math.max(140, stageH - 190);
  pMap.camX = (minX + maxX) / 2;
  pMap.camZ = (minZ + maxZ) / 2;
  pMap.pxPerMeter = Math.max(0.08, Math.min(1.4, Math.min(availW / spanX, availH / spanZ)));
  syncFollowBtn();
}

function recenterMap() {
  cancelMapDrag();
  if (pMap.overviewMode) {
    pMap.overviewMode = false;
    pMap.headingUp = true;
    pMap.pxPerMeter = Math.max(0.42, pMap.savedDriveZoom || 0.62);
  }
  pMap.follow = true;
  if (!Number.isFinite(pMap.pxPerMeter) || pMap.pxPerMeter < 0.15) pMap.pxPerMeter = 0.56;
  const car = state.telemetry?.car;
  if (car && (Math.abs(car.x) > 0.01 || Math.abs(car.z) > 0.01)) {
    pMap.camHeading = car.heading || 0;
    const tgt = getFollowCameraTarget(car, getMapViewHeading());
    pMap.camX = tgt.x;
    pMap.camZ = tgt.z;
    pMap.hasCar = true;
  }
  syncFollowBtn();
}

function updateModeStrip() {
  const el = document.getElementById("mode-strip");
  const hk = state.hotkeys;
  if (state.mouseActive) {
    el.textContent = `MOUSE ACTIVE · ${hk.mouse} DRIVE · ${hk.phone} HIDE`;
    el.classList.add("mouse-active");
  } else {
    el.textContent = `DRIVE MODE · ${hk.mouse} MOUSE · ${hk.phone} HIDE`;
    el.classList.remove("mouse-active");
  }
  document.getElementById("set-hk-phone").textContent = hk.phone;
  document.getElementById("hotkey-help").innerHTML = `
    <div><strong>${hk.phone}</strong> Pull up / pocket phone</div>
    <div><strong>${hk.mouse}</strong> Toggle Mouse vs Driving mode</div>
    <div><strong>Drag Top Bar</strong> Move phone anywhere on screen</div>`;
  renderFocus();
}

function anchorLabel(mode) {
  if (mode === "auto") return "Auto (Bottom-Left)";
  if (mode === "full_right") return "Bottom-Right";
  if (mode === "full_left") return "Bottom-Left";
  if (mode === "custom") return "Custom (Dragged)";
  if (mode.startsWith("monitor:")) return `Monitor #${Number(mode.split(":")[1]) + 1}`;
  return mode;
}

function setActiveMapStyle(styleKey, persist = true) {
  state.mapStyle = styleKey;
  mapLayer.setConfig({ ...mapLayer.getConfig(), style: styleKey });
  updateSettingsUI();
  if (persist) {
    apiReq("POST", "/api/config/map", { style: styleKey }).catch(() => {});
  }
}

const ALERT_SOUND_ORDER = ["radar", "siren", "off"];
const ALERT_SOUND_LABELS = {
  radar: "Radar Detector",
  siren: "Police Siren",
  off: "Off",
};

function applyTextScale(rawScale) {
  const ts = Math.max(0.85, Math.min(1.45, Number(rawScale ?? 1.0) || 1.0));
  const chromeTs = Math.max(0.85, Math.min(1.2, ts));
  document.documentElement.style.setProperty("--text-scale", String(ts));
  document.documentElement.style.setProperty("--chrome-text-scale", String(chromeTs));
}

function updateSettingsUI() {
  const c = state.overlayCfg;
  const hk = state.hotkeys;
  document.getElementById("set-display").textContent = c.detected_mode || "Browser Mode";
  document.getElementById("set-anchor-val").textContent = anchorLabel(c.anchor_mode || "auto");
  const scaleNum = Number(c.scale || 1);
  document.getElementById("set-scale-val").textContent = `${scaleNum.toFixed(2).replace(/\.00$/, ".0")}×`;
  const scaleSl = document.getElementById("set-scale-slider");
  if (scaleSl && document.activeElement !== scaleSl) scaleSl.value = String(Math.round(scaleNum * 100));
  const textScaleNum = Math.max(0.85, Math.min(1.45, Number(c.text_scale ?? 1.0) || 1.0));
  applyTextScale(textScaleNum);
  const textPct = Math.round(textScaleNum * 100);
  const textValEl = document.getElementById("set-text-scale-val");
  if (textValEl) textValEl.textContent = `${textPct}%`;
  const textSl = document.getElementById("set-text-scale-slider");
  if (textSl && document.activeElement !== textSl) textSl.value = String(textPct);
  const opPct = Math.round(Number(c.opacity ?? 0.98) * 100);
  document.getElementById("set-opacity-val").textContent = `${opPct}%`;
  const opSl = document.getElementById("set-opacity-slider");
  if (opSl && document.activeElement !== opSl) opSl.value = String(opPct);
  document.getElementById("set-phone-key-val").textContent = `${hk.phone || c.phone_key || "F10"} ›`;
  document.getElementById("set-mouse-key-val").textContent = `${hk.mouse || c.mouse_key || "ALT+M"} ›`;
  document.getElementById("set-automouse-val").textContent = c.auto_mouse_on_open !== false ? "ON" : "OFF";
  const effAlertStyle = c.sound_alerts === false ? "off" : c.alert_sound || "radar";
  const soundLbl = ALERT_SOUND_LABELS[effAlertStyle] || ALERT_SOUND_LABELS.radar;
  const unitsVal = document.getElementById("set-units-val");
  if (unitsVal) unitsVal.textContent = c.units === "imperial" ? "Imperial (US)" : "Metric";
  const currencyVal = document.getElementById("set-currency-val");
  if (currencyVal) currencyVal.textContent = c.currency === "usd" ? "Dollar ($)" : "Euro (€)";
  const alertEl = document.getElementById("set-alert-sound-val");
  if (alertEl) alertEl.textContent = soundLbl;
  const alertVolPct = Math.round(Number(c.alert_volume ?? 0.75) * 100);
  const alertVolVal = document.getElementById("set-alert-vol-val");
  if (alertVolVal) alertVolVal.textContent = `${alertVolPct}%`;
  const alertVolSl = document.getElementById("set-alert-vol-slider");
  if (alertVolSl && document.activeElement !== alertVolSl) alertVolSl.value = String(alertVolPct);
  const gpsOn = c.gps_voice !== false;
  const gpsValEl = document.getElementById("set-gps-voice-val");
  if (gpsValEl) gpsValEl.textContent = gpsOn ? "ON" : "OFF";
  const gpsStyleEl = document.getElementById("set-gps-voice-style-val");
  if (gpsStyleEl) gpsStyleEl.textContent = getGpsVoiceStyleLabel();
  const gpsVolPct = Math.round(Number(c.gps_voice_volume ?? 0.85) * 100);
  const gpsVolVal = document.getElementById("set-gps-voice-vol-val");
  if (gpsVolVal) gpsVolVal.textContent = `${gpsVolPct}%`;
  const gpsVolSl = document.getElementById("set-gps-voice-vol-slider");
  if (gpsVolSl && document.activeElement !== gpsVolSl) gpsVolSl.value = String(gpsVolPct);
  updateGpsVoiceBtn();
  syncMapNavMode();
  document.querySelectorAll("#pm-style-bar .ms-pill").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mapStyle === state.mapStyle);
  });
  const attribEl = document.getElementById("pm-attrib");
  if (attribEl) {
    const stInfo = MAP_STYLES[state.mapStyle] || MAP_STYLES.evo;
    attribEl.textContent = stInfo.attribution || "© OpenStreetMap";
  }
  updateModeStrip();
  renderOnboardingCard();
  if (state.keybindTarget) renderKeybindModal();
}

function renderStreakStrips() {
  const st = Number(state.contracts?.clean_streak || 0);
  const maxSt = Number(state.contracts?.clean_streak_max || 5);
  const pct = Number(state.contracts?.clean_streak_bonus_pct || st * 5);
  for (const id of ["jobs-streak-bar", "rides-streak-bar"]) {
    const el = document.getElementById(id);
    if (!el) continue;
    if (st <= 0) {
      el.classList.add("hidden");
      continue;
    }
    el.classList.remove("hidden");
    el.textContent = `🔥 Clean Streak ${st}/${maxSt} · +${pct}% base pay on next clean finish`;
  }
}

const DRIVER_RANKS = [
  { rank: 1, title: "Eifel Rookie", emblem: "★", reqText: "Starting rank", check: () => true, prog: () => 1 },
  {
    rank: 2,
    title: "Village Courier",
    emblem: "📦",
    reqText: "€3,500 earned or 3 missions",
    check: (s) => s.earned >= 3500 || s.missions >= 3,
    prog: (s) => Math.max(s.earned / 3500, s.missions / 3),
  },
  {
    rank: 3,
    title: "Nordschleife Certified",
    emblem: "🏁",
    reqText: "Earn NurbTaxi License (3 BTG laps)",
    check: (s) => s.licensed,
    prog: (s) => s.validLaps / Math.max(1, s.reqLaps),
  },
  {
    rank: 4,
    title: "Adenau Regular",
    emblem: "🛣",
    reqText: "€15,000 earned & 8 missions",
    check: (s) => s.earned >= 15000 && s.missions >= 8,
    prog: (s) => Math.min(s.earned / 15000, s.missions / 8),
  },
  {
    rank: 5,
    title: "Green Hell Pro",
    emblem: "🔥",
    reqText: "€45,000 earned & 20 missions",
    check: (s) => s.earned >= 45000 && s.missions >= 20,
    prog: (s) => Math.min(s.earned / 45000, s.missions / 20),
  },
  {
    rank: 6,
    title: "Eifel Legend",
    emblem: "👑",
    reqText: "€100,000 earned & 40 missions",
    check: (s) => s.earned >= 100000 && s.missions >= 40,
    prog: (s) => Math.min(s.earned / 100000, s.missions / 40),
  },
];

function computeDriverStats() {
  const w = state.economy?.wallet || {};
  const cJobs = Number(state.contracts?.stats?.completed || 0);
  const cRides = Number(state.contracts?.ride_stats?.completed || 0);
  const cTaxi = Number(state.contracts?.taxi_stats?.completed || 0);
  const cQuests = Number(state.messages?.quests_completed || 0);
  const totalQuests = Number(state.messages?.quests_total || 8);
  const lic = state.nordschleife?.license || {};
  const owned = state.garage?.owned || [];
  const catalogLen = (state.garage?.catalog || []).length || 61;
  return {
    km: Number(w.clean_km || 0),
    fuelL: Number(w.total_fuel_liters || 0),
    earned: Number(w.total_earned || 0),
    balance: Number(w.balance || 0),
    tickets: Number(w.ticket_count || 0),
    points: Number(w.points || 0),
    jobs: cJobs,
    rides: cRides,
    taxi: cTaxi,
    quests: cQuests,
    totalQuests,
    missions: cJobs + cRides + cTaxi + cQuests,
    validLaps: Number(lic.valid_laps || 0),
    reqLaps: Number(lic.required_laps || 3),
    licensed: Boolean(lic.unlocked),
    bestLapSec: lic.best_lap_sec ?? null,
    bestLapCar: String(lic.best_lap_car || ""),
    ownedCount: owned.length,
    catalogLen,
  };
}

function renderOnboardingCard() {
  const card = document.getElementById("home-onboard-card");
  if (!card) return;
  const s = computeDriverStats();
  const hasCar = s.ownedCount > 0;
  const hasMission = s.missions > 0;
  const dismissed = Boolean(state.overlayCfg?.onboarding_dismissed);
  const shouldShow = !dismissed && (!hasCar || !hasMission);
  card.classList.toggle("hidden", !shouldShow);
  if (!shouldShow) return;

  const st1 = document.getElementById("ob-step-1");
  const st2 = document.getElementById("ob-step-2");
  const chk1 = document.getElementById("ob-chk-1");
  const chk2 = document.getElementById("ob-chk-2");
  if (st1) st1.classList.toggle("done", hasCar);
  if (chk1) chk1.textContent = hasCar ? "✓" : "1";
  if (st2) st2.classList.toggle("done", hasMission);
  if (chk2) chk2.textContent = hasMission ? "✓" : "2";
  const tip = document.getElementById("ob-keys-tip");
  if (tip) {
    tip.innerHTML = `<strong>${state.hotkeys.phone}</strong> show/hide · <strong>${state.hotkeys.mouse}</strong> Mouse (Settings)`;
  }
}

function renderDriverProfile() {
  const s = computeDriverStats();
  let curIdx = 0;
  for (let i = 1; i < DRIVER_RANKS.length; i += 1) {
    if (!DRIVER_RANKS[i].check(s)) break;
    curIdx = i;
  }
  const cur = DRIVER_RANKS[curIdx];
  const nxt = DRIVER_RANKS[curIdx + 1] || null;
  const pct = nxt ? Math.max(0, Math.min(100, Math.round(nxt.prog(s) * 100))) : 100;

  const homePill = document.getElementById("home-rank-pill");
  if (homePill) homePill.textContent = `${cur.emblem} ${cur.title} ›`;
  const vehRank = document.getElementById("veh-profile-rank");
  if (vehRank) vehRank.textContent = `${cur.title} ›`;

  const badge = document.getElementById("prof-rank-badge");
  if (badge) badge.textContent = `RANK ${cur.rank}`;
  const emb = document.getElementById("prof-emblem");
  if (emb) emb.textContent = cur.emblem;
  const titleEl = document.getElementById("prof-rank-title");
  if (titleEl) titleEl.textContent = cur.title;
  const subEl = document.getElementById("prof-rank-sub");
  if (subEl) subEl.textContent = nxt ? `Next: ${nxt.title} (${pct}%)` : "Maximum EifelRP Rank Achieved!";
  const barEl = document.getElementById("prof-rank-bar");
  if (barEl) barEl.style.width = `${pct}%`;
  const reqEl = document.getElementById("prof-rank-req");
  if (reqEl) reqEl.textContent = nxt ? moneyText(nxt.reqText) : "All career milestones reached across the Eifel.";

  const setT = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  setT("prof-km", fmtKm(s.km));
  setT("prof-fuel", `${fmtVolume(s.fuelL)} fueled`);
  setT("prof-earned", formatEur(s.earned, 0));
  setT("prof-balance", `Bal ${formatEur(s.balance, 0)}`);
  setT("prof-missions", String(s.missions));
  setT("prof-missions-sub", `${s.jobs} jobs · ${s.rides} rides · ${s.taxi} taxi`);
  setT("prof-pb", s.bestLapSec != null ? formatLapTime(s.bestLapSec) : "--:--.-");
  setT(
    "prof-pb-sub",
    s.bestLapSec != null
      ? s.bestLapCar || `${s.validLaps} valid BTG laps`
      : `${Math.min(s.validLaps, s.reqLaps)}/${s.reqLaps} exam laps`
  );
  setT("prof-garage", `${s.ownedCount} / ${s.catalogLen}`);
  setT("prof-quests", `${s.quests} / ${s.totalQuests} quests`);
  setT("prof-tickets", `${s.tickets} ${s.tickets === 1 ? "ticket" : "tickets"}`);
  const streak = Number(state.contracts?.clean_streak || 0);
  const streakPct = Number(state.contracts?.clean_streak_bonus_pct || streak * 5);
  setT(
    "prof-points",
    streak > 0
      ? `🔥 Streak ${streak}/5 (+${streakPct}%)`
      : s.points > 0
      ? `${s.points} license pts`
      : "Clean license"
  );

  const ladder = document.getElementById("prof-ladder");
  if (ladder) {
    ladder.innerHTML = "";
    for (let i = 0; i < DRIVER_RANKS.length; i += 1) {
      const r = DRIVER_RANKS[i];
      const unlocked = i <= curIdx;
      const row = document.createElement("div");
      row.className = `prof-tier-row${i === curIdx ? " cur" : unlocked ? " done" : ""}`;
      const left = document.createElement("span");
      left.textContent = `${unlocked ? "✓" : "○"} ${r.emblem} ${r.title}`;
      const right = document.createElement("span");
      right.className = "prof-tier-req";
      right.textContent = moneyText(r.reqText);
      row.append(left, right);
      ladder.appendChild(row);
    }
  }
  renderOnboardingCard();
}

// --- Bind DOM Clicks ---
document.addEventListener("click", (ev) => {
  const navBtn = ev.target.closest("[data-nav-action]");
  if (navBtn) {
    handlePhoneNav(navBtn.dataset.navAction);
    return;
  }
  const opener = ev.target.closest("[data-open]");
  if (opener) {
    openScreen(opener.dataset.open);
    return;
  }
});

document.getElementById("pm-orient").addEventListener("click", toggleMapOrientation);
if (isShell) {
  const startPhoneDrag = (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    apiReq("POST", "/api/phone/command", { command: "drag_start" }).catch(() => {});
  };
  document.getElementById("phone-drag-bar")?.addEventListener("pointerdown", startPhoneDrag);
  document.getElementById("phone-chassis")?.addEventListener("pointerdown", (ev) => {
    if (ev.target === ev.currentTarget) startPhoneDrag(ev);
  });
}
document.getElementById("pm-center").addEventListener("click", recenterMap);
document.getElementById("pm-recenter-pill").addEventListener("click", recenterMap);
document.getElementById("pm-zoom-in").addEventListener("click", () => {
  pMap.pxPerMeter = Math.min(4.5, pMap.pxPerMeter * 1.35);
});
document.getElementById("pm-zoom-out").addEventListener("click", () => {
  pMap.pxPerMeter = Math.max(0.08, pMap.pxPerMeter / 1.35);
});
document.getElementById("pm-nav-clear").addEventListener("click", () => clearWaypoint(true));
document.getElementById("pm-td-exit")?.addEventListener("click", () => {
  const mode = document.getElementById("pm-td-exit")?.dataset.dockAction || (state.waypoint ? "exit" : "places");
  if (mode === "exit" && state.waypoint) {
    clearWaypoint(true);
  } else if (mode === "taxi") {
    openScreen("taxi");
  } else {
    setPlacesOpen(true);
  }
});
document.getElementById("pm-rr-compass")?.addEventListener("click", toggleMapOrientation);
document.getElementById("pm-rr-places")?.addEventListener("click", () => setPlacesOpen(true));
document.getElementById("pm-rr-style")?.addEventListener("click", () => {
  setActiveMapStyle(state.mapStyle === "satellite" ? "evo" : "satellite", true);
});
document.getElementById("pm-rr-overview")?.addEventListener("click", toggleRouteOverview);
document.getElementById("mic-go-btn").addEventListener("click", () => {
  if (state.inspectedPoi) setWaypointFromPoi(state.inspectedPoi);
});
document.getElementById("mic-close-btn").addEventListener("click", () => {
  state.inspectedPoi = null;
  renderInspectCard();
});
document.getElementById("pm-places-btn").addEventListener("click", () => setPlacesOpen(!state.placesOpen));
document.getElementById("pm-places-close").addEventListener("click", () => setPlacesOpen(false));
document.getElementById("ps-nearest-gas").addEventListener("click", () =>
  routeToNearest((p) => p.category === "fuel", "No gas station POIs loaded.")
);
document.getElementById("ps-nearest-garage").addEventListener("click", () =>
  routeToNearest((p) => p.category === "garage", "No garage POIs loaded.")
);
document.getElementById("ps-filters").addEventListener("click", (ev) => {
  const btn = ev.target.closest(".ps-filt");
  if (!btn || !btn.dataset.pfilter) return;
  state.placesFilter = btn.dataset.pfilter;
  document.querySelectorAll(".ps-filt").forEach((b) => b.classList.toggle("active", b === btn));
  renderPlacesList();
});
document.getElementById("pm-style-bar").addEventListener("click", (ev) => {
  const pill = ev.target.closest(".ms-pill");
  if (!pill || !pill.dataset.mapStyle) return;
  setActiveMapStyle(pill.dataset.mapStyle, true);
});

document.getElementById("set-anchor-btn").addEventListener("click", async () => {
  const opts = ["auto", "full_right", "full_left"];
  const mons = state.overlayCfg.monitors || [];
  for (let i = 0; i < mons.length; i++) opts.push(`monitor:${i}`);
  const cur = opts.indexOf(state.overlayCfg.anchor_mode || "auto");
  const next = opts[(cur + 1) % opts.length];
  state.overlayCfg.anchor_mode = next;
  updateSettingsUI();
  await apiReq("POST", "/api/config/overlay", { anchor_mode: next }).catch(() => {});
});

let scaleSaveTimer = null;
document.getElementById("set-scale-slider").addEventListener("input", (ev) => {
  const pct = Math.max(70, Math.min(130, Number(ev.target.value) || 100));
  const next = Math.round(pct) / 100;
  state.overlayCfg.scale = next;
  document.getElementById("set-scale-val").textContent = `${next.toFixed(2).replace(/\.00$/, ".0")}×`;
  if (scaleSaveTimer !== null) clearTimeout(scaleSaveTimer);
  scaleSaveTimer = setTimeout(() => {
    scaleSaveTimer = null;
    apiReq("POST", "/api/config/overlay", { scale: next }).catch(() => {});
  }, 180);
});

let textScaleSaveTimer = null;
document.getElementById("set-text-scale-slider")?.addEventListener("input", (ev) => {
  const pct = Math.max(85, Math.min(145, Number(ev.target.value) || 100));
  const next = Math.round(pct) / 100;
  state.overlayCfg.text_scale = next;
  applyTextScale(next);
  const valEl = document.getElementById("set-text-scale-val");
  if (valEl) valEl.textContent = `${Math.round(pct)}%`;
  if (textScaleSaveTimer !== null) clearTimeout(textScaleSaveTimer);
  textScaleSaveTimer = setTimeout(() => {
    textScaleSaveTimer = null;
    apiReq("POST", "/api/config/overlay", { text_scale: next }).catch(() => {});
  }, 120);
});

let opacitySaveTimer = null;
document.getElementById("set-opacity-slider").addEventListener("input", (ev) => {
  const pct = Math.max(50, Math.min(100, Number(ev.target.value) || 98));
  const next = Math.round(pct) / 100;
  state.overlayCfg.opacity = next;
  document.getElementById("set-opacity-val").textContent = `${Math.round(pct)}%`;
  if (opacitySaveTimer !== null) clearTimeout(opacitySaveTimer);
  opacitySaveTimer = setTimeout(() => {
    opacitySaveTimer = null;
    apiReq("POST", "/api/config/overlay", { opacity: next }).catch(() => {});
  }, 60);
});

const KEYBIND_CHOICES = [
  "F9", "F10", "F11", "F12",
  "F6", "F7", "F8", "PAUSE",
  "INSERT", "HOME", "END", "PGUP",
  "PGDN", "ALT+P", "ALT+M", "ALT+O",
];

function openKeybindModal(target) {
  state.keybindTarget = target === "mouse" ? "mouse" : "phone";
  renderKeybindModal();
}

function closeKeybindModal() {
  state.keybindTarget = null;
  document.getElementById("keybind-modal")?.classList.add("hidden");
  renderFocus();
}

function renderKeybindModal() {
  const modal = document.getElementById("keybind-modal");
  const grid = document.getElementById("kbm-grid");
  if (!modal || !grid) return;
  if (!state.keybindTarget) {
    modal.classList.add("hidden");
    return;
  }
  const isPhone = state.keybindTarget === "phone";
  const curKey = isPhone ? state.hotkeys.phone : state.hotkeys.mouse;
  const otherKey = isPhone ? state.hotkeys.mouse : state.hotkeys.phone;
  document.getElementById("kbm-kicker").textContent = isPhone ? "SHOW / HIDE PHONE KEY" : "MOUSE ↔ DRIVE TOGGLE KEY";
  document.getElementById("kbm-title").textContent = isPhone ? "Choose Phone Key" : "Choose Mouse Key";
  grid.innerHTML = "";
  for (const key of KEYBIND_CHOICES) {
    const btn = document.createElement("button");
    btn.className = "kb-key";
    if (key === curKey) btn.classList.add("current");
    else if (key === otherKey) btn.classList.add("other");
    const lbl = document.createElement("span");
    lbl.textContent = key;
    btn.appendChild(lbl);
    if (key === curKey || key === otherKey) {
      const sub = document.createElement("span");
      sub.className = "kb-sub";
      sub.textContent = key === curKey ? "ACTIVE" : isPhone ? "MOUSE" : "PHONE";
      btn.appendChild(sub);
    }
    btn.addEventListener("click", () => applyKeybindChoice(key));
    grid.appendChild(btn);
  }
  modal.classList.remove("hidden");
}

async function applyKeybindChoice(chosenKey) {
  const target = state.keybindTarget;
  if (!target) return;
  const payload = target === "phone" ? { phone_key: chosenKey } : { mouse_key: chosenKey };
  try {
    const res = await apiReq("POST", "/api/config/overlay", payload);
    if (res.overlay) state.overlayCfg = { ...state.overlayCfg, ...res.overlay };
    if (res.hotkeys) state.hotkeys = { ...state.hotkeys, ...res.hotkeys };
    else if (res.overlay) {
      if (res.overlay.phone_key) state.hotkeys.phone = res.overlay.phone_key;
      if (res.overlay.mouse_key) state.hotkeys.mouse = res.overlay.mouse_key;
    }
    closeKeybindModal();
    updateSettingsUI();
    showNotif(
      "Keybind Updated",
      `Phone: ${state.hotkeys.phone} · Mouse: ${state.hotkeys.mouse}`,
      "⌨",
      2600
    );
  } catch (err) {
    showNotif("Keybind Error", err.message || "Could not save keybind", "!", 2800, "warn");
  }
}

document.getElementById("set-phone-key-btn").addEventListener("click", () => openKeybindModal("phone"));
document.getElementById("set-mouse-key-btn").addEventListener("click", () => openKeybindModal("mouse"));
document.getElementById("kbm-cancel-btn").addEventListener("click", closeKeybindModal);
/** Follow the saved unit and currency choice; redraw everything already on screen when it changes. */
function syncUnits() {
  const unitsChanged = setUnits(state.overlayCfg.units);
  const currencyChanged = setCurrency(state.overlayCfg.currency);
  if (!unitsChanged && !currencyChanged) return;
  renderNearestPoiList();
  renderEconomy();
  renderBankDetail();
  renderGarage();
  renderContracts();
  renderTaxi();
  renderMessages();
  renderCarPlay();
  renderDriverProfile();
  renderServiceModal();
  renderInspectCard();
  if (state.telemetry) applyTelemetry(state.telemetry);
}

document.getElementById("set-units-btn").addEventListener("click", async () => {
  const next = state.overlayCfg.units === "imperial" ? "metric" : "imperial";
  state.overlayCfg.units = next;
  syncUnits();
  updateSettingsUI();
  await apiReq("POST", "/api/config/overlay", { units: next }).catch(() => {});
});

document.getElementById("set-currency-btn").addEventListener("click", async () => {
  const next = state.overlayCfg.currency === "usd" ? "eur" : "usd";
  state.overlayCfg.currency = next;
  updateSettingsUI();
  syncUnits();
  updateSettingsUI();
  await apiReq("POST", "/api/config/overlay", { currency: next }).catch(() => {});
});

document.getElementById("set-automouse-btn").addEventListener("click", async () => {
  const next = !Boolean(state.overlayCfg.auto_mouse_on_open);
  state.overlayCfg.auto_mouse_on_open = next;
  updateSettingsUI();
  await apiReq("POST", "/api/config/overlay", { auto_mouse_on_open: next }).catch(() => {});
  showNotif(
    "Auto-Mouse on Open",
    next ? `Opening phone with ${state.hotkeys.phone} now enables Mouse Mode automatically.` : "Phone opens in Driving Mode (click-through).",
    "🖱",
    2800
  );
});

document.getElementById("ob-dismiss-btn").addEventListener("click", async (ev) => {
  ev.stopPropagation();
  state.overlayCfg.onboarding_dismissed = true;
  renderOnboardingCard();
  await apiReq("POST", "/api/config/overlay", { onboarding_dismissed: true }).catch(() => {});
});

let alertAudioCtx = null;
let alertPreviewTimer = null;

function getAlertAudioCtx() {
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!alertAudioCtx) {
    alertAudioCtx = new Ctor();
  }
  if (alertAudioCtx.state === "suspended") {
    alertAudioCtx.resume().catch(() => {});
  }
  return alertAudioCtx;
}

function getAlertGainScale() {
  const v = Number(state.overlayCfg.alert_volume ?? 0.75);
  if (!Number.isFinite(v) || v <= 0) return 0;
  // 75% matches default tuned gain (~1.0x); 100% boosts cleanly to 1.35x without clipping
  return Math.max(0, Math.min(1, v)) * 1.35;
}

function scheduleTone(ctx, startAt, freq0, freq1, durSec, peakGain, wave = "sine") {
  const scaledGain = peakGain * getAlertGainScale();
  if (scaledGain <= 0.0001) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq0, startAt);
  if (freq1 !== freq0) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq1), startAt + durSec);
  }
  const atk = Math.min(0.012, durSec * 0.25);
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.linearRampToValueAtTime(scaledGain, startAt + atk);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + durSec + 0.02);
}

function scheduleShutterBurst(ctx, startAt, centerHz, durSec, peakGain) {
  const scaledGain = peakGain * getAlertGainScale();
  if (scaledGain <= 0.0001) return;
  const len = Math.max(128, Math.floor(ctx.sampleRate * durSec));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) {
    const env = Math.pow(1 - i / len, 2.2);
    ch[i] = (Math.random() * 2 - 1) * env;
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const flt = ctx.createBiquadFilter();
  flt.type = "bandpass";
  flt.frequency.setValueAtTime(centerHz, startAt);
  flt.Q.setValueAtTime(1.6, startAt);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(scaledGain, startAt);
  src.connect(flt);
  flt.connect(gain);
  gain.connect(ctx.destination);
  src.start(startAt);
}

function scheduleSirenSweep(ctx, startAt, points, peakGain, cutoffHz = 2350) {
  const scaledGain = peakGain * getAlertGainScale();
  if (scaledGain <= 0.0001) return;
  const totalDur = points[points.length - 1][0];
  if (totalDur <= 0) return;
  const oscMain = ctx.createOscillator();
  const oscSub = ctx.createOscillator();
  const flt = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  const subGain = ctx.createGain();

  // Filtered sawtooth + triangle blend gives classic American cruiser megaphone/bullhorn timbre
  oscMain.type = "sawtooth";
  oscSub.type = "triangle";
  flt.type = "lowpass";
  flt.frequency.setValueAtTime(cutoffHz, startAt);
  flt.Q.setValueAtTime(2.2, startAt);

  const fStart = Math.max(80, points[0][1]);
  oscMain.frequency.setValueAtTime(fStart, startAt);
  oscSub.frequency.setValueAtTime(fStart, startAt);
  for (let i = 1; i < points.length; i += 1) {
    const dt = points[i][0];
    const hz = Math.max(80, points[i][1]);
    oscMain.frequency.exponentialRampToValueAtTime(hz, startAt + dt);
    oscSub.frequency.exponentialRampToValueAtTime(hz, startAt + dt);
  }

  const atk = Math.min(0.025, totalDur * 0.15);
  const rel = Math.min(0.06, totalDur * 0.22);
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.linearRampToValueAtTime(scaledGain, startAt + atk);
  gain.gain.setValueAtTime(scaledGain, startAt + Math.max(atk, totalDur - rel));
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + totalDur);

  subGain.gain.setValueAtTime(0.55, startAt);
  oscMain.connect(flt);
  oscSub.connect(subGain);
  subGain.connect(flt);
  flt.connect(gain);
  gain.connect(ctx.destination);

  oscMain.start(startAt);
  oscSub.start(startAt);
  oscMain.stop(startAt + totalDur + 0.03);
  oscSub.stop(startAt + totalDur + 0.03);
}

function playSpeedTrapCue(cue, styleOverride = null, forcePreview = false) {
  const style = styleOverride || (state.overlayCfg.sound_alerts === false ? "off" : state.overlayCfg.alert_sound || "radar");
  if (style === "off") return;
  if (!forcePreview && state.overlayCfg.sound_alerts === false) return;
  const ctx = getAlertAudioCtx();
  if (!ctx) return;
  const t0 = ctx.currentTime + 0.015;

  if (style === "siren") {
    if (cue === "radar_approach") {
      // Iconic US cruiser double "whoop-whoop" chirp
      scheduleSirenSweep(ctx, t0, [[0, 520], [0.15, 1380]], 0.085, 2300);
      scheduleSirenSweep(ctx, t0 + 0.21, [[0, 540], [0.16, 1440]], 0.09, 2350);
    } else if (cue === "radar_warn") {
      // Brisk American cruiser Yelp warning sweeps
      scheduleSirenSweep(
        ctx,
        t0,
        [
          [0, 620],
          [0.16, 1460],
          [0.32, 650],
          [0.48, 1480],
          [0.64, 660],
          [0.8, 1460],
          [0.98, 620],
        ],
        0.095,
        2450
      );
    } else if (cue === "radar_cleared") {
      // Soft cruiser radio squelch-confirm
      scheduleTone(ctx, t0, 660, 520, 0.12, 0.075, "sine");
      scheduleTone(ctx, t0 + 0.11, 880, 880, 0.14, 0.075, "sine");
    } else if (cue === "radar_flash") {
      // Classic US police cruiser wail arc + quick yelp tail
      scheduleSirenSweep(
        ctx,
        t0,
        [
          [0, 580],
          [0.52, 1490],
          [1.04, 620],
          [1.22, 1420],
          [1.42, 660],
        ],
        0.105,
        2500
      );
    }
    return;
  }

  // Default: "radar" — subtle Waze/Valentine double-pip + crisp mechanical camera shutter
  if (cue === "radar_approach") {
    scheduleTone(ctx, t0, 1760, 2093, 0.055, 0.085, "triangle");
    scheduleTone(ctx, t0 + 0.095, 1760, 2093, 0.055, 0.085, "triangle");
  } else if (cue === "radar_warn") {
    scheduleTone(ctx, t0, 1865, 2093, 0.05, 0.095, "triangle");
    scheduleTone(ctx, t0 + 0.085, 2093, 2349, 0.05, 0.1, "triangle");
    scheduleTone(ctx, t0 + 0.17, 2217, 2489, 0.06, 0.1, "triangle");
  } else if (cue === "radar_cleared") {
    scheduleTone(ctx, t0, 587.33, 587.33, 0.13, 0.085, "sine");
    scheduleTone(ctx, t0 + 0.11, 880.0, 880.0, 0.22, 0.095, "sine");
  } else if (cue === "radar_flash") {
    scheduleShutterBurst(ctx, t0, 2900, 0.032, 0.16);
    scheduleShutterBurst(ctx, t0 + 0.055, 2100, 0.044, 0.14);
    scheduleTone(ctx, t0 + 0.01, 190, 92, 0.095, 0.11, "sine");
  }
}

document.getElementById("set-alert-sound-btn").addEventListener("click", async () => {
  const cur = state.overlayCfg.sound_alerts === false ? "off" : String(state.overlayCfg.alert_sound || "radar");
  const idx = ALERT_SOUND_ORDER.indexOf(cur);
  const next = ALERT_SOUND_ORDER[(idx + 1) % ALERT_SOUND_ORDER.length];
  state.overlayCfg.alert_sound = next;
  state.overlayCfg.sound_alerts = next !== "off";
  updateSettingsUI();
  if (alertPreviewTimer !== null) {
    clearTimeout(alertPreviewTimer);
    alertPreviewTimer = null;
  }
  if (next === "off") {
    showNotif("Speed-Trap Sound", "Off — speed-trap alerts muted", "🔇", 2000);
  } else {
    const firstCue = next === "siren" ? "radar_approach" : "radar_warn";
    const secondDelay = next === "siren" ? 480 : 560;
    playSpeedTrapCue(firstCue, next, true);
    alertPreviewTimer = setTimeout(() => {
      alertPreviewTimer = null;
      playSpeedTrapCue("radar_flash", next, true);
    }, secondDelay);
    showNotif(
      "Speed-Trap Sound",
      next === "siren" ? "Police Siren — previewing chirp & wail" : `${ALERT_SOUND_LABELS[next]} — previewing alert & flash`,
      "🔊",
      2200
    );
  }
  await apiReq("POST", "/api/config/overlay", { alert_sound: next }).catch(() => {});
});

let alertVolSaveTimer = null;
document.getElementById("set-alert-vol-slider").addEventListener("input", (ev) => {
  const pct = Math.max(0, Math.min(100, Number(ev.target.value) || 0));
  const next = Math.round(pct) / 100;
  state.overlayCfg.alert_volume = next;
  const valEl = document.getElementById("set-alert-vol-val");
  if (valEl) valEl.textContent = `${pct}%`;
  if (alertVolSaveTimer !== null) clearTimeout(alertVolSaveTimer);
  alertVolSaveTimer = setTimeout(() => {
    alertVolSaveTimer = null;
    apiReq("POST", "/api/config/overlay", { alert_volume: next }).catch(() => {});
  }, 150);
});
document.getElementById("set-alert-vol-slider").addEventListener("change", (ev) => {
  const pct = Math.max(0, Math.min(100, Number(ev.target.value) || 0));
  const next = Math.round(pct) / 100;
  state.overlayCfg.alert_volume = next;
  if (alertVolSaveTimer !== null) {
    clearTimeout(alertVolSaveTimer);
    alertVolSaveTimer = null;
  }
  apiReq("POST", "/api/config/overlay", { alert_volume: next }).catch(() => {});
  if (pct > 0 && state.overlayCfg.alert_sound !== "off" && state.overlayCfg.sound_alerts !== false) {
    playSpeedTrapCue("radar_approach", state.overlayCfg.alert_sound || "radar", true);
  }
});

// --- Turn-by-Turn GPS Voice Guidance Engine (Offline Neural OGG Packs + Radio Ducking) ---
const GPS_VOICE_CHOICES = ["female", "male"];
const GPS_VOICE_LABELS = {
  female: "Female",
  male: "Male",
};

function normalizeGpsVoiceChoice(raw) {
  const s = String(raw || "").trim().toLowerCase();
  return s === "male" || s === "system_male" ? "male" : "female";
}

function loadGpsVoices() {
  if (typeof window === "undefined" || !window.speechSynthesis) {
    state.gpsVoiceAvailable = [];
    return;
  }
  const all = window.speechSynthesis.getVoices() || [];
  if (all.length) state.gpsVoiceAvailable = all;
}

if (typeof window !== "undefined" && window.speechSynthesis) {
  loadGpsVoices();
  if (typeof window.speechSynthesis.addEventListener === "function") {
    window.speechSynthesis.addEventListener("voiceschanged", loadGpsVoices);
  }
}

function pickSystemGpsVoice(wantFemale) {
  if (!state.gpsVoiceAvailable.length) loadGpsVoices();
  const list = state.gpsVoiceAvailable;
  if (!list.length) return null;
  const femaleHints = ["zira", "hazel", "aria", "jenny", "sonia", "susan", "eva", "katja", "female"];
  const maleHints = ["david", "mark", "george", "guy", "ryan", "christopher", "stefan", "male"];
  const hints = wantFemale ? femaleHints : maleHints;
  const eng = list.filter((v) => String(v.lang || "").toLowerCase().startsWith("en"));
  const pool = eng.length ? eng : list;
  for (const h of hints) {
    const hit = pool.find((v) => String(v.name || "").toLowerCase().includes(h));
    if (hit) return hit;
  }
  return pool[0];
}

function getGpsVoiceStyleLabel() {
  const key = normalizeGpsVoiceChoice(state.overlayCfg.gps_voice_name);
  return GPS_VOICE_LABELS[key] || GPS_VOICE_LABELS.female;
}

function setCarPlayVoiceDuck(ducked) {
  const next = Boolean(ducked);
  if (state.gpsVoiceDuckTimer !== null) {
    clearTimeout(state.gpsVoiceDuckTimer);
    state.gpsVoiceDuckTimer = null;
  }
  if (state.gpsVoiceDucking !== next) {
    state.gpsVoiceDucking = next;
    applyCarPlayVolume();
  }
}

function stopNeuralGpsSources() {
  for (const src of state.gpsVoiceSources) {
    try {
      src.onended = null;
      src.stop();
      src.disconnect();
    } catch {
      // ignore already-stopped nodes
    }
  }
  state.gpsVoiceSources = [];
}

function cancelGpsVoice() {
  state.gpsVoicePlayGen += 1;
  stopNeuralGpsSources();
  state.gpsVoiceActiveUtterance = null;
  setCarPlayVoiceDuck(false);
  try {
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // ignore speechSynthesis errors on unsupported hosts
  }
}

function isOnActiveNordschleifeLap() {
  if (state.nordschleife?.live?.in_lap) return true;
  const act = state.contracts?.active;
  if (act?.job_type === "taxi" && act.stage === "on_lap") {
    return Boolean(state.contractLive?.lap_armed || state.nordschleife?.live?.armed);
  }
  return false;
}

async function fetchDecodedGpsClip(ctx, pack, clipKey) {
  const cacheKey = `${pack}/${clipKey}`;
  if (state.gpsClipCache.has(cacheKey)) {
    return state.gpsClipCache.get(cacheKey);
  }
  const resp = await fetch(`/audio/gps/${pack}/${clipKey}.ogg`);
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const arr = await resp.arrayBuffer();
  const decoded = await ctx.decodeAudioData(arr);
  state.gpsClipCache.set(cacheKey, decoded);
  return decoded;
}

function speakGpsSystem(msg, vol, wantFemale, gen) {
  if (typeof window === "undefined" || !window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") {
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(msg);
    const voice = pickSystemGpsVoice(wantFemale);
    if (voice) {
      utt.voice = voice;
      utt.lang = voice.lang || "en-US";
    } else {
      utt.lang = "en-US";
    }
    utt.volume = vol;
    utt.rate = 1.04;
    utt.pitch = 1.0;

    state.gpsVoiceActiveUtterance = utt;
    setCarPlayVoiceDuck(true);
    const safetyMs = Math.max(4200, Math.min(12000, msg.length * 105 + 2200));
    state.gpsVoiceDuckTimer = setTimeout(() => {
      state.gpsVoiceDuckTimer = null;
      if (state.gpsVoicePlayGen === gen) {
        state.gpsVoiceActiveUtterance = null;
        setCarPlayVoiceDuck(false);
      }
    }, safetyMs);

    const finish = () => {
      if (state.gpsVoiceActiveUtterance === utt) {
        state.gpsVoiceActiveUtterance = null;
        setCarPlayVoiceDuck(false);
      }
    };
    utt.onend = finish;
    utt.onerror = finish;
    window.speechSynthesis.speak(utt);
  } catch {
    setCarPlayVoiceDuck(false);
  }
}

async function playGpsNeuralClips(pack, clipKeys, fallbackText, vol, gen) {
  const ctx = getAlertAudioCtx();
  if (!ctx) {
    speakGpsSystem(fallbackText, vol, pack !== "male", gen);
    return;
  }
  try {
    if (ctx.state === "suspended") await ctx.resume();
    const buffers = await Promise.all(clipKeys.map((k) => fetchDecodedGpsClip(ctx, pack, k)));
    if (gen !== state.gpsVoicePlayGen) return;

    stopNeuralGpsSources();
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, Math.min(1.15, vol * 1.12));
    gain.connect(ctx.destination);

    let t = ctx.currentTime + 0.025;
    const sources = [];
    for (let i = 0; i < buffers.length; i++) {
      const buf = buffers[i];
      const key = clipKeys[i];
      const nextKey = clipKeys[i + 1] || "";
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(gain);
      src.start(t);
      sources.push(src);
      let gap = 0.04;
      if (key.startsWith("d_")) gap = 0.03;
      else if (key === "c_then") gap = 0.022;
      else if (nextKey === "c_then") gap = 0.075;
      t += buf.duration + gap;
    }
    state.gpsVoiceSources = sources;
    setCarPlayVoiceDuck(true);

    const totalMs = Math.max(800, Math.round((t - ctx.currentTime) * 1000) + 350);
    state.gpsVoiceDuckTimer = setTimeout(() => {
      state.gpsVoiceDuckTimer = null;
      if (state.gpsVoicePlayGen === gen) {
        stopNeuralGpsSources();
        setCarPlayVoiceDuck(false);
      }
    }, totalMs);

    const lastSrc = sources[sources.length - 1];
    if (lastSrc) {
      lastSrc.onended = () => {
        if (state.gpsVoicePlayGen === gen) {
          state.gpsVoiceSources = [];
          setCarPlayVoiceDuck(false);
        }
      };
    }
  } catch {
    if (gen === state.gpsVoicePlayGen) {
      speakGpsSystem(fallbackText, vol, pack !== "male", gen);
    }
  }
}

function speakGps(text, opts = {}) {
  const msg = String(text || "").trim();
  const clips = Array.isArray(opts.clips) ? opts.clips.filter(Boolean) : [];
  if (!msg && !clips.length) return;

  const forcePreview = Boolean(opts.forcePreview);
  if (!forcePreview) {
    if (state.overlayCfg.gps_voice === false) return;
    if (isShell && state.overlayGameActive === false) return;
    if (isOnActiveNordschleifeLap()) return;
    const stCode = Number(state.telemetry?.status_code ?? 2);
    if (state.telemetry?.connected && stCode !== 2 && stCode !== 3) return;
  }
  const vol = Math.max(0, Math.min(1, Number(state.overlayCfg.gps_voice_volume ?? 0.85)));
  if (vol <= 0.01) return;

  const nowMs = performance.now();
  if (!forcePreview && !opts.urgent && nowMs - state.gpsVoiceLastSpeakMs < 1400) return;
  state.gpsVoiceLastSpeakMs = nowMs;

  const choice = normalizeGpsVoiceChoice(opts.voiceNameOverride || state.overlayCfg.gps_voice_name);
  const gen = ++state.gpsVoicePlayGen;
  stopNeuralGpsSources();
  state.gpsVoiceActiveUtterance = null;
  try {
    window.speechSynthesis?.cancel?.();
  } catch {
    // ignore
  }

  if ((choice === "female" || choice === "male") && clips.length) {
    playGpsNeuralClips(choice, clips, msg, vol, gen);
  } else {
    speakGpsSystem(msg, vol, choice !== "system_male" && choice !== "male", gen);
  }
}

/** Spoken imperial distances: [from this many metres, clip, words]. */
const IMPERIAL_SPOKEN = [
  [4000, "d_3mi", "3 miles"],
  [2800, "d_2mi", "2 miles"],
  [2000, "d_1_5mi", "one and a half miles"],
  [1400, "d_1mi", "1 mile"],
  [1000, "d_three_quarter_mi", "three quarters of a mile"],
  [705, "d_half_mi", "half a mile"],
  [505, "d_2000ft", "2000 feet"],
  [353, "d_quarter_mi", "a quarter mile"],
  [274, "d_1000ft", "1000 feet"],
  [198, "d_800ft", "800 feet"],
  [122, "d_500ft", "500 feet"],
  [0, "d_300ft", "300 feet"],
];

function pickImperialSpoken(m) {
  return IMPERIAL_SPOKEN.find(([from]) => m >= from);
}

function pickDistanceClip(meters) {
  const m = Math.max(0, Number(meters) || 0);
  if (isImperial()) return pickImperialSpoken(m)[1];
  if (m >= 2500) return "d_3km";
  if (m >= 1750) return "d_2km";
  if (m >= 1250) return "d_1_5km";
  if (m >= 900) return "d_1km";
  if (m >= 750) return "d_800m";
  if (m >= 650) return "d_700m";
  if (m >= 550) return "d_600m";
  if (m >= 450) return "d_500m";
  if (m >= 375) return "d_400m";
  if (m >= 325) return "d_350m";
  if (m >= 275) return "d_300m";
  if (m >= 225) return "d_250m";
  if (m >= 175) return "d_200m";
  if (m >= 125) return "d_150m";
  return "d_100m";
}

function maneuverTailClip(m) {
  if (!m) return null;
  if (m.type === "roundabout") {
    const n = Math.max(1, Math.min(6, Number(m.exit_num) || 1));
    return `rb_${n}`;
  }
  const map = {
    turn_right: "m_turn_right",
    turn_left: "m_turn_left",
    keep_right: "m_keep_right",
    keep_left: "m_keep_left",
    sharp_right: "m_sharp_right",
    sharp_left: "m_sharp_left",
    uturn: "m_uturn",
  };
  return map[m.type] || null;
}

function maneuverNearClip(m, distM) {
  if (!m) return null;
  if (m.type === "roundabout") {
    const n = Math.max(1, Math.min(6, Number(m.exit_num) || 1));
    return `rb_${n}`;
  }
  const immediate = Number(distM) <= 45;
  if (m.type === "turn_right") return immediate ? "n_turn_right" : "n_turn_right_ahead";
  if (m.type === "turn_left") return immediate ? "n_turn_left" : "n_turn_left_ahead";
  if (m.type === "keep_right") return "n_keep_right_ahead";
  if (m.type === "keep_left") return "n_keep_left_ahead";
  if (m.type === "sharp_right") return "n_sharp_right_ahead";
  if (m.type === "sharp_left") return "n_sharp_left_ahead";
  if (m.type === "uturn") return "n_uturn_ahead";
  return null;
}

function resetGpsVoiceForRoute(wp) {
  const key = wp
    ? `${wp.jobKey || "wp"}:${Math.round(Number(wp.x || 0) / 10)}:${Math.round(Number(wp.z || 0) / 10)}`
    : "";
  state.gpsVoiceRouteKey = key;
  state.gpsVoiceSpokenFar = new Set();
  state.gpsVoiceSpokenNear = new Set();
  state.gpsVoiceStartAnnounced = false;
  state.gpsVoiceApproachAnnounced = false;
  state.gpsVoiceLastUturnMs = 0;
  state.gpsVoiceNextNav = null;
}

function maneuverSpatialKey(m) {
  return `${Math.round(Number(m.x || 0) / 40)}_${Math.round(Number(m.z || 0) / 40)}_${m.type || "turn"}`;
}

function formatSpokenDist(meters) {
  const m = Math.max(0, Number(meters) || 0);
  if (isImperial()) return pickImperialSpoken(m)[2];
  if (m >= 1000) {
    const km = Math.round(m / 100) / 10;
    if (km === 1) return "1 kilometer";
    return Number.isInteger(km) ? `${km} kilometers` : `${km.toFixed(1)} kilometers`;
  }
  if (m >= 225) {
    const r = Math.round(m / 50) * 50;
    return `${r} meters`;
  }
  if (m >= 125) return "150 meters";
  return "100 meters";
}

function capitalizeSpeech(phrase) {
  const s = String(phrase || "").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
}

function getNavTurnSvg(type, exitNum = null) {
  const t = String(type || "straight");
  if (t === "turn_right") {
    return '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 23V13a4 4 0 0 1 4-4h8"/><polyline points="16 4 21 9 16 14"/></svg>';
  }
  if (t === "turn_left") {
    return '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 23V13a4 4 0 0 0-4-4H7"/><polyline points="12 4 7 9 12 14"/></svg>';
  }
  if (t === "keep_right") {
    return '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M11 23V14l-4-6" opacity="0.35"/><path d="M11 23V15l8-8"/><polyline points="13 7 19 7 19 13"/></svg>';
  }
  if (t === "keep_left") {
    return '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M17 23V14l4-6" opacity="0.35"/><path d="M17 23V15L9 7"/><polyline points="15 7 9 7 9 13"/></svg>';
  }
  if (t === "sharp_right") {
    return '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 23V10l12 9"/><polyline points="20 13 20 19 14 19"/></svg>';
  }
  if (t === "sharp_left") {
    return '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 23V10L8 19"/><polyline points="8 13 8 19 14 19"/></svg>';
  }
  if (t === "uturn") {
    return '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"><path d="M19 23V11a5 5 0 0 0-10 0v9"/><polyline points="5 16 9 20 13 16"/></svg>';
  }
  if (t === "roundabout") {
    const n = Number(exitNum) || "";
    const txt = n
      ? `<text x="14" y="16.2" text-anchor="middle" fill="currentColor" stroke="none" font-size="9" font-weight="800" font-family="Segoe UI, sans-serif">${n}</text>`
      : "";
    return `<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="14" cy="13" r="6.2" opacity="0.4"/><path d="M14 24v-4.8"/><path d="M19.8 10.6A6.2 6.2 0 1 0 14 19.2"/><polyline points="16.5 5.5 21 5.5 21 10"/>${txt}</svg>`;
  }
  if (t === "arrive") {
    return '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M14 23s6.5-6.2 6.5-11.2a6.5 6.5 0 1 0-13 0C7.5 16.8 14 23 14 23z"/><circle cx="14" cy="11.8" r="2.3" fill="currentColor"/></svg>';
  }
  if (t === "flag") {
    return '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 23V5"/><path d="M6 6h15l-3.2 4.8L21 15.6H6"/></svg>';
  }
  return '<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><line x1="14" y1="23" x2="14" y2="6"/><polyline points="8 12 14 6 20 12"/></svg>';
}

function updateGpsVoiceBtn() {
  const btn = document.getElementById("pm-voice-btn");
  if (!btn) return;
  const on = state.overlayCfg.gps_voice !== false;
  document.getElementById("pm-voice-svg-on")?.classList.toggle("hidden", !on);
  document.getElementById("pm-voice-svg-off")?.classList.toggle("hidden", on);
  btn.classList.toggle("muted", !on);
  btn.title = on ? "GPS Voice ON — tap to mute" : "GPS Voice Muted — tap to enable";
}

function updateGpsNavBanner() {
  const hdr = document.getElementById("pm-nav-header");
  const banner = document.getElementById("pm-nav-banner");
  if (!hdr) return;

  const activeMission = state.contracts?.active;
  const clLive = state.contractLive;
  const nordLive = state.nordschleife?.live;
  const tm = isActiveTrackMission();
  const onTaxiLap = tm.onTaxiLap && !state.waypoint;

  if (!state.waypoint && tm.any && !state.placesOpen) {
    hdr.classList.remove("hidden", "has-then");
    banner?.classList.add("track-lap");
    document.getElementById("pm-nav-then")?.classList.add("hidden");
    const gEl = document.getElementById("pm-nb-glyph");
    const dEl = document.getElementById("pm-nb-dist");
    const tEl = document.getElementById("pm-nb-text");
    const sEl = document.getElementById("pm-nb-sub");
    const secName = clLive?.current_section || nordLive?.current_section || "Nordschleife";
    const isArmed = onTaxiLap
      ? Boolean(clLive?.lap_armed || nordLive?.armed || nordLive?.active)
      : Boolean(nordLive?.armed || nordLive?.active);
    const lic = state.nordschleife?.license || {};
    const reqLaps = Math.max(1, Number(lic.required_laps || 3));
    const curExamLap = Math.min(reqLaps, Number(lic.valid_laps || 0) + 1);
    const aq = state.messages?.active_quest;
    if (gEl) gEl.innerHTML = getNavTurnSvg("flag");
    if (dEl) dEl.textContent = isArmed ? secName : "Touristenfahrten";
    if (tEl) {
      tEl.textContent = onTaxiLap
        ? activeMission.passenger_name || "NurbTaxi"
        : aq && aq.kind === "btg_lap"
        ? aq.title || "BTG Quest"
        : nordLive?.exam_session_active || nordLive?.is_exam
        ? `Exam ${curExamLap}/${reqLaps}`
        : "BTG Lap";
    }
    if (sEl) {
      sEl.textContent = isArmed
        ? "Gantry finish · Döttinger Höhe"
        : "Cross Antoniusbuche Bridge to start timing";
    }
    updateGpsVoiceBtn();
    return;
  }

  banner?.classList.remove("track-lap");
  const nav = state.gpsVoiceNextNav;
  const show = Boolean(state.waypoint && nav && !state.placesOpen);
  hdr.classList.toggle("hidden", !show);
  if (!show) return;
  const gEl = document.getElementById("pm-nb-glyph");
  const dEl = document.getElementById("pm-nb-dist");
  const tEl = document.getElementById("pm-nb-text");
  const sEl = document.getElementById("pm-nb-sub");
  if (gEl) gEl.innerHTML = getNavTurnSvg(nav.type, nav.exitNum);
  if (dEl) dEl.textContent = nav.distText || "--";
  if (tEl) tEl.textContent = nav.primary || "Continue straight";
  if (sEl) sEl.textContent = nav.secondary || "";

  const thenEl = document.getElementById("pm-nav-then");
  const thenIc = document.getElementById("pm-nb-then-icon");
  const thenTx = document.getElementById("pm-nb-then-text");
  const hasThen = Boolean(nav.thenType && nav.thenText);
  hdr.classList.toggle("has-then", hasThen);
  if (thenEl) thenEl.classList.toggle("hidden", !hasThen);
  if (hasThen) {
    if (thenIc) thenIc.innerHTML = getNavTurnSvg(nav.thenType, nav.thenExitNum);
    if (thenTx) thenTx.textContent = nav.thenText;
  }
  updateGpsVoiceBtn();
}

function evaluateGpsVoice(car, opts = {}) {
  const wp = state.waypoint;
  if (!wp || !car) {
    state.gpsVoiceNextNav = null;
    updateGpsNavBanner();
    return;
  }

  const pts = state.routePoints;
  const remainingM = Math.max(0, Number(state.routeRemainingM) || Math.hypot(wp.x - car.x, wp.z - car.z));
  const speedMs = Math.max(0, Number(car.speed_kmh || 0)) / 3.6;
  const nowMs = performance.now();

  if (state.routeMode !== "road" || !Array.isArray(pts) || pts.length < 2) {
    state.gpsVoiceNextNav = {
      type: "straight",
      exitNum: null,
      distText: formatDist(remainingM),
      primary: `toward ${wp.name || "Destination"}`,
      secondary: "Direct bearing",
      thenType: null,
      thenExitNum: null,
      thenText: "",
    };
    updateGpsNavBanner();
    return;
  }

  // Build cumulative distances along remaining purple route ribbon
  const cumD = [0];
  for (let i = 1; i < pts.length; i++) {
    cumD.push(cumD[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  const carProj = projectOntoPolyline(car.x, car.z, pts, cumD, 8);
  const carAlongM = carProj.alongM;

  // Project each maneuver onto the active ribbon and drop turns already passed (> 14 m behind)
  const ahead = [];
  const kept = [];
  for (const m of state.routeManeuvers) {
    const mp = projectOntoPolyline(m.x, m.z, pts, cumD, -1);
    const distAhead = mp.alongM - carAlongM;
    if (distAhead >= -14 && mp.perpDist <= 65) {
      kept.push(m);
      ahead.push({ m, distM: Math.max(0, distAhead), alongM: mp.alongM });
    }
  }
  state.routeManeuvers = kept;
  ahead.sort((a, b) => a.distM - b.distM);

  const next1 = ahead[0] || null;
  const next2 = ahead[1] || null;
  const chainGapM = next1 && next2 ? next2.alongM - next1.alongM : Infinity;
  const hasChained = Boolean(next1 && next2 && chainGapM <= 95);

  // Check live alignment with the initial route direction so an initial U-turn banner clears
  // automatically once the car turns around, and still displays cleanly even at 0 km/h or
  // when further turns exist downstream.
  let facingOppositeRoute = false;
  if (state.routeInitialUturn && Number.isFinite(car.heading)) {
    const fx = -Math.sin(car.heading);
    const fz = Math.cos(car.heading);
    let rdx = 0;
    let rdz = 0;
    const i0 = Math.min(pts.length - 2, Math.max(0, carProj.segIdx || 0));
    for (let k = i0 + 1; k < pts.length; k++) {
      const dx = pts[k][0] - pts[i0][0];
      const dz = pts[k][1] - pts[i0][1];
      const len = Math.hypot(dx, dz);
      if (len >= 18 || k === pts.length - 1) {
        if (len > 1) {
          rdx = dx / len;
          rdz = dz / len;
        }
        break;
      }
    }
    const dot = fx * rdx + fz * rdz;
    if (dot >= 0.15) {
      state.routeInitialUturn = false;
    } else if (dot < -0.35 && remainingM > 45) {
      facingOppositeRoute = true;
    }
  }

  // Update visual Turn-by-Turn card + attached "Then" pill on Maps screen
  if (facingOppositeRoute) {
    const showThen = Boolean(next1 && next1.distM <= 420);
    const thenLabel = showThen
      ? next1.m.type === "roundabout"
        ? next1.m.label.replace("Roundabout · ", "")
        : next1.m.label
      : "";
    state.gpsVoiceNextNav = {
      type: "uturn",
      exitNum: null,
      distText: "Now",
      primary: "Make a U-turn",
      secondary: `toward ${wp.name}`,
      thenType: showThen ? next1.m.type : null,
      thenExitNum: showThen ? next1.m.exit_num || null : null,
      thenText: thenLabel,
    };
  } else if (next1) {
    const showThen = Boolean(next2 && chainGapM <= 420);
    const primLabel =
      next1.m.type === "roundabout"
        ? `Take ${next1.m.label.replace("Roundabout · ", "")}`
        : next1.m.label || "Turn ahead";
    const thenLabel = showThen
      ? next2.m.type === "roundabout"
        ? next2.m.label.replace("Roundabout · ", "")
        : next2.m.label
      : "";
    state.gpsVoiceNextNav = {
      type: next1.m.type || "straight",
      exitNum: next1.m.exit_num || null,
      distText: formatDist(next1.distM),
      primary: primLabel,
      secondary: `toward ${wp.name}`,
      thenType: showThen ? next2.m.type : null,
      thenExitNum: showThen ? next2.m.exit_num || null : null,
      thenText: thenLabel,
    };
  } else {
    state.gpsVoiceNextNav = {
      type: "arrive",
      exitNum: null,
      distText: formatDist(remainingM),
      primary: wp.name || "Destination",
      secondary: remainingM <= 120 ? "Destination right ahead" : "Continue straight on road",
      thenType: null,
      thenExitNum: null,
      thenText: "",
    };
  }
  updateGpsNavBanner();

  // Speed-scaled prompt distances so high-speed B-roads warn earlier than 40 km/h villages
  const farMax = Math.max(360, Math.min(720, speedMs * 14.5));
  const nearMax = Math.max(60, Math.min(155, speedMs * 3.4));
  const arriveR = Math.max(28, Number(wp.radius_m) || 28);

  const buildChainClips = (baseClips) => {
    if (!hasChained || !next2) return baseClips;
    const c2 = maneuverTailClip(next2.m);
    return c2 ? [...baseClips, "c_then", c2] : baseClips;
  };

  // 1) Initial route start callout (fires once when the road route first arrives)
  if (!state.gpsVoiceStartAnnounced && opts.onRouteFetched) {
    state.gpsVoiceStartAnnounced = true;
    if (state.routeInitialUturn) {
      state.gpsVoiceLastUturnMs = nowMs;
      speakGps("Make a U-turn when safe.", { urgent: true, clips: ["s_uturn_safe"] });
      return;
    }
    if (next1) {
      const k1 = maneuverSpatialKey(next1.m);
      const chainTail = hasChained ? `, then ${next2.m.speech}` : "";
      if (next1.distM <= nearMax) {
        state.gpsVoiceSpokenFar.add(k1);
        state.gpsVoiceSpokenNear.add(k1);
        const c1 = maneuverNearClip(next1.m, next1.distM);
        speakGps(`${capitalizeSpeech(next1.m.speech)} ahead${chainTail}.`, {
          urgent: true,
          clips: buildChainClips(c1 ? [c1] : []),
        });
      } else if (next1.distM <= farMax) {
        state.gpsVoiceSpokenFar.add(k1);
        const c1 = maneuverTailClip(next1.m);
        speakGps(`In ${formatSpokenDist(next1.distM)}, ${next1.m.speech}${chainTail}.`, {
          urgent: true,
          clips: buildChainClips(c1 ? [pickDistanceClip(next1.distM), c1] : []),
        });
      } else {
        const c1 = maneuverTailClip(next1.m);
        speakGps(`In ${formatSpokenDist(next1.distM)}, ${next1.m.speech}.`, {
          urgent: false,
          clips: c1 ? [pickDistanceClip(next1.distM), c1] : ["c_continue"],
        });
      }
      return;
    }
    if (remainingM > arriveR + 25) {
      speakGps(`Continue straight for ${formatSpokenDist(remainingM)}.`, {
        urgent: false,
        clips: ["c_continue"],
      });
    }
    return;
  }

  // 2) Ongoing U-turn callout on recalculation if car is facing backwards
  if (state.routeInitialUturn && opts.onRouteFetched && opts.isRecalc && nowMs - state.gpsVoiceLastUturnMs >= 14000) {
    state.gpsVoiceLastUturnMs = nowMs;
    speakGps("Make a U-turn when safe.", { urgent: true, clips: ["s_uturn_safe"] });
    return;
  }

  // 3) Two-stage distance prompts for the next upcoming maneuver
  if (next1) {
    const k1 = maneuverSpatialKey(next1.m);
    const chainTail = hasChained ? `, then ${next2.m.speech}` : "";
    if (next1.distM <= nearMax && !state.gpsVoiceSpokenNear.has(k1)) {
      state.gpsVoiceSpokenFar.add(k1);
      state.gpsVoiceSpokenNear.add(k1);
      const c1 = maneuverNearClip(next1.m, next1.distM);
      const action =
        next1.m.type === "roundabout"
          ? `${capitalizeSpeech(next1.m.speech)}${chainTail}.`
          : `${capitalizeSpeech(next1.m.speech)} ${next1.distM <= 45 ? "now" : "ahead"}${chainTail}.`;
      speakGps(action, { urgent: true, clips: buildChainClips(c1 ? [c1] : []) });
      return;
    }
    if (next1.distM <= farMax && next1.distM > nearMax + 35 && !state.gpsVoiceSpokenFar.has(k1)) {
      state.gpsVoiceSpokenFar.add(k1);
      const c1 = maneuverTailClip(next1.m);
      speakGps(`In ${formatSpokenDist(next1.distM)}, ${next1.m.speech}${chainTail}.`, {
        urgent: false,
        clips: buildChainClips(c1 ? [pickDistanceClip(next1.distM), c1] : []),
      });
      return;
    }
  } else if (
    !state.gpsVoiceApproachAnnounced &&
    remainingM <= Math.max(95, speedMs * 3.2) &&
    remainingM > arriveR + 8
  ) {
    state.gpsVoiceApproachAnnounced = true;
    speakGps("Your destination is ahead.", { urgent: false, clips: ["s_dest_ahead"] });
  }
}

async function toggleGpsVoiceSetting(fromMapBanner = false) {
  const next = state.overlayCfg.gps_voice === false;
  state.overlayCfg.gps_voice = next;
  updateSettingsUI();
  if (!next) {
    cancelGpsVoice();
    showNotif("GPS Voice", "Muted", "🔇", 1700);
  } else {
    speakGps("GPS voice guidance enabled.", { forcePreview: true, clips: ["s_enabled"] });
    if (fromMapBanner) showNotif("GPS Voice", "Voice guidance ON", "🔊", 1700);
  }
  await apiReq("POST", "/api/config/overlay", { gps_voice: next }).catch(() => {});
}

document.getElementById("pm-voice-btn")?.addEventListener("click", (ev) => {
  ev.stopPropagation();
  toggleGpsVoiceSetting(true);
});

document.getElementById("set-gps-voice-btn")?.addEventListener("click", () => {
  toggleGpsVoiceSetting(false);
});

document.getElementById("set-gps-voice-style-btn")?.addEventListener("click", async () => {
  const cur = normalizeGpsVoiceChoice(state.overlayCfg.gps_voice_name);
  const idx = GPS_VOICE_CHOICES.indexOf(cur);
  const next = GPS_VOICE_CHOICES[(idx + 1) % GPS_VOICE_CHOICES.length];
  state.overlayCfg.gps_voice_name = next;
  updateSettingsUI();
  speakGps(isImperial() ? "In 500 feet, turn right." : "In 200 meters, turn right.", {
    forcePreview: true,
    voiceNameOverride: next,
    clips: [isImperial() ? "s_preview_us" : "s_preview"],
  });
  showNotif("GPS Voice", getGpsVoiceStyleLabel(), "🔊", 2000);
  await apiReq("POST", "/api/config/overlay", { gps_voice_name: next }).catch(() => {});
});

let gpsVolSaveTimer = null;
document.getElementById("set-gps-voice-vol-slider")?.addEventListener("input", (ev) => {
  const pct = Math.max(0, Math.min(100, Number(ev.target.value) || 0));
  const next = Math.round(pct) / 100;
  state.overlayCfg.gps_voice_volume = next;
  const valEl = document.getElementById("set-gps-voice-vol-val");
  if (valEl) valEl.textContent = `${pct}%`;
  if (gpsVolSaveTimer !== null) clearTimeout(gpsVolSaveTimer);
  gpsVolSaveTimer = setTimeout(() => {
    gpsVolSaveTimer = null;
    apiReq("POST", "/api/config/overlay", { gps_voice_volume: next }).catch(() => {});
  }, 150);
});
document.getElementById("set-gps-voice-vol-slider")?.addEventListener("change", (ev) => {
  const pct = Math.max(0, Math.min(100, Number(ev.target.value) || 0));
  const next = Math.round(pct) / 100;
  state.overlayCfg.gps_voice_volume = next;
  if (gpsVolSaveTimer !== null) {
    clearTimeout(gpsVolSaveTimer);
    gpsVolSaveTimer = null;
  }
  apiReq("POST", "/api/config/overlay", { gps_voice_volume: next }).catch(() => {});
  if (pct > 0) {
    speakGps(isImperial() ? "In 500 feet, turn right." : "In 200 meters, turn right.", {
      forcePreview: true,
      clips: [isImperial() ? "s_preview_us" : "s_preview"],
    });
  }
});

document.getElementById("set-peek-btn").addEventListener("click", async () => {
  showNotif("EifelOS Test Alert", "Pocket peek notification works!", "★", 3000);
  await apiReq("POST", "/api/phone/peek", {
    title: "Hans · Meuspath Garage",
    message: "Test alert — phone peek overlay works!",
    icon: "✉",
    force_pocket_demo: true,
  }).catch(() => {});
});

document.getElementById("set-seed-pois-btn").addEventListener("click", async () => {
  try {
    const res = await apiReq("POST", "/api/pois/seed-defaults");
    const added = Number(res.added || 0);
    showNotif(
      "ACE Starter POIs",
      added > 0 ? `Restored ${added} preset POI${added === 1 ? "" : "s"}.` : "All starter POIs already present.",
      "⌖"
    );
  } catch (err) {
    showNotif("Restore Failed", err.message, "!");
  }
});

document.getElementById("set-hide-btn").addEventListener("click", async () => {
  await apiReq("POST", "/api/phone/command", { command: "hide" }).catch(() => {});
});

function renderCareerResetModal() {
  const modal = document.getElementById("career-reset-modal");
  if (!modal) return;
  if (state.careerResetStep <= 0) {
    modal.classList.add("hidden");
    return;
  }
  const kicker = document.getElementById("crm-kicker");
  const title = document.getElementById("crm-title");
  const note = document.getElementById("crm-note");
  const btn = document.getElementById("crm-confirm-btn");
  if (state.careerResetStep === 1) {
    kicker.textContent = "STEP 1 OF 2 · CAREER RESET";
    title.textContent = "Reset Entire Career?";
    note.textContent =
      moneyText("This resets your balance to €5,000 and clears ledger activity, speeding tickets & points, active/past contracts, and owned garage cars. Your POIs, phone settings, and saved ACE PI ratings stay untouched.");
    btn.textContent = "Continue ›";
    btn.classList.remove("final");
    btn.disabled = false;
  } else {
    kicker.textContent = "STEP 2 OF 2 · FINAL CONFIRMATION";
    title.textContent = "This Cannot Be Undone";
    note.textContent =
      "Confirm permanent wipe of your current EifelRP career save. You will pick a new free Tier 1 starter car in Garage afterward.";
    btn.textContent = state.careerResetBusy ? "Resetting…" : "Wipe Career";
    btn.classList.add("final");
    btn.disabled = state.careerResetBusy;
  }
  modal.classList.remove("hidden");
}

function closeCareerResetModal() {
  if (state.careerResetBusy) return;
  state.careerResetStep = 0;
  renderCareerResetModal();
}

async function performFullCareerReset() {
  const res = await apiReq("POST", "/api/economy/reset");
  if (res.economy) {
    state.economy = res.economy;
    closeBankDetail();
    renderEconomy();
  }
  if (res.contracts) {
    state.contracts = res.contracts;
  }
  if (res.nordschleife) {
    mergeNordschleifeSnapshot(res.nordschleife);
    renderServiceModal();
  }
  state.contractLive = null;
  if (res.garage) {
    mergeGarageSnapshot(res.garage);
    state.garageTab = "owned";
    closeCarDetail();
    renderGarage();
  }
  if (res.messages) {
    state.messages = res.messages;
    state.selectedContactId = null;
    renderMessages();
  }
  syncJobWaypoint(false);
  renderContracts();
  renderMessages();
  updateMapBottomCard();
  updateDynamicIsland();
}

document.getElementById("set-reset-career-btn").addEventListener("click", () => {
  state.careerResetStep = 1;
  renderCareerResetModal();
});
document.getElementById("crm-cancel-btn").addEventListener("click", closeCareerResetModal);
document.getElementById("crm-confirm-btn").addEventListener("click", async () => {
  if (state.careerResetBusy) return;
  if (state.careerResetStep === 1) {
    state.careerResetStep = 2;
    renderCareerResetModal();
    return;
  }
  if (state.careerResetStep === 2) {
    state.careerResetBusy = true;
    renderCareerResetModal();
    try {
      await performFullCareerReset();
      state.careerResetBusy = false;
      state.careerResetStep = 0;
      renderCareerResetModal();
      openScreen("home");
      showNotif("Career Reset", "Fresh start ready — pick a starter in Garage.", "€", 3600);
    } catch (err) {
      state.careerResetBusy = false;
      renderCareerResetModal();
      showNotif("Reset Failed", err.message, "!", 3200, "warn");
    }
  }
});

// EifelBank controls
document.getElementById("bd-close-btn").addEventListener("click", closeBankDetail);
document.querySelectorAll(".btab[data-bank-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.bankTab = btn.dataset.bankTab;
    closeBankDetail();
    renderEconomy();
  });
});

document.querySelectorAll(".btab[data-jobs-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.jobsTab = btn.dataset.jobsTab;
    renderContracts();
  });
});

// Virtual Garage & Dealership controls
document.querySelectorAll(".btab[data-garage-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    clearGarageArm();
    state.garageTab = btn.dataset.garageTab;
    renderGarage();
  });
});

document.getElementById("gar-tier-bar").addEventListener("click", (ev) => {
  const pill = ev.target.closest(".gt-pill");
  if (!pill || !pill.dataset.garTier) return;
  clearGarageArm();
  state.garageTier = pill.dataset.garTier;
  renderGarage();
});

document.getElementById("gd-close-btn").addEventListener("click", closeCarDetail);
document.getElementById("gd-pi-edit-btn").addEventListener("click", () => {
  state.piEditorOpen = !state.piEditorOpen;
  renderCarDetail();
  if (state.piEditorOpen) {
    const inp = document.getElementById("gd-pi-input");
    const cid = state.selectedCarId;
    const item =
      (state.garage?.owned || []).find((c) => c.catalog_id === cid) ||
      (state.garage?.catalog || []).find((c) => c.id === cid);
    inp.value = item?.ace_pi != null ? String(item.ace_pi) : item?.pi != null ? String(item.pi) : "";
    inp.focus();
    inp.select();
  }
});
document.getElementById("gd-pi-save-btn").addEventListener("click", () => {
  const inp = document.getElementById("gd-pi-input");
  saveCarPi(state.selectedCarId, inp.value);
});
document.getElementById("gd-pi-clear-btn").addEventListener("click", () => {
  saveCarPi(state.selectedCarId, null);
});
document.getElementById("gd-pi-input").addEventListener("keydown", (ev) => {
  if (ev.key === "Enter") {
    ev.preventDefault();
    saveCarPi(state.selectedCarId, ev.target.value);
  } else if (ev.key === "Escape") {
    ev.preventDefault();
    state.piEditorOpen = false;
    renderCarDetail();
  }
});
document.getElementById("gar-current").addEventListener("click", () => {
  const cid = state.garage?.current?.catalog_id;
  if (cid) openCarDetail(cid);
});

document.getElementById("gar-lock-btn").addEventListener("click", async () => {
  const cur = state.garage?.config?.enforce_garage !== false;
  try {
    const res = await apiReq("POST", "/api/garage/config", { enforce_garage: !cur });
    if (res.garage) mergeGarageSnapshot(res.garage);
    renderGarage();
    renderContracts();
    updateMapBottomCard();
    showNotif(
      !cur ? "Garage Lock ON" : "Garage Lock OFF",
      !cur ? "Jobs require driving an owned vehicle." : "Free choice enabled — any ACE car can take jobs.",
      !cur ? "🔒" : "🔓",
      2600
    );
  } catch (err) {
    showNotif("Garage Setting Error", err.message, "!");
  }
});

document.getElementById("job-refresh-btn").addEventListener("click", async () => {
  const btn = document.getElementById("job-refresh-btn");
  btn.disabled = true;
  btn.textContent = "…";
  try {
    const res = await apiReq("POST", "/api/contracts/refresh");
    if (res.contracts) state.contracts = res.contracts;
    state.jobsTab = "offers";
    renderContracts();
  } catch (err) {
    showNotif("Refresh Failed", err.message, "!");
  } finally {
    btn.disabled = false;
    btn.textContent = "↻ New";
  }
});

document.getElementById("job-route-btn").addEventListener("click", () => {
  syncJobWaypoint(true);
  openScreen("maps");
  recenterMap();
});

// Passenger Rides (EifelRide) controls
document.querySelectorAll(".btab[data-rides-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.ridesTab = btn.dataset.ridesTab;
    renderRides();
  });
});

document.getElementById("ride-refresh-btn").addEventListener("click", async () => {
  const rem = Number(state.contracts?.ride_refresh_remaining_sec || 0);
  if (rem > 0 && (state.contracts?.ride_offers || []).length > 0) {
    showNotif("Cooldown Active", `New ride requests unlock in ${formatCooldownMMSS(rem)} in-game.`, "⏳", 2800);
    return;
  }
  state.rideRefreshBusy = true;
  updateRideRefreshButton();
  try {
    const res = await apiReq("POST", "/api/rides/refresh");
    if (res.contracts) state.contracts = res.contracts;
    state.ridesTab = "offers";
    renderRides();
  } catch (err) {
    showNotif("Refresh Locked", err.message, "⏳", 3000);
  } finally {
    state.rideRefreshBusy = false;
    updateRideRefreshButton();
  }
});

// NurbTaxi controls (Phase 4C)
document.querySelectorAll(".btab[data-taxi-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.taxiTab = btn.dataset.taxiTab;
    renderTaxi();
  });
});

document.getElementById("taxi-refresh-btn").addEventListener("click", async () => {
  const rem = Number(state.contracts?.taxi_refresh_remaining_sec || 0);
  if (rem > 0 && (state.contracts?.taxi_offers || []).length > 0) {
    showNotif("Cooldown Active", `New NurbTaxi clients unlock in ${formatCooldownMMSS(rem)} in-game.`, "⏳", 2800);
    return;
  }
  state.taxiRefreshBusy = true;
  updateTaxiRefreshButton();
  try {
    const res = await apiReq("POST", "/api/taxi/refresh");
    if (res.contracts) state.contracts = res.contracts;
    state.taxiTab = "offers";
    renderTaxi();
  } catch (err) {
    showNotif("Refresh Locked", err.message, "⏳", 3000);
  } finally {
    state.taxiRefreshBusy = false;
    updateTaxiRefreshButton();
  }
});

document.getElementById("txl-route-btn").addEventListener("click", navigateToTfEntrance);
document.getElementById("txe-end-btn").addEventListener("click", async () => {
  try {
    const res = await apiReq("POST", "/api/taxi/exam/end");
    if (res.nordschleife) mergeNordschleifeSnapshot(res.nordschleife);
    renderTaxi();
    renderServiceModal();
  } catch (err) {
    showNotif("Exam Error", err.message, "!");
  }
});

document.getElementById("taxi-route-btn").addEventListener("click", () => {
  syncJobWaypoint(true);
  openScreen("maps");
  recenterMap();
});

let taxiCancelArmed = false;
let taxiCancelTimer = null;
const elTaxiCancel = document.getElementById("taxi-cancel-btn");
elTaxiCancel.addEventListener("click", async () => {
  if (!taxiCancelArmed) {
    taxiCancelArmed = true;
    elTaxiCancel.textContent = "Confirm?";
    elTaxiCancel.classList.add("armed");
    clearTimeout(taxiCancelTimer);
    taxiCancelTimer = setTimeout(() => {
      taxiCancelArmed = false;
      elTaxiCancel.textContent = "Cancel";
      elTaxiCancel.classList.remove("armed");
    }, 3500);
    return;
  }
  taxiCancelArmed = false;
  clearTimeout(taxiCancelTimer);
  elTaxiCancel.textContent = "Cancel";
  elTaxiCancel.classList.remove("armed");
  try {
    const res = await apiReq("POST", "/api/contracts/cancel");
    if (res.contracts) state.contracts = res.contracts;
    state.contractLive = null;
    renderContracts();
    syncJobWaypoint(false);
    updateMapBottomCard();
    updateDynamicIsland();
  } catch (err) {
    showNotif("Cancel Failed", err.message, "!");
  }
});

document.getElementById("ride-route-btn").addEventListener("click", () => {
  syncJobWaypoint(true);
  openScreen("maps");
  recenterMap();
});

document.getElementById("msg-thread-back").addEventListener("click", closeMessageThread);
document.getElementById("quest-route-btn").addEventListener("click", () => {
  syncJobWaypoint(true);
  openScreen("maps");
  recenterMap();
});

let questCancelArmed = false;
let questCancelTimer = null;
const elQuestCancel = document.getElementById("quest-cancel-btn");
elQuestCancel.addEventListener("click", async () => {
  if (!questCancelArmed) {
    questCancelArmed = true;
    elQuestCancel.textContent = "Confirm?";
    elQuestCancel.classList.add("armed");
    clearTimeout(questCancelTimer);
    questCancelTimer = setTimeout(() => {
      questCancelArmed = false;
      elQuestCancel.textContent = "Cancel";
      elQuestCancel.classList.remove("armed");
    }, 3500);
    return;
  }
  questCancelArmed = false;
  clearTimeout(questCancelTimer);
  elQuestCancel.textContent = "Cancel";
  elQuestCancel.classList.remove("armed");
  try {
    const res = await apiReq("POST", "/api/quests/cancel");
    if (res.messages) state.messages = res.messages;
    renderContracts();
    renderMessages();
    syncJobWaypoint(false);
    updateMapBottomCard();
    updateDynamicIsland();
  } catch (err) {
    showNotif("Cancel Failed", err.message, "!");
  }
});

let rideCancelArmed = false;
let rideCancelTimer = null;
const elRideCancel = document.getElementById("ride-cancel-btn");
elRideCancel.addEventListener("click", async () => {
  if (!rideCancelArmed) {
    rideCancelArmed = true;
    elRideCancel.textContent = "Confirm?";
    elRideCancel.classList.add("armed");
    clearTimeout(rideCancelTimer);
    rideCancelTimer = setTimeout(() => {
      rideCancelArmed = false;
      elRideCancel.textContent = "Cancel";
      elRideCancel.classList.remove("armed");
    }, 3500);
    return;
  }
  rideCancelArmed = false;
  clearTimeout(rideCancelTimer);
  elRideCancel.textContent = "Cancel";
  elRideCancel.classList.remove("armed");
  try {
    const res = await apiReq("POST", "/api/contracts/cancel");
    if (res.contracts) state.contracts = res.contracts;
    state.contractLive = null;
    syncJobWaypoint(false);
    renderContracts();
    updateDynamicIsland();
  } catch (err) {
    showNotif("Cancel Failed", err.message, "!");
  }
});

let jobCancelArmed = false;
let jobCancelTimer = null;
const elJobCancel = document.getElementById("job-cancel-btn");
elJobCancel.addEventListener("click", async () => {
  if (!jobCancelArmed) {
    jobCancelArmed = true;
    elJobCancel.textContent = "Confirm?";
    elJobCancel.classList.add("armed");
    clearTimeout(jobCancelTimer);
    jobCancelTimer = setTimeout(() => {
      jobCancelArmed = false;
      elJobCancel.textContent = "Cancel";
      elJobCancel.classList.remove("armed");
    }, 3500);
    return;
  }
  jobCancelArmed = false;
  clearTimeout(jobCancelTimer);
  elJobCancel.textContent = "Cancel";
  elJobCancel.classList.remove("armed");
  try {
    const res = await apiReq("POST", "/api/contracts/cancel");
    if (res.contracts) state.contracts = res.contracts;
    state.contractLive = null;
    syncJobWaypoint(false);
    renderContracts();
    updateDynamicIsland();
  } catch (err) {
    showNotif("Cancel Failed", err.message, "!");
  }
});

document.getElementById("svc-btn-decline").addEventListener("click", () => respondServiceOffer(false));
document.getElementById("svc-btn-accept").addEventListener("click", () => respondServiceOffer(true));

// Keyboard support when viewed standalone in a desktop browser
if (!isShell) {
  window.addEventListener("keydown", (ev) => {
    if (ev.target && (ev.target.tagName === "INPUT" || ev.target.tagName === "TEXTAREA")) return;
    const map = {
      ArrowUp: "up",
      ArrowDown: "down",
      ArrowLeft: "left",
      ArrowRight: "right",
      Enter: "select",
      Backspace: "back",
      Escape: "back",
    };
    if (map[ev.key]) {
      state.mouseActive = false;
      ev.preventDefault();
      handlePhoneNav(map[ev.key]);
    }
  });
  window.addEventListener("mousemove", () => {
    if (!state.mouseActive) {
      state.mouseActive = true;
      renderFocus();
    }
  });
}

// --- Telemetry & POI Rendering ---
const formatDist = fmtDist;

function renderNearestPoiList() {
  if (state.placesOpen) renderPlacesList();
}

function updateDynamicIsland() {
  const island = document.getElementById("dynamic-island");
  const diText = document.getElementById("di-text");
  const t = state.telemetry;
  if (!island || !diText || !state.wsConnected || !t || !t.connected || !t.car) {
    island?.classList.remove("warn-amber", "warn-red", "fuel-hold", "repair-hold", "job-hold");
    return;
  }
  const pb = state.economyStatus?.pending_blitzer;
  if (t.status === "LIVE" && pb) {
    island.classList.remove("warn-amber", "fuel-hold", "repair-hold", "job-hold");
    island.classList.add("warn-red");
    diText.textContent = `⚠ ${speedValue(pb.speed_limit_kmh)} · ${Number(pb.remaining_sec || 0).toFixed(1)}s`;
    return;
  }
  const cl = state.contractLive;
  if (t.status === "LIVE" && cl?.vehicle_locked && cl?.in_zone) {
    island.classList.remove("warn-red", "fuel-hold", "repair-hold", "job-hold");
    island.classList.add("warn-amber");
    diText.textContent = "🔒 Owned car req.";
    return;
  }
  if (t.status === "LIVE" && cl?.in_zone && cl.dwell_sec > 0) {
    island.classList.remove("warn-amber", "warn-red", "fuel-hold", "repair-hold");
    island.classList.add("job-hold");
    const ico = cl.job_type === "taxi" ? "🏁" : cl.job_type === "passenger" ? "🧑" : "📦";
    diText.textContent = `${ico} ${cl.dwell_sec.toFixed(1)} / ${(cl.dwell_required_sec || 1.5).toFixed(1)}s`;
    return;
  }
  const nl = state.nordschleife?.live;
  const sectionName =
    cl?.stage === "on_lap"
      ? cl.current_section || nl?.current_section || ""
      : nl?.current_section || "";
  if (t.status === "LIVE" && cl?.job_type === "taxi" && cl.stage === "on_lap" && cl.lap_armed) {
    island.classList.remove("warn-amber", "warn-red", "fuel-hold", "repair-hold");
    island.classList.add("job-hold");
    diText.textContent = `🏁 ${sectionName || cl.stop_name || "Nordschleife"}`;
    return;
  }
  if (t.status === "LIVE" && sectionName && (nl?.on_track || nl?.armed || nl?.active)) {
    island.classList.remove("warn-amber", "warn-red", "fuel-hold", "repair-hold");
    island.classList.add("job-hold");
    diText.textContent = `🏁 ${sectionName}`;
    return;
  }
  const aq = state.messages?.active_quest;
  if (t.status === "LIVE" && aq && aq.kind !== "btg_lap") {
    island.classList.remove("warn-amber", "warn-red", "fuel-hold", "repair-hold");
    island.classList.add("job-hold");
    diText.textContent = `★ ${aq.target_name || aq.title}`;
    return;
  }
  const fp = state.economyStatus?.fuel_pump;
  if (t.status === "LIVE" && fp) {
    island.classList.remove("warn-amber", "warn-red", "repair-hold", "job-hold");
    island.classList.add("fuel-hold");
    diText.textContent = `⛽ +${fmtVolume(fp.liters)} · ${formatEur(fp.cost_eur, 2)}`;
    return;
  }
  const nb = state.economyStatus?.nearby_blitzer;
  if (t.status === "LIVE" && nb && !nb.on_cooldown) {
    island.classList.remove("fuel-hold", "repair-hold", "job-hold");
    island.classList.toggle("warn-red", Boolean(nb.over_limit));
    island.classList.toggle("warn-amber", !nb.over_limit);
    diText.textContent = `⚡ ${speedValue(nb.speed_limit_kmh)} · ${fmtDist(nb.distance_m).replace(" ", "")}`;
    return;
  }
  island.classList.remove("warn-amber", "warn-red", "fuel-hold", "repair-hold", "job-hold");
  const spd = fmtSpeed(t.car.speed_kmh);
  const isLive = t.status === "LIVE";
  diText.textContent = state.screen === "home" ? (isLive ? "ACE 0.10" : "PAUSED") : `${spd} · ${t.car.gear_label}`;
}

function applyTelemetry(t) {
  state.telemetry = t;
  const dot = document.getElementById("di-dot");
  const diText = document.getElementById("di-text");
  dot.classList.remove("live", "pause", "off");

  if (!state.wsConnected || !t || !t.connected || !t.car) {
    dot.classList.add("off");
    document.getElementById("dynamic-island")?.classList.remove("warn-amber", "warn-red");
    diText.textContent = state.wsConnected ? "Waiting" : "Offline";
    document.getElementById("hero-sub").textContent = "EIFEL · WAITING FOR ACE 0.10";
    return;
  }

  const car = t.car;
  const isLive = t.status === "LIVE";
  dot.classList.add(isLive ? "live" : "pause");

  const spd = speedValue(car.speed_kmh);
  updateDynamicIsland();

  const hhmm = t.clock?.formatted ? t.clock.formatted.slice(0, 5) : "--:--";
  document.getElementById("sb-clock").textContent = hhmm;
  document.getElementById("hero-clock").textContent = hhmm;
  document.getElementById("hero-sub").textContent = `${(t.game?.track || "Eifel").toUpperCase()} · ${t.status}`;

  const fuelPct = Math.max(0, Math.min(100, Math.round((car.fuel_pct || 0) * 100)));
  const batt = document.getElementById("sb-batt-fill");
  batt.style.width = `${fuelPct}%`;
  batt.style.background = fuelPct < 15 ? "var(--red)" : fuelPct < 30 ? "var(--amber)" : "var(--green)";

  const dmgArr = Array.isArray(car.car_damage) ? car.car_damage : [0, 0, 0, 0, 0];
  const totalDmg = Math.min(100, Math.round(dmgArr[4] || 0));
  const hbOn = (car.handbrake || 0) > 0.25;
  const model = t.driver?.car_model || "Unknown Car";

  // Home widget card
  document.getElementById("hc-model").textContent = model;
  document.getElementById("hc-hb").classList.toggle("hidden", !hbOn);
  document.getElementById("hc-speed").textContent = String(spd);
  document.getElementById("hc-gear").textContent = car.gear_label || "N";
  document.getElementById("hc-fuel").textContent = `Fuel ${fuelPct}%`;
  document.getElementById("hc-dmg").textContent = `Dmg ${totalDmg}%`;
  document.getElementById("hc-fuel-bar").style.width = `${fuelPct}%`;

  // Map screen readout & live GPS waypoint trimming
  updateNavigationProgress(car);
  updateMapBottomCard();
  if (state.messages?.active_quest && (state.screen === "home" || state.screen === "messages")) {
    renderContractLive();
    renderQuestLive();
  }
  if (state.inspectedPoi) renderInspectCard();

  // Vehicle screen readout
  if (state.screen === "vehicle") {
    document.getElementById("veh-mode").textContent = t.driver?.drive_mode || "--";
    document.getElementById("veh-name").textContent = model;
    document.getElementById("veh-speed").textContent = String(spd);
    document.getElementById("veh-gear").textContent = car.gear_label || "N";
    const maxRpm = car.max_rpm > 1000 ? car.max_rpm : 9500;
    document.getElementById("veh-rpm").textContent = `${(car.rpms || 0).toLocaleString()} rpm`;
    document.getElementById("veh-rpm-bar").style.width = `${Math.min(100, ((car.rpms || 0) / maxRpm) * 100)}%`;
    document.getElementById("veh-fuel").textContent = `${volumeValue(car.fuel)} / ${volumeValue(car.max_fuel, isImperial() ? 1 : 0)} ${volumeUnit()}`;
    document.getElementById("veh-fuel-bar").style.width = `${fuelPct}%`;
    document.getElementById("vf-ign").classList.toggle("on", Boolean(car.ignition_on));
    document.getElementById("vf-eng").classList.toggle("on", Boolean(car.engine_running));
    document.getElementById("vf-hb").classList.toggle("warn", hbOn);
    document.getElementById("veh-odo").textContent = fmtKm(car.distance_km);
    for (let i = 0; i < 5; i++) {
      const pct = Math.max(0, Math.min(100, Math.round(dmgArr[i] || 0)));
      document.getElementById(`dmg-${i}`).style.width = `${pct}%`;
      document.getElementById(`dmg-v${i}`).textContent = `${pct}%`;
    }
    document.getElementById("veh-coords").textContent = `X ${car.x.toFixed(1)} · Y ${fmtLength(car.y, isImperial() ? 0 : 1)} · Z ${car.z.toFixed(1)}`;
    renderVehicleRecord();
  }
}

async function fetchVectors() {
  try {
    const data = await apiReq("GET", "/api/map/vectors");
    vectorMap.loadPayload(data);
  } catch {}
}

function connectWS() {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(`${proto}//${location.host}/ws`);
  ws.addEventListener("open", () => {
    state.wsConnected = true;
  });
  ws.addEventListener("message", (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    switch (msg.type) {
      case "init":
        state.pois = msg.pois || [];
        if (msg.config?.pin_key) state.hotkeys.pin = msg.config.pin_key;
        if (msg.config?.map) {
          const norm = normalizeStyle(msg.config.map.style);
          mapLayer.setConfig({ ...msg.config.map, style: norm });
          state.mapStyle = norm;
        }
        if (msg.config?.overlay) {
          state.overlayCfg = { ...state.overlayCfg, ...msg.config.overlay };
          syncUnits();
          if (msg.config.overlay.phone_key) state.hotkeys.phone = msg.config.overlay.phone_key;
          if (msg.config.overlay.mouse_key) state.hotkeys.mouse = msg.config.overlay.mouse_key;
        }
        if (msg.economy) state.economy = msg.economy;
        if (msg.economy_status) state.economyStatus = msg.economy_status;
        if (msg.contracts) state.contracts = msg.contracts;
        state.contractLive = msg.contract_live || null;
        if (msg.nordschleife) mergeNordschleifeSnapshot(msg.nordschleife);
        if (msg.garage) mergeGarageSnapshot(msg.garage);
        if (msg.messages) state.messages = msg.messages;
        if (msg.carplay) applyCarPlaySnapshot(msg.carplay);
        renderNearestPoiList();
        renderEconomy();
        renderGarage();
        renderContracts();
        renderMessages();
        renderCarPlay();
        renderDriverProfile();
        renderServiceModal();
        updateSettingsUI();
        applyTelemetry(msg.telemetry);
        syncJobWaypoint(false);
        break;
      case "telemetry":
        applyTelemetry(msg.telemetry);
        break;
      case "poi_created":
        state.pois = [msg.poi, ...state.pois.filter((p) => p.id !== msg.poi.id)];
        renderNearestPoiList();
        showNotif("POI Pinned", `${msg.poi.name} [${msg.poi.category}]`, "⌖");
        break;
      case "poi_updated":
        state.pois = state.pois.map((p) => (p.id === msg.poi.id ? msg.poi : p));
        renderNearestPoiList();
        break;
      case "poi_deleted":
        state.pois = state.pois.filter((p) => p.id !== msg.id);
        renderNearestPoiList();
        break;
      case "pois_replaced":
        state.pois = msg.pois || [];
        renderNearestPoiList();
        break;
      case "economy_event":
        if (msg.economy) state.economy = msg.economy;
        renderEconomy();
        renderDriverProfile();
        if (msg.event) {
          const isBlitzer = msg.event.variant === "blitzer" || msg.event.kind === "blitzer";
          showNotif(
            msg.event.title || "EifelBank",
            msg.event.message || "",
            msg.event.icon || "€",
            isBlitzer ? 4200 : 3400,
            isBlitzer ? "blitzer" : "default"
          );
        }
        break;
      case "economy_updated":
        if (msg.economy) {
          state.economy = msg.economy;
          renderEconomy();
        }
        break;
      case "economy_status":
        if (msg.economy_status) {
          state.economyStatus = msg.economy_status;
          renderEconomyContext();
          updateDynamicIsland();
        }
        break;
      case "contracts_updated":
        if (msg.contracts) state.contracts = msg.contracts;
        if (msg.contract_live !== undefined) state.contractLive = msg.contract_live;
        renderContracts();
        syncJobWaypoint(false);
        break;
      case "rides_cooldown":
        if (state.contracts && msg.remaining_sec != null) {
          state.contracts.ride_refresh_remaining_sec = Math.max(0, Number(msg.remaining_sec) || 0);
          updateRideRefreshButton();
        }
        break;
      case "taxi_cooldown":
        if (state.contracts && msg.remaining_sec != null) {
          state.contracts.taxi_refresh_remaining_sec = Math.max(0, Number(msg.remaining_sec) || 0);
          updateTaxiRefreshButton();
        }
        break;
      case "nordschleife_updated":
        if (msg.nordschleife) {
          mergeNordschleifeSnapshot(msg.nordschleife);
          renderTaxi();
          renderDriverProfile();
          renderServiceModal();
          updateMapBottomCard();
          updateDynamicIsland();
        }
        break;
      case "nordschleife_live":
        if (msg.live) {
          state.nordschleife.live = msg.live;
          renderNordschleifeLive();
          renderServiceModal();
          if (state.contracts?.active?.job_type === "taxi" || state.messages?.active_quest?.kind === "btg_lap") {
            syncJobWaypoint(false);
          }
          updateMapBottomCard();
          updateDynamicIsland();
        }
        break;
      case "nordschleife_event":
        if (msg.economy) {
          state.economy = msg.economy;
          renderEconomy();
        }
        if (msg.nordschleife) mergeNordschleifeSnapshot(msg.nordschleife);
        renderTaxi();
        renderDriverProfile();
        renderServiceModal();
        updateMapBottomCard();
        updateDynamicIsland();
        if (msg.event) {
          const isTaxiLap = Boolean(state.contracts?.active?.job_type === "taxi" && state.contracts.active.stage === "on_lap");
          if (!(isTaxiLap && (msg.event.kind === "lap_completed" || msg.event.kind === "lap_invalidated"))) {
            showNotif(
              msg.event.title || "Nordschleife",
              msg.event.message || "",
              msg.event.icon || "🏁",
              msg.event.just_unlocked ? 5000 : 3400,
              msg.event.variant === "danger" ? "blitzer" : "default"
            );
          }
        }
        break;
      case "contract_live":
        state.contractLive = msg.contract_live || null;
        renderContractLive();
        if (state.contracts?.active?.job_type === "taxi") {
          syncJobWaypoint(false);
        }
        updateMapBottomCard();
        updateDynamicIsland();
        break;
      case "contract_event":
        if (msg.economy) {
          state.economy = msg.economy;
          renderEconomy();
        }
        if (msg.contracts) state.contracts = msg.contracts;
        state.contractLive = msg.contract_live || null;
        if (msg.garage) {
          mergeGarageSnapshot(msg.garage);
          renderGarage();
        }
        renderContracts();
        renderDriverProfile();
        syncJobWaypoint(msg.event?.kind === "contract_picked_up" || msg.event?.kind === "contract_lap_done");
        updateMapBottomCard();
        updateDynamicIsland();
        if (msg.event) {
          showNotif(
            msg.event.title || "Contracts",
            msg.event.message || "",
            msg.event.icon || "📦",
            msg.event.kind === "contract_completed" ? 4200 : 3200,
            msg.event.variant === "danger" ? "blitzer" : "default"
          );
        }
        break;
      case "garage_updated":
        if (msg.garage) {
          mergeGarageSnapshot(msg.garage);
          renderGarage();
          renderContracts();
          renderDriverProfile();
          updateMapBottomCard();
          updateDynamicIsland();
        }
        if (msg.event) {
          showNotif(
            msg.event.title || "Garage",
            msg.event.message || "",
            msg.event.icon || "🔑",
            3200
          );
        }
        break;
      case "garage_status":
        if (msg.current) {
          state.garage.current = { ...state.garage.current, ...msg.current };
          renderGarageCurrent();
          if (state.screen === "garage") renderGarage();
          renderContracts();
          updateMapBottomCard();
          updateDynamicIsland();
        }
        break;
      case "map_config_updated":
        if (msg.map) {
          const norm = normalizeStyle(msg.map.style);
          mapLayer.setConfig({ ...msg.map, style: norm });
          state.mapStyle = norm;
          updateSettingsUI();
        }
        break;
      case "map_vectors_ready":
        fetchVectors();
        break;
      case "overlay_state":
        if (typeof msg.mouse_active === "boolean") {
          state.mouseActive = msg.mouse_active;
          if (!msg.mouse_active) cancelMapDrag();
        }
        if (typeof msg.game_active === "boolean") {
          state.overlayGameActive = msg.game_active;
          syncCarPlayGameFocus();
        }
        if (msg.hotkeys) state.hotkeys = { ...state.hotkeys, ...msg.hotkeys };
        if (msg.overlay) state.overlayCfg = { ...state.overlayCfg, ...msg.overlay };
        syncUnits();
        updateSettingsUI();
        break;
      case "carplay_updated":
        if (msg.carplay) {
          applyCarPlaySnapshot(msg.carplay);
          renderCarPlay();
        }
        break;
      case "phone_nav":
        if (msg.action) handlePhoneNav(msg.action);
        break;
      case "sound_cue":
        if (msg.cue) playSpeedTrapCue(msg.cue);
        break;
      case "phone_notif":
        showNotif(
          msg.title || "EifelOS",
          msg.message || "",
          msg.icon || "★",
          msg.duration_ms || 3200,
          msg.variant || "default"
        );
        break;
      case "messages_updated":
        if (msg.messages) state.messages = msg.messages;
        renderMessages();
        if (Array.isArray(msg.new_events) && msg.new_events.length) {
          const lastEv = msg.new_events[msg.new_events.length - 1];
          const cid = lastEv?.message?.contact_id;
          if (state.screen === "messages" && cid && state.selectedContactId === cid) {
            markThreadRead(cid);
          } else if (lastEv?.message?.body) {
            showNotif(
              `Message · ${lastEv.contact?.name || "Inbox"}`,
              lastEv.message.body.slice(0, 96),
              "💬",
              3600
            );
          }
        }
        break;
      case "quest_event":
        if (msg.messages) state.messages = msg.messages;
        if (msg.economy) {
          state.economy = msg.economy;
          renderEconomy();
        }
        renderContracts();
        renderMessages();
        renderDriverProfile();
        syncJobWaypoint(msg.event?.type === "quest_accepted" || msg.event?.type === "quest_progress");
        updateMapBottomCard();
        updateDynamicIsland();
        if (msg.event) {
          const qt = msg.event.type;
          const qObj = msg.event.quest || {};
          if (qt === "quest_completed") {
            showNotif(
              "Quest Complete!",
              `${qObj.title || "Special Quest"} (+${formatEur(msg.event.payout_eur || 0, 0)})`,
              "€",
              4200
            );
          } else if (qt === "quest_failed") {
            showNotif(
              "Quest Failed",
              msg.event.reason || qObj.title || "",
              "!",
              3800,
              "blitzer"
            );
          } else if (qt === "quest_progress") {
            showNotif(
              "Checkpoint Reached",
              `${msg.event.reached_stop} -> ${msg.event.next_stop}`,
              "★",
              3000
            );
          } else if (qt === "quest_notice" && msg.event.message) {
            showNotif(qObj.title || "Special Quest", msg.event.message, "★", 3400);
          }
        }
        break;
    }
  });
  ws.addEventListener("close", () => {
    state.wsConnected = false;
    setTimeout(connectWS, 1500);
  });
  ws.addEventListener("error", () => ws.close());
}

// --- EifelOS FM Radio & GPS Local Station Discovery ---
const carplayAudio = document.getElementById("carplay-audio");
let carplayStallTimer = null;
let carplayVolSaveTimer = null;

function clearCarPlayStallTimer() {
  if (carplayStallTimer !== null) {
    clearTimeout(carplayStallTimer);
    carplayStallTimer = null;
  }
}

function getAllKnownCarPlayStations() {
  const cp = state.carplay;
  return [
    ...(cp.presets || []),
    ...(cp.favorites || []),
    ...(cp.nearby || []),
    ...(cp.searchResults || []),
  ];
}

function findCarPlayStationById(id) {
  if (!id) return null;
  return getAllKnownCarPlayStations().find((s) => s && s.id === id) || null;
}

function isCarPlayFavorite(st) {
  if (!st) return false;
  const favs = state.carplay.favorites || [];
  const u = String(st.stream_url || "").toLowerCase();
  return favs.some((f) => f.id === st.id || (u && String(f.stream_url || "").toLowerCase() === u));
}

function getActiveCarPlayList() {
  const cp = state.carplay;
  if (cp.tab === "nearby") return cp.nearby || [];
  if (cp.tab === "search") return cp.searchResults || [];
  if (cp.tab === "saved") return cp.favorites || [];
  return cp.presets || [];
}

function applyCarPlayVolume() {
  if (!carplayAudio) return;
  const cp = state.carplay;
  const vol = cp.muted ? 0 : Math.max(0, Math.min(1, Number(cp.config?.volume ?? 0.55)));
  const duck = state.gpsVoiceDucking ? 0.25 : 1.0;
  carplayAudio.volume = vol * duck;
}

function applyCarPlaySnapshot(snap) {
  if (!snap || typeof snap !== "object") return;
  const cp = state.carplay;
  if (Array.isArray(snap.presets)) cp.presets = snap.presets;
  if (Array.isArray(snap.favorites)) cp.favorites = snap.favorites;
  if (snap.config && typeof snap.config === "object") {
    cp.config = { ...cp.config, ...snap.config };
  }
  if (snap.gps && typeof snap.gps === "object") {
    cp.gps = { ...cp.gps, ...snap.gps };
  }
  if (!cp.current) {
    const saved = findCarPlayStationById(cp.config?.last_station_id);
    cp.current = saved || (cp.favorites && cp.favorites[0]) || (cp.presets && cp.presets[0]) || null;
  }
  applyCarPlayVolume();
  syncCarPlayGameFocus();
}

function stopCarPlayAudio(markPausedByGame) {
  clearCarPlayStallTimer();
  const cp = state.carplay;
  if (carplayAudio) {
    try {
      carplayAudio.pause();
      carplayAudio.removeAttribute("src");
      carplayAudio.load();
    } catch {}
  }
  if (markPausedByGame) {
    cp.pausedByGameFocus = true;
    cp.status = "auto_paused";
    cp.statusNote = "Paused while away from Eifel Free Roam";
  } else {
    cp.pausedByGameFocus = false;
    cp.userWantsPlay = false;
    cp.status = "paused";
    cp.statusNote = "";
  }
  renderCarPlay();
}

function startCarPlayStream(url, isFallback) {
  const cp = state.carplay;
  if (!carplayAudio || !url) return;
  clearCarPlayStallTimer();
  cp.status = "buffering";
  cp.statusNote = isFallback ? "Trying backup stream…" : "Tuning stream…";
  applyCarPlayVolume();
  try {
    carplayAudio.src = url;
    carplayAudio.load();
  } catch {
    cp.status = "error";
    cp.statusNote = "Invalid stream URL";
    cp.userWantsPlay = false;
    renderCarPlay();
    return;
  }
  renderCarPlay();

  carplayStallTimer = setTimeout(() => {
    carplayStallTimer = null;
    if (cp.status !== "buffering" || !cp.userWantsPlay || cp.pausedByGameFocus) return;
    if (!cp.triedFallback && cp.current?.fallback_url) {
      cp.triedFallback = true;
      startCarPlayStream(cp.current.fallback_url, true);
    } else {
      cp.status = "error";
      cp.statusNote = "Stream timed out — tap Play to retry";
      cp.userWantsPlay = false;
      renderCarPlay();
    }
  }, 8500);

  const playPromise = carplayAudio.play();
  if (playPromise && typeof playPromise.catch === "function") {
    playPromise.catch((err) => {
      if (!cp.userWantsPlay || cp.pausedByGameFocus) return;
      if (err && err.name === "NotAllowedError") {
        clearCarPlayStallTimer();
        cp.status = "paused";
        cp.userWantsPlay = false;
        cp.statusNote = `Press ${state.hotkeys.mouse} and tap Play once to unlock audio`;
        showNotif("FM Radio Audio", `Press ${state.hotkeys.mouse} and tap Play once to enable audio.`, "♫", 3400);
        renderCarPlay();
      } else if (!cp.triedFallback && cp.current?.fallback_url) {
        cp.triedFallback = true;
        startCarPlayStream(cp.current.fallback_url, true);
      } else {
        clearCarPlayStallTimer();
        cp.status = "error";
        cp.statusNote = "Unable to connect — try another station";
        cp.userWantsPlay = false;
        renderCarPlay();
      }
    });
  }
}

function tuneCarPlayStation(station, autoPlay = true) {
  if (!station || !station.stream_url) return;
  const cp = state.carplay;
  cp.current = { ...station };
  cp.triedFallback = false;
  cp.statusNote = "";
  cp.config.last_station_id = station.id;
  apiReq("POST", "/api/carplay/config", { last_station_id: station.id }).catch(() => {});

  if (autoPlay) {
    cp.userWantsPlay = true;
    cp.pausedByGameFocus = false;
    const gameOk = !isShell || state.overlayGameActive !== false;
    if (cp.config.auto_pause_outside_game && !gameOk) {
      stopCarPlayAudio(true);
      return;
    }
    startCarPlayStream(station.stream_url, false);
  } else {
    renderCarPlay();
  }
}

function toggleCarPlayPlayback() {
  const cp = state.carplay;
  if (cp.status === "playing" || cp.status === "buffering") {
    stopCarPlayAudio(false);
    return;
  }
  const target = cp.current || (cp.favorites && cp.favorites[0]) || (cp.presets && cp.presets[0]);
  if (!target) {
    showNotif("FM Radio", "No stations loaded yet.", "♫", 2400);
    return;
  }
  tuneCarPlayStation(target, true);
}

function stepCarPlayStation(delta) {
  const cp = state.carplay;
  let list = getActiveCarPlayList();
  if (!list.length) list = cp.presets || [];
  if (!list.length) return;
  const curId = cp.current?.id;
  let idx = list.findIndex((s) => s.id === curId);
  if (idx < 0) idx = delta > 0 ? 0 : list.length - 1;
  else idx = (idx + delta + list.length) % list.length;
  tuneCarPlayStation(list[idx], true);
}

function syncCarPlayGameFocus() {
  const cp = state.carplay;
  if (!isShell) return;
  const gameOk = state.overlayGameActive !== false;
  if (!gameOk) cancelGpsVoice();
  if (cp.config?.auto_pause_outside_game && !gameOk) {
    if (cp.userWantsPlay && !cp.pausedByGameFocus) {
      stopCarPlayAudio(true);
    }
  } else if (cp.pausedByGameFocus && cp.userWantsPlay && cp.current) {
    cp.pausedByGameFocus = false;
    startCarPlayStream(cp.current.stream_url, false);
  }
}

async function syncCarPlayNearby() {
  const cp = state.carplay;
  if (cp.nearbyLoading) return;
  cp.nearbyLoading = true;
  renderCarPlay();
  try {
    const res = await apiReq("GET", "/api/carplay/nearby?radius_km=65");
    cp.nearby = Array.isArray(res.stations) ? res.stations : [];
    cp.nearbyLoaded = true;
    const rad = Math.round(Number(res.radius_km || 65));
    const tag = res.live_gps ? "Near Car GPS" : "Near Nürburg";
    cp.nearbyMeta = res.error
      ? `Offline — ${cp.nearby.length} Eifel FM presets`
      : `${tag} (${rad} km) · ${cp.nearby.length} stations`;
    if (typeof res.lat === "number" && typeof res.lon === "number") {
      cp.gps = { lat: res.lat, lon: res.lon, live: Boolean(res.live_gps) };
    }
  } catch (err) {
    cp.nearbyMeta = err.message || "Nearby sync failed";
  } finally {
    cp.nearbyLoading = false;
    renderCarPlay();
  }
}

async function runCarPlaySearch(rawQuery) {
  const cp = state.carplay;
  const q = String(rawQuery || "").trim();
  cp.searchQuery = q;
  if (!q) {
    cp.searchResults = [];
    cp.searchPlace = null;
    cp.searchError = "";
    renderCarPlay();
    return;
  }
  cp.searchLoading = true;
  cp.searchError = "";
  renderCarPlay();
  try {
    const res = await apiReq("GET", `/api/carplay/search?q=${encodeURIComponent(q)}&geocode=1`);
    cp.searchResults = Array.isArray(res.stations) ? res.stations : [];
    cp.searchPlace = res.place || null;
    cp.searchError = res.error || "";
  } catch (err) {
    cp.searchResults = [];
    cp.searchPlace = null;
    cp.searchError = err.message || "Search failed";
  } finally {
    cp.searchLoading = false;
    renderCarPlay();
  }
}

async function toggleCarPlayFavorite(station) {
  if (!station || !station.stream_url) return;
  const fav = isCarPlayFavorite(station);
  try {
    if (fav) {
      const existing = (state.carplay.favorites || []).find(
        (f) => f.id === station.id || String(f.stream_url || "").toLowerCase() === String(station.stream_url || "").toLowerCase()
      );
      const delId = existing ? existing.id : station.id;
      const res = await apiReq("DELETE", `/api/carplay/favorites/${encodeURIComponent(delId)}`);
      if (res.carplay) applyCarPlaySnapshot(res.carplay);
      showNotif("FM Radio", `Removed ${station.name}`, "☆", 2200);
    } else {
      const res = await apiReq("POST", "/api/carplay/favorites", station);
      if (res.carplay) applyCarPlaySnapshot(res.carplay);
      showNotif("FM Radio Saved", `${station.name} added to Saved`, "★", 2200);
    }
    renderCarPlay();
  } catch (err) {
    showNotif("FM Radio", err.message || "Could not update favorite", "!", 2600, "warn");
  }
}

async function saveCustomCarPlayStation() {
  const nameIn = document.getElementById("cp-custom-name");
  const urlIn = document.getElementById("cp-custom-url");
  const name = String(nameIn?.value || "").trim();
  const url = String(urlIn?.value || "").trim();
  if (!name || (!url.startsWith("https://") && !url.startsWith("http://"))) {
    showNotif("Custom Stream", "Enter a station name and https:// stream URL.", "!", 2800, "warn");
    return;
  }
  try {
    const res = await apiReq("POST", "/api/carplay/favorites", {
      name,
      stream_url: url,
      freq: "WEB",
      city: "Custom",
      genre: "Custom Stream",
      accent: "#a855f7",
      source: "custom",
    });
    if (res.carplay) applyCarPlaySnapshot(res.carplay);
    if (nameIn) nameIn.value = "";
    if (urlIn) urlIn.value = "";
    state.carplay.customOpen = false;
    state.carplay.tab = "saved";
    if (res.station) tuneCarPlayStation(res.station, true);
    else renderCarPlay();
  } catch (err) {
    showNotif("Custom Stream", err.message || "Could not save stream", "!", 2800, "warn");
  }
}

function syncCarPlayVolumeControls() {
  const cp = state.carplay;
  const volPct = Math.round((cp.muted ? 0 : Number(cp.config?.volume ?? 0.55)) * 100);
  const icon = cp.muted || volPct === 0 ? "🔇" : volPct < 45 ? "🔉" : "🔊";
  for (const sid of ["cp-vol-slider", "cpm-vol-slider"]) {
    const sl = document.getElementById(sid);
    if (sl && document.activeElement !== sl) sl.value = String(volPct);
  }
  for (const pid of ["cp-vol-pct", "cpm-vol-pct"]) {
    const el = document.getElementById(pid);
    if (el) el.textContent = `${volPct}%`;
  }
  for (const mid of ["cp-mute-btn", "cpm-mute-btn"]) {
    const btn = document.getElementById(mid);
    if (btn) btn.textContent = icon;
  }
}

function setCarPlayVolumeFromPct(rawPct) {
  const pct = Math.max(0, Math.min(100, Number(rawPct) || 0));
  const vol = Math.round(pct) / 100;
  state.carplay.muted = pct === 0;
  state.carplay.config.volume = vol;
  applyCarPlayVolume();
  syncCarPlayVolumeControls();
  if (carplayVolSaveTimer !== null) clearTimeout(carplayVolSaveTimer);
  carplayVolSaveTimer = setTimeout(() => {
    carplayVolSaveTimer = null;
    apiReq("POST", "/api/carplay/config", { volume: vol }).catch(() => {});
  }, 260);
}

function toggleCarPlayMute() {
  state.carplay.muted = !state.carplay.muted;
  if (!state.carplay.muted && Number(state.carplay.config?.volume ?? 0) <= 0) {
    state.carplay.config.volume = 0.5;
    apiReq("POST", "/api/carplay/config", { volume: 0.5 }).catch(() => {});
  }
  applyCarPlayVolume();
  syncCarPlayVolumeControls();
}

function renderCarPlay() {
  const cp = state.carplay;
  const st = cp.current || (cp.presets && cp.presets[0]) || null;
  const isPlaying = cp.status === "playing";
  const isBuf = cp.status === "buffering";
  const isAutoPaused = cp.status === "auto_paused";
  const isErr = cp.status === "error";

  // 1. Home Screen Mini Player Bar
  const miniBar = document.getElementById("home-carplay-bar");
  const cpmTitle = document.getElementById("cpm-title");
  const cpmSub = document.getElementById("cpm-sub");
  const cpmPlay = document.getElementById("cpm-play-btn");
  if (miniBar) miniBar.classList.toggle("playing", isPlaying);
  if (cpmTitle) cpmTitle.textContent = st ? st.name : "FM Radio";
  if (cpmSub) {
    if (isPlaying) {
      const freqPart = st?.freq ? `${st.freq} · ` : "";
      cpmSub.textContent = `${freqPart}${st?.city || st?.genre || "LIVE"}`;
    } else if (isBuf) {
      cpmSub.textContent = "Tuning live stream…";
    } else if (isAutoPaused) {
      cpmSub.textContent = "Auto-paused off-game";
    } else if (isErr) {
      cpmSub.textContent = cp.statusNote || "Signal lost · Tap to retry";
    } else {
      cpmSub.textContent = st ? `${st.freq || "FM"} · Tap ▶ to listen` : "Eifel FM · Local GPS Sync";
    }
  }
  if (cpmPlay) cpmPlay.textContent = isPlaying || isBuf ? "⏸" : "▶";

  // 2. CarPlay Screen Header & Now Playing Card
  const pill = document.getElementById("cp-status-pill");
  if (pill) {
    pill.classList.remove("live", "buffering", "error");
    if (isPlaying) {
      pill.textContent = "ON AIR";
      pill.classList.add("live");
    } else if (isBuf) {
      pill.textContent = "TUNING";
      pill.classList.add("buffering");
    } else if (isAutoPaused) {
      pill.textContent = "AUTO-PAUSE";
      pill.classList.add("buffering");
    } else if (isErr) {
      pill.textContent = "NO SIGNAL";
      pill.classList.add("error");
    } else {
      pill.textContent = cp.status === "paused" ? "PAUSED" : "STANDBY";
    }
  }

  const nowCard = document.getElementById("cp-now-card");
  if (nowCard) {
    nowCard.classList.toggle("playing", isPlaying);
    const accent = st?.accent || "#0ea5e9";
    nowCard.style.setProperty("--cp-glow", `${accent}44`);
  }
  const freqEl = document.getElementById("cp-freq-badge");
  const locEl = document.getElementById("cp-loc-badge");
  const favBtn = document.getElementById("cp-fav-btn");
  const nameEl = document.getElementById("cp-now-name");
  const subEl = document.getElementById("cp-now-sub");
  const playBtn = document.getElementById("cp-play-btn");
  if (freqEl) freqEl.textContent = st?.freq || "FM";
  if (locEl) {
    const locParts = [];
    if (st?.city) locParts.push(st.city);
    if (typeof st?.distance_km === "number") locParts.push(fmtKm(st.distance_km, 0));
    locEl.textContent = locParts.join(" · ") || "Eifel";
  }
  if (favBtn) {
    const saved = isCarPlayFavorite(st);
    favBtn.textContent = saved ? "★" : "☆";
    favBtn.classList.toggle("saved", saved);
  }
  if (nameEl) nameEl.textContent = st ? st.name : "Select a Station";
  if (subEl) {
    subEl.textContent = cp.statusNote
      ? cp.statusNote
      : st
      ? `${st.genre || "Live Radio"}${isPlaying ? " · Streaming live" : " · Ready to tune"}`
      : "Pick Eifel FM, Nearby GPS, or Search";
  }
  if (playBtn) playBtn.textContent = isPlaying || isBuf ? "⏸" : "▶";

  syncCarPlayVolumeControls();

  const apBtn = document.getElementById("cp-autopause-btn");
  if (apBtn) {
    const on = Boolean(cp.config?.auto_pause_outside_game);
    apBtn.textContent = `Auto-Pause: ${on ? "ON" : "OFF"}`;
    apBtn.classList.toggle("on", on);
  }
  const gpsChip = document.getElementById("cp-gps-chip");
  if (gpsChip) {
    gpsChip.textContent = cp.gps?.live
      ? `GPS · ${Number(cp.gps.lat).toFixed(3)}N, ${Number(cp.gps.lon).toFixed(3)}E`
      : "GPS · Nürburg (Eifel)";
  }

  // 3. Tabs & Contextual Sub-Bars
  document.querySelectorAll(".cp-tab").forEach((b) => {
    b.classList.toggle("active", b.dataset.cpTab === cp.tab);
  });
  const nearBar = document.getElementById("cp-nearby-bar");
  const nearInfo = document.getElementById("cp-nearby-info");
  const nearBtn = document.getElementById("cp-nearby-sync-btn");
  if (nearBar) nearBar.classList.toggle("hidden", cp.tab !== "nearby");
  if (nearInfo) nearInfo.textContent = cp.nearbyLoading ? "Scanning nearby transmitters…" : unitText(cp.nearbyMeta) || "Tap Sync GPS for local stations";
  if (nearBtn) nearBtn.disabled = cp.nearbyLoading;

  const searchBar = document.getElementById("cp-search-bar");
  const searchHint = document.getElementById("cp-search-hint");
  const customForm = document.getElementById("cp-custom-form");
  if (searchBar) searchBar.classList.toggle("hidden", cp.tab !== "search");
  if (customForm) customForm.classList.toggle("hidden", !cp.customOpen);
  if (searchHint) {
    if (cp.searchLoading) searchHint.textContent = `Searching "${cp.searchQuery}"…`;
    else if (cp.searchError) searchHint.textContent = cp.searchError;
    else if (cp.searchPlace) searchHint.textContent = `Local GPS match: ${cp.searchPlace.label}${cp.searchPlace.country_code ? `, ${cp.searchPlace.country_code}` : ""}`;
    else searchHint.textContent = "Try your city, ZIP, or a genre (e.g. Austin, Köln, Rock)";
  }

  // 4. Station List
  const listEl = document.getElementById("cp-station-list");
  if (!listEl) return;
  listEl.innerHTML = "";
  const items = getActiveCarPlayList();
  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "mini-empty";
    if (cp.tab === "nearby") {
      empty.textContent = cp.nearbyLoading ? "Scanning live radio towers near your car…" : "Tap Sync GPS to discover stations around your position.";
    } else if (cp.tab === "search") {
      empty.textContent = cp.searchLoading
        ? "Searching global & local stations…"
        : cp.searchQuery
        ? `No playable HTTPS streams matched "${cp.searchQuery}". Try another city or genre.`
        : "Enter your city, ZIP code, station name, or genre above.";
    } else if (cp.tab === "saved") {
      empty.textContent = "Tap ☆ on any station to save it here for quick tuning.";
    } else {
      empty.textContent = "Loading Eifel FM stations…";
    }
    listEl.appendChild(empty);
    return;
  }

  for (const item of items) {
    const active = Boolean(cp.current && cp.current.id === item.id);
    const saved = isCarPlayFavorite(item);
    const row = document.createElement("div");
    row.className = `cp-st-row${active ? " active" : ""}`;

    const mainBtn = document.createElement("button");
    mainBtn.className = "cp-st-main nav-item";
    const freq = document.createElement("span");
    freq.className = "cp-st-freq";
    freq.style.setProperty("--st-accent", item.accent || "#38bdf8");
    freq.textContent = item.freq || "FM";

    const body = document.createElement("div");
    body.className = "cp-st-body";
    const nm = document.createElement("div");
    nm.className = "cp-st-name";
    nm.textContent = active && isPlaying ? `♫ ${item.name}` : item.name;
    const sub = document.createElement("div");
    sub.className = "cp-st-sub";
    const meta = [];
    if (typeof item.distance_km === "number") meta.push(fmtKm(item.distance_km, 0));
    if (item.city) meta.push(item.city);
    if (item.genre) meta.push(item.genre);
    sub.textContent = meta.join(" · ") || "Live Stream";
    body.append(nm, sub);

    mainBtn.append(freq, body);
    mainBtn.addEventListener("click", () => {
      if (active && (isPlaying || isBuf)) stopCarPlayAudio(false);
      else tuneCarPlayStation(item, true);
    });

    const fBtn = document.createElement("button");
    fBtn.className = `cp-st-fav${saved ? " saved" : ""}`;
    fBtn.title = saved ? "Remove from Saved" : "Save Station";
    fBtn.textContent = saved ? "★" : "☆";
    fBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      toggleCarPlayFavorite(item);
    });

    row.append(mainBtn, fBtn);
    listEl.appendChild(row);
  }
  if (state.screen === "carplay") renderFocus();
}

function bindCarPlayEvents() {
  if (carplayAudio) {
    carplayAudio.addEventListener("playing", () => {
      clearCarPlayStallTimer();
      const cp = state.carplay;
      if (!cp.userWantsPlay || cp.pausedByGameFocus) return;
      cp.status = "playing";
      cp.statusNote = "";
      renderCarPlay();
    });
    carplayAudio.addEventListener("waiting", () => {
      const cp = state.carplay;
      if (!cp.userWantsPlay || cp.pausedByGameFocus) return;
      cp.status = "buffering";
      cp.statusNote = "Buffering…";
      renderCarPlay();
    });
    carplayAudio.addEventListener("error", () => {
      const cp = state.carplay;
      if (!cp.userWantsPlay || cp.pausedByGameFocus) return;
      if (!cp.triedFallback && cp.current?.fallback_url) {
        cp.triedFallback = true;
        startCarPlayStream(cp.current.fallback_url, true);
        return;
      }
      clearCarPlayStallTimer();
      cp.status = "error";
      cp.statusNote = "Stream unavailable — try another station";
      cp.userWantsPlay = false;
      renderCarPlay();
    });
  }

  document.getElementById("cpm-play-btn")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    toggleCarPlayPlayback();
  });
  document.getElementById("cpm-next-btn")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    stepCarPlayStation(1);
  });
  document.getElementById("cp-play-btn")?.addEventListener("click", toggleCarPlayPlayback);
  document.getElementById("cp-prev-btn")?.addEventListener("click", () => stepCarPlayStation(-1));
  document.getElementById("cp-next-btn")?.addEventListener("click", () => stepCarPlayStation(1));
  document.getElementById("cp-fav-btn")?.addEventListener("click", () => {
    if (state.carplay.current) toggleCarPlayFavorite(state.carplay.current);
  });
  document.getElementById("cp-mute-btn")?.addEventListener("click", toggleCarPlayMute);
  document.getElementById("cpm-mute-btn")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    toggleCarPlayMute();
  });
  document.getElementById("cp-vol-slider")?.addEventListener("input", (ev) => {
    setCarPlayVolumeFromPct(ev.target.value);
  });
  document.getElementById("cpm-vol-slider")?.addEventListener("input", (ev) => {
    ev.stopPropagation();
    setCarPlayVolumeFromPct(ev.target.value);
  });
  document.getElementById("cp-autopause-btn")?.addEventListener("click", () => {
    const nextVal = !Boolean(state.carplay.config?.auto_pause_outside_game);
    state.carplay.config.auto_pause_outside_game = nextVal;
    apiReq("POST", "/api/carplay/config", { auto_pause_outside_game: nextVal }).catch(() => {});
    syncCarPlayGameFocus();
    renderCarPlay();
  });
  document.querySelectorAll(".cp-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.cpTab || "eifel";
      state.carplay.tab = tab;
      state.focusIndex = 0;
      renderCarPlay();
      if (tab === "nearby" && !state.carplay.nearbyLoaded && !state.carplay.nearbyLoading) {
        syncCarPlayNearby();
      }
    });
  });
  document.getElementById("cp-nearby-sync-btn")?.addEventListener("click", syncCarPlayNearby);
  document.getElementById("cp-search-go-btn")?.addEventListener("click", () => {
    const inp = document.getElementById("cp-search-input");
    runCarPlaySearch(inp?.value || "");
  });
  document.getElementById("cp-search-input")?.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      runCarPlaySearch(ev.target.value || "");
    }
  });
  document.getElementById("cp-custom-toggle-btn")?.addEventListener("click", () => {
    state.carplay.customOpen = !state.carplay.customOpen;
    renderCarPlay();
  });
  document.getElementById("cp-custom-save-btn")?.addEventListener("click", saveCustomCarPlayStation);
}

bindCarPlayEvents();
openScreen("home");
renderEconomy();
renderGarage();
renderContracts();
renderCarPlay();
renderDriverProfile();
updateModeStrip();
fetchVectors();
connectWS();
