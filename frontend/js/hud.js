/**
 * EifelRP — Modular Live Telemetry HUD Widget
 * Updates both the full dashboard topbar and the compact overlay pill.
 */

import { speedValue, fmtVolume, fmtDist, fmtLength, isImperial, volumeUnit } from "./units.js";

export class HudWidget {
  constructor() {
    this.elDot = document.getElementById("status-dot");
    this.elStatusText = document.getElementById("status-text");
    this.elSpeed = document.getElementById("hud-speed");
    this.elGear = document.getElementById("hud-gear");
    this.elRpm = document.getElementById("hud-rpm");
    this.elRpmBar = document.getElementById("hud-rpm-bar");
    this.elFuel = document.getElementById("hud-fuel");
    this.elFuelPct = document.getElementById("hud-fuel-pct");
    this.elFuelBar = document.getElementById("hud-fuel-bar");
    this.elCar = document.getElementById("hud-car");
    this.elTrack = document.getElementById("hud-track");
    this.elClock = document.getElementById("hud-clock");
    this.elHb = document.getElementById("hud-hb");
    this.elCoords = document.getElementById("hud-coords");
    this.elElev = document.getElementById("hud-elev");

    // Compact overlay elements
    this.ovSpeed = document.getElementById("ov-speed");
    this.ovGear = document.getElementById("ov-gear");
    this.ovFuel = document.getElementById("ov-fuel");
    this.ovHb = document.getElementById("ov-hb");
    this.ovNearest = document.getElementById("ov-nearest");
  }

  setConnectionState(wsConnected, telemetry) {
    this.elDot.classList.remove("live", "pause", "offline");
    if (!wsConnected) {
      this.elDot.classList.add("offline");
      this.elStatusText.textContent = "Backend disconnected — retrying…";
      return;
    }
    if (!telemetry || !telemetry.connected) {
      this.elStatusText.textContent = "Backend ready — waiting for ACE 0.10…";
      return;
    }
    const status = telemetry.status || "OFF";
    const ver = telemetry.game?.ac_version || "0.10";
    if (status === "LIVE") {
      this.elDot.classList.add("live");
      this.elStatusText.textContent = `ACE ${ver} · LIVE (${telemetry.game?.mode || "Free Roam"})`;
    } else if (status === "PAUSE") {
      this.elDot.classList.add("pause");
      this.elStatusText.textContent = `ACE ${ver} · PAUSED`;
    } else {
      this.elStatusText.textContent = `ACE ${ver} · ${status}`;
    }
  }

  update(telemetry, nearestPoiInfo) {
    if (!telemetry || !telemetry.connected || !telemetry.car) {
      this.elSpeed.textContent = "0";
      this.elGear.textContent = "N";
      this.elRpm.textContent = "0";
      this.elRpmBar.style.width = "0%";
      this.elFuel.textContent = `-- ${volumeUnit()}`;
      this.elFuelPct.textContent = "--%";
      this.elFuelBar.style.width = "0%";
      this.elCar.textContent = "Waiting for ACE 0.10…";
      this.elCoords.textContent = "X 0.0 · Z 0.0";
      this.elElev.textContent = `ELEV ${fmtLength(0, isImperial() ? 0 : 1)} · HDG 0°`;
      this.elHb.classList.remove("active");
      this.ovSpeed.textContent = "0";
      this.ovGear.textContent = "N";
      this.ovFuel.textContent = `-- ${volumeUnit()}`;
      this.ovHb.classList.add("hidden");
      return;
    }

    const car = telemetry.car;
    const speed = speedValue(car.speed_kmh);
    const gear = car.gear_label || "N";
    const rpms = car.rpms || 0;
    const maxRpm = car.max_rpm > 1000 ? car.max_rpm : 9500;
    const rpmPct = Math.max(0, Math.min(100, (rpms / maxRpm) * 100));

    const fuel = Number(car.fuel || 0);
    const fuelPct = Math.max(0, Math.min(100, Number(car.fuel_pct || 0) * 100));
    const hbOn = Number(car.handbrake || 0) > 0.25;
    const hdgDeg = ((Math.round((car.heading || 0) * (180 / Math.PI)) % 360) + 360) % 360;

    this.elSpeed.textContent = String(speed);
    this.elGear.textContent = gear;
    this.elRpm.textContent = rpms.toLocaleString();
    this.elRpmBar.style.width = `${rpmPct.toFixed(1)}%`;

    this.elFuel.textContent = fmtVolume(fuel);
    this.elFuelPct.textContent = `${Math.round(fuelPct)}%`;
    this.elFuelBar.style.width = `${fuelPct.toFixed(1)}%`;

    this.elCar.textContent = telemetry.driver?.car_model || "Unknown Car";
    this.elTrack.textContent = telemetry.game?.track || "Eifel";
    this.elClock.textContent = telemetry.clock?.formatted || "--:--:--";
    this.elHb.classList.toggle("active", hbOn);

    this.elCoords.textContent = `X ${car.x.toFixed(1)} · Z ${car.z.toFixed(1)}`;
    this.elElev.textContent = `ELEV ${fmtLength(car.y, isImperial() ? 0 : 1)} · HDG ${hdgDeg}°`;

    // Overlay pill
    this.ovSpeed.textContent = String(speed);
    this.ovGear.textContent = gear;
    this.ovFuel.textContent = fmtVolume(fuel);
    this.ovHb.classList.toggle("hidden", !hbOn);

    if (nearestPoiInfo) {
      const distStr = fmtDist(nearestPoiInfo.dist);
      this.ovNearest.textContent = `${nearestPoiInfo.poi.name} · ${distStr}`;
    } else {
      this.ovNearest.textContent = "No POIs pinned";
    }
  }
}
