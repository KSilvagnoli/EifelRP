# Changelog

All notable changes to **EifelRP** will be documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and releases use Semantic Versioning (`v0.1.x` for bug fixes & tweaks, `v0.2.0`+ for major feature updates).

> **Updating EifelRP without losing your save:** Extract any new release ZIP directly over your existing `EifelRP` folder. Release archives never overwrite `data/eifel_rpg.db`, so your balance, garage, rank, NurbTaxi license, and FM Radio favorites stay intact.

---

## [Unreleased]

### Added
- *(Upcoming features will be logged here as we build and test them.)*

### Changed
- *(Upcoming improvements and balance tweaks will be logged here.)*

### Fixed
- *(Upcoming bug fixes will be logged here.)*

---

## [0.1.1] - 2026-12-14

### Fixed
- Fixed a startup issue where `start_eifelrp.bat` and `start_browser_only.bat` could show garbled command errors (such as `'ocal'` or `'/d' is not recognized`) on certain Windows region/language settings.
- Fixed Python detection on Windows 10/11 when the Microsoft Store Python alias interferes or Python isn't first on `PATH` — the launchers now automatically find your installed Python 3.10+ instead of failing with a "Python was not found" error.

### Added
- Added quick **Updating & Uninstalling** instructions to `README.md`.

---

## [0.1.0] - 2026-12-13

Initial public release of **EifelRP** — a free, open-source, strictly read-only external smartphone overlay (`EifelOS`) and career RP companion for **Assetto Corsa EVO 0.10 Eifel Free Roam**.

### Added
- **Pull-Up Smartphone Overlay (`EifelOS`):** Frameless Edge WebView2 overlay supporting Fullscreen, Borderless, Windowed, and Triple-Screen setups; activates only in Eifel Free Roam and auto-hides on Alt+Tab, menus, replays, and other modes.
- **Customization & QoL:** Auto-Mouse on Open (`ON` by default), live **Phone Scale** & **Opacity** sliders, 16-key in-app **Keybind Picker** (`F9` / `F10` defaults plus `ALT+P` / `ALT+M` / `ALT+O`), **Sound Alerts** toggle, 3 selectable Web Audio **Speed-Trap Sounds** (*Radar Detector*, *OEM Gong*, *Police Siren*) with an independent **Alert Volume** slider, **Quick-Start Checklist**, **Driver Profile** with 6 sequential career ranks, and optional `--lan` real-phone mode.
- **Live GPS Maps & Routing:** ACE-styled OpenFreeMap World Map + 20 cm LVermGeo Rheinland-Pfalz DOP20 Satellite imagery (`dl-de/by-2-0`), auto-follow (`Car ↑` / `North ↑`), manual pan + **Re-center**, bridge/underpass-aware road routing, right-click waypoints, and 27 pre-mapped Eifel POIs.
- **EifelBank Economy:** Persistent SQLite save starting at €5,000, progressive speed-camera fines & license points with a 4-second braking grace window (suppressed on the Nordschleife), per-click gas station pump billing, Garage & `Esc → Car Reset` repair billing, detailed receipts, and Income/Expense Summary.
- **Zero-to-Hero Dealership & Virtual Garage:** 61 Assetto Corsa EVO vehicles across 5 tiers (7 Tier-1 starters, payout multipliers up to `2.0×`), spec cards with editable Performance Index, per-car km/ticket stats, and 70% trade-in resale.
- **Courier & Passenger Rides:** Short/Mid/Long/Express deliveries with escalating **Clean-Driving Streak** bonuses (`+5%` per consecutive clean finish up to `+25%`), plus Chill Scenic, Business VIP, and Thrill Seeker passenger rides with live satisfaction meters, off-road/wrong-way reactions, and a 20-minute in-game refresh cooldown.
- **Nordschleife BTG License & NurbTaxi:** €40/lap Touristenfahrten toll-gate exam (3 clean BTG laps with live German corner callouts) unlocking high-payout **NurbTaxi** runs (*Tourist Co-Drive*, *Trackday Hotlap*, and strict *VIP Pro Lap*).
- **Messages & 8 Special Quests:** Milestone-triggered texts from 4 Eifel contacts unlocking 8 one-off quests across the Eifel and Nordschleife.
- **EifelOS FM Radio:** 11 regional Eifel/Nürburgring FM presets (including Radio Nürburgring 87.7 FM), GPS Local Station Discovery & city/ZIP search (Radio Browser + Photon/Nominatim), custom `https://` streams, Home screen mini-player with separate volume slider, and toggleable auto-pause outside Free Roam.
