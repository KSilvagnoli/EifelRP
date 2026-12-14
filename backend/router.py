"""
EifelRP — Offline Grade-Separated, Heading-Aware A* Road Router
=================================================================
Builds a directed road graph from the cached OpenFreeMap vector tiles in
`data/eifel_vectors.json` (`primary`, `secondary`, `local` — excluding dirt
forest tracks, service alleys/parking aisles, and the closed race circuit).

Key routing properties:
  - Elevation-layer separation (`layer` / `brunnel` bridge & tunnel tags):
    crossing overpasses and underpasses stay on distinct graph layers and only
    reconnect at colinear endpoint-to-endpoint bridge abutments / tunnel portals.
  - One-way & surface awareness: softly penalizes driving against `oneway`
    tags (roundabouts, dual carriageways, slip ramps) as well as unpaved and
    private/no-access road segments without stranding fallback routes.
  - Segment projection & heading bias: snaps live GPS coordinates onto nearby
    road segments (not sparse vertices behind the car), penalizes immediate
    U-turns proportional to speed, and uses incoming-edge state tracking near
    the car so A* cannot dodge heading bias by reversing at the very next vertex.
"""

from __future__ import annotations

import heapq
import json
import math
from pathlib import Path
import threading
from typing import Any

from backend.seed_pois import latlon_to_ace_xz

# Realistic paved-road cost multipliers (balanced so long routes prefer B/L
# roads without forcing gratuitous U-turns just to avoid a paved local link).
ROAD_CLASSES: list[tuple[str, float]] = [
    ("primary", 0.78),
    ("secondary", 0.95),
    ("local", 1.28),
]
MIN_ROAD_FACTOR = 0.78
ONEWAY_REVERSE_MULT = 4.8
UNPAVED_MULT = 2.6
PRIVATE_ACCESS_MULT = 4.0

# Tight welding/stitching matches z=14 MVT quantization (~0.6 m/unit at 50.3 N)
# without jumping horizontally across guardrails, slip roads, or ditches.
WELD_CELL_M = 2.5
SAME_LAYER_STITCH_M = 5.5
ABUTMENT_STITCH_M = 5.0
ABUTMENT_MIN_DOT = 0.62  # <= ~51 deg deflection across bridge/tunnel transition
SNAP_MAX_M = 280.0
TURN_AWARE_RADIUS_M = 650.0
HEADING_MIN_SPEED_KMH = 8.0
MAX_ASTAR_EXPANSIONS = 75000


def _unit_vec(dx: float, dz: float) -> tuple[float, float] | None:
    ln = math.hypot(dx, dz)
    if ln <= 1e-4:
        return None
    return dx / ln, dz / ln


class EifelRoadRouter:
    """Lazy-loaded offline A* router operating in ACE world (X, Z) meters."""

    def __init__(self, vectors_path: Path) -> None:
        self.vectors_path = vectors_path
        self._lock = threading.Lock()
        self._loaded_mtime: float | None = None
        self._nodes_x: list[float] = []
        self._nodes_z: list[float] = []
        self._nodes_layer: list[int] = []
        self._adj: list[list[tuple[int, float, float]]] = []  # (nbr, weight, dist_m)
        self._segments: list[tuple[int, int, float, float, int]] = []  # (u, v, fwd_fac, rev_fac, layer)
        self._seg_grid: dict[tuple[int, int], list[int]] = {}
        self._seg_cell = 60.0
        self.bridge_tunnel_edges: int = 0
        self.abutment_links: int = 0

    def _ensure_loaded(self) -> bool:
        if not self.vectors_path.is_file():
            return False
        mtime = self.vectors_path.stat().st_mtime
        if self._loaded_mtime == mtime and self._nodes_x:
            return True

        with self._lock:
            if not self.vectors_path.is_file():
                return False
            mtime = self.vectors_path.stat().st_mtime
            if self._loaded_mtime == mtime and self._nodes_x:
                return True
            self._build_graph()
            self._loaded_mtime = mtime
            return bool(self._nodes_x)

    def _build_graph(self) -> None:
        data = json.loads(self.vectors_path.read_text(encoding="utf-8"))
        roads = data.get("roads") or {}
        road_meta_all = data.get("road_meta") or {}

        weld_map: dict[tuple[int, int, int], int] = {}
        nodes_x: list[float] = []
        nodes_z: list[float] = []
        nodes_layer: list[int] = []
        adj: list[list[tuple[int, float, float]]] = []
        segments: list[tuple[int, int, float, float, int]] = []
        # endpoint_id -> list of (neighbor_id, fwd_fac_leaving_ep, rev_fac_entering_ep)
        endpoint_arms: dict[int, list[tuple[int, float, float]]] = {}
        bt_edges = 0

        def get_node(x: float, z: float, layer: int) -> int:
            key = (int(round(x / WELD_CELL_M)), int(round(z / WELD_CELL_M)), layer)
            idx = weld_map.get(key)
            if idx is None:
                idx = len(nodes_x)
                weld_map[key] = idx
                nodes_x.append(x)
                nodes_z.append(z)
                nodes_layer.append(layer)
                adj.append([])
            return idx

        def add_dir_edge(u: int, v: int, dist: float, factor: float) -> None:
            if u == v or dist <= 0.05:
                return
            w = dist * factor
            row = adj[u]
            for i, (nbr, old_w, _old_d) in enumerate(row):
                if nbr == v:
                    if w < old_w:
                        row[i] = (v, w, dist)
                    return
            row.append((v, w, dist))

        def add_road_seg(u: int, v: int, dist: float, fwd_fac: float, rev_fac: float) -> None:
            add_dir_edge(u, v, dist, fwd_fac)
            add_dir_edge(v, u, dist, rev_fac)

        for cls_name, base_factor in ROAD_CLASSES:
            lines = roads.get(cls_name) or []
            meta_list = road_meta_all.get(cls_name) or []
            has_meta = len(meta_list) == len(lines)
            for idx_line, flat in enumerate(lines):
                cnt = len(flat) >> 1
                if cnt < 2:
                    continue
                if has_meta:
                    raw_m = meta_list[idx_line]
                    layer = int(raw_m[0]) if len(raw_m) > 0 else 0
                    oneway = int(raw_m[1]) if len(raw_m) > 1 else 0
                    restricted = int(raw_m[2]) if len(raw_m) > 2 else 0
                else:
                    layer, oneway, restricted = 0, 0, 0

                fac = base_factor
                if restricted & 1:
                    fac *= UNPAVED_MULT
                if restricted & 2:
                    fac *= PRIVATE_ACCESS_MULT

                if oneway == 1:
                    fwd_fac = fac
                    rev_fac = fac * ONEWAY_REVERSE_MULT
                elif oneway == -1:
                    fwd_fac = fac * ONEWAY_REVERSE_MULT
                    rev_fac = fac
                else:
                    fwd_fac = fac
                    rev_fac = fac

                nids: list[int] = []
                for j in range(cnt):
                    x, z = latlon_to_ace_xz(flat[j * 2], flat[j * 2 + 1])
                    nid = get_node(x, z, layer)
                    if not nids or nid != nids[-1]:
                        if nids:
                            prev_id = nids[-1]
                            dist = math.hypot(nodes_x[nid] - nodes_x[prev_id], nodes_z[nid] - nodes_z[prev_id])
                            if 0.1 < dist < 600.0:
                                add_road_seg(prev_id, nid, dist, fwd_fac, rev_fac)
                                segments.append((prev_id, nid, fwd_fac, rev_fac, layer))
                                if layer != 0:
                                    bt_edges += 1
                                nids.append(nid)
                        else:
                            nids.append(nid)

                if len(nids) >= 2:
                    endpoint_arms.setdefault(nids[0], []).append((nids[1], fwd_fac, rev_fac))
                    endpoint_arms.setdefault(nids[-1], []).append((nids[-2], rev_fac, fwd_fac))

        # Index segments on a grid for fast stitching and runtime projection snapping
        seg_cell = self._seg_cell
        seg_grid: dict[tuple[int, int], list[int]] = {}
        for s_idx, (u, v, _ff, _rf, _lay) in enumerate(segments):
            x0, z0 = nodes_x[u], nodes_z[u]
            x1, z1 = nodes_x[v], nodes_z[v]
            gx0 = int(math.floor((min(x0, x1) - SAME_LAYER_STITCH_M) / seg_cell))
            gx1 = int(math.floor((max(x0, x1) + SAME_LAYER_STITCH_M) / seg_cell))
            gz0 = int(math.floor((min(z0, z1) - SAME_LAYER_STITCH_M) / seg_cell))
            gz1 = int(math.floor((max(z0, z1) + SAME_LAYER_STITCH_M) / seg_cell))
            for gx in range(gx0, gx1 + 1):
                for gz in range(gz0, gz1 + 1):
                    seg_grid.setdefault((gx, gz), []).append(s_idx)

        # Pass A: Same-layer tile-seam & at-grade T-junction endpoint stitching
        r2_same = SAME_LAYER_STITCH_M * SAME_LAYER_STITCH_M
        for ep in endpoint_arms:
            ex = nodes_x[ep]
            ez = nodes_z[ep]
            elay = nodes_layer[ep]
            cx = int(math.floor(ex / seg_cell))
            cz = int(math.floor(ez / seg_cell))
            existing = {nbr for nbr, _, _ in adj[ep]}
            best_seg: tuple[int, int, float, float, float, float] | None = None
            best_d2 = r2_same
            for s_idx in seg_grid.get((cx, cz), ()):
                u, v, ff, rf, slay = segments[s_idx]
                if slay != elay or u == ep or v == ep or (u in existing and v in existing):
                    continue
                ax, az = nodes_x[u], nodes_z[u]
                abx = nodes_x[v] - ax
                abz = nodes_z[v] - az
                len2 = abx * abx + abz * abz
                t = max(0.0, min(1.0, ((ex - ax) * abx + (ez - az) * abz) / len2)) if len2 > 1e-4 else 0.0
                dx = ax + abx * t - ex
                dz = az + abz * t - ez
                d2 = dx * dx + dz * dz
                if d2 < best_d2:
                    best_d2 = d2
                    best_seg = (u, v, ff, rf, t, math.sqrt(d2))
            if best_seg is not None:
                u, v, ff, rf, t, gap = best_seg
                link_f = max(min(ff, rf), 1.15)
                if t <= 0.05:
                    if u not in existing:
                        add_road_seg(ep, u, gap, link_f, link_f)
                elif t >= 0.95:
                    if v not in existing:
                        add_road_seg(ep, v, gap, link_f, link_f)
                else:
                    # Link endpoint into the interior of the same-layer crossing segment,
                    # preserving its forward (u -> ep -> v) vs reverse (v -> ep -> u) costs.
                    du = math.hypot(nodes_x[u] - ex, nodes_z[u] - ez)
                    dv = math.hypot(nodes_x[v] - ex, nodes_z[v] - ez)
                    add_road_seg(u, ep, du, ff, rf)
                    add_road_seg(ep, v, dv, ff, rf)

        # Pass B: Cross-layer endpoint-to-endpoint stitching ONLY for colinear bridge
        # abutments and tunnel portals (never drops off mid-span onto crossing roads).
        ep_cell = 20.0
        ep_grid: dict[tuple[int, int], list[int]] = {}
        for ep in endpoint_arms:
            ep_grid.setdefault(
                (int(math.floor(nodes_x[ep] / ep_cell)), int(math.floor(nodes_z[ep] / ep_cell))),
                [],
            ).append(ep)

        abutment_links = 0
        for ep, arms_a in endpoint_arms.items():
            elay = nodes_layer[ep]
            if elay == 0:
                continue  # Initiate from each bridge/tunnel endpoint to its approach(es)
            ex, ez = nodes_x[ep], nodes_z[ep]
            cx = int(math.floor(ex / ep_cell))
            cz = int(math.floor(ez / ep_cell))
            candidates: list[int] = []
            for gx in range(cx - 1, cx + 2):
                for gz in range(cz - 1, cz + 2):
                    candidates.extend(ep_grid.get((gx, gz), ()))

            for nbr_a, leave_a, enter_a in arms_a:
                in_a = _unit_vec(ex - nodes_x[nbr_a], ez - nodes_z[nbr_a])
                if in_a is None:
                    continue
                best_hit: tuple[float, int, float, float, float] | None = None
                for other in candidates:
                    if other == ep:
                        continue
                    ldiff = abs(nodes_layer[other] - elay)
                    if ldiff not in (1, 2):
                        continue
                    gap = math.hypot(nodes_x[other] - ex, nodes_z[other] - ez)
                    max_gap = ABUTMENT_STITCH_M if ldiff == 1 else 3.0
                    if gap > max_gap:
                        continue
                    min_dot = ABUTMENT_MIN_DOT if ldiff == 1 else 0.78
                    for nbr_b, leave_b, enter_b in endpoint_arms[other]:
                        out_b = _unit_vec(nodes_x[nbr_b] - nodes_x[other], nodes_z[nbr_b] - nodes_z[other])
                        if out_b is None:
                            continue
                        dot = in_a[0] * out_b[0] + in_a[1] * out_b[1]
                        if dot >= min_dot:
                            score = gap - dot * 2.0
                            if best_hit is None or score < best_hit[0]:
                                f_ab = max(enter_a, leave_b)
                                f_ba = max(enter_b, leave_a)
                                best_hit = (score, other, max(gap, 0.2), f_ab, f_ba)
                if best_hit is not None:
                    _sc, other, gap, f_ab, f_ba = best_hit
                    add_road_seg(ep, other, gap, f_ab, f_ba)
                    abutment_links += 1

        self._nodes_x = nodes_x
        self._nodes_z = nodes_z
        self._nodes_layer = nodes_layer
        self._adj = adj
        self._segments = segments
        self._seg_grid = seg_grid
        self.bridge_tunnel_edges = bt_edges
        self.abutment_links = abutment_links

    def _nearest_segments(
        self, x: float, z: float, *, max_dist: float = SNAP_MAX_M, limit: int = 8
    ) -> list[tuple[float, int, float, float, float]]:
        """Return up to `limit` closest segments as (dist_m, seg_idx, proj_x, proj_z, t)."""
        gs = self._seg_cell
        cx = int(math.floor(x / gs))
        cz = int(math.floor(z / gs))
        max_ring = int(math.ceil(max_dist / gs))
        nx = self._nodes_x
        nz = self._nodes_z
        segs = self._segments
        seen: set[int] = set()
        hits: list[tuple[float, int, float, float, float]] = []
        max_d2 = max_dist * max_dist

        for ring in range(max_ring + 1):
            for gx in range(cx - ring, cx + ring + 1):
                for gz in range(cz - ring, cz + ring + 1):
                    if ring > 0 and abs(gx - cx) < ring and abs(gz - cz) < ring:
                        continue
                    for s_idx in self._seg_grid.get((gx, gz), ()):
                        if s_idx in seen:
                            continue
                        seen.add(s_idx)
                        u, v, _ff, _rf, _lay = segs[s_idx]
                        ax, az = nx[u], nz[u]
                        abx = nx[v] - ax
                        abz = nz[v] - az
                        len2 = abx * abx + abz * abz
                        t = max(0.0, min(1.0, ((x - ax) * abx + (z - az) * abz) / len2)) if len2 > 1e-4 else 0.0
                        px = ax + abx * t
                        pz = az + abz * t
                        d2 = (x - px) ** 2 + (z - pz) ** 2
                        if d2 <= max_d2:
                            hits.append((d2, s_idx, px, pz, t))
            if hits and ring >= 1:
                # Guarantee one extra ring past the first hit so parallel decks/ramps are captured
                best_r = math.sqrt(min(h[0] for h in hits))
                if ring * gs >= best_r + 45.0 and len(hits) >= limit:
                    break

        hits.sort(key=lambda h: h[0])
        return [(math.sqrt(d2), s_idx, px, pz, t) for d2, s_idx, px, pz, t in hits[:limit]]

    def nearest_road_distance(self, x: float, z: float, max_dist: float = 120.0) -> float | None:
        """Return distance in meters to the closest mapped road segment, or None."""
        if not self._ensure_loaded():
            return None
        hits = self._nearest_segments(x, z, max_dist=max_dist, limit=1)
        return round(hits[0][0], 1) if hits else None

    def route(
        self,
        sx: float,
        sz: float,
        tx: float,
        tz: float,
        *,
        heading: float | None = None,
        speed_kmh: float = 0.0,
    ) -> dict[str, Any]:
        direct_dist = math.hypot(tx - sx, tz - sz)
        direct = {
            "mode": "direct",
            "distance_m": int(round(direct_dist)),
            "points": [[round(sx, 1), round(sz, 1)], [round(tx, 1), round(tz, 1)]],
        }
        if direct_dist < 30.0 or not self._ensure_loaded():
            return direct

        start_segs = self._nearest_segments(sx, sz, max_dist=SNAP_MAX_M, limit=12)
        goal_segs = self._nearest_segments(tx, tz, max_dist=SNAP_MAX_M, limit=6)
        if not start_segs or not goal_segs:
            return direct

        # Filter start segments to those plausibly representing the driver's road
        # (wide enough to inspect both an overpass and underpass at a crossing).
        min_start_d = start_segs[0][0]
        start_cutoff = min(SNAP_MAX_M, min_start_d + 45.0)
        start_segs = [s for s in start_segs if s[0] <= start_cutoff]

        min_goal_d = goal_segs[0][0]
        goal_cutoff = min(SNAP_MAX_M, min_goal_d + 40.0)
        goal_segs = [s for s in goal_segs if s[0] <= goal_cutoff]

        nx = self._nodes_x
        nz = self._nodes_z
        adj = self._adj
        segs = self._segments
        h_scale = MIN_ROAD_FACTOR

        goal_set: dict[int, tuple[float, float]] = {}  # nid -> (exit_weight, exit_dist_m)
        for snap_d, s_idx, px, pz, _t in goal_segs:
            u, v, ff, rf, _lay = segs[s_idx]
            du = math.hypot(px - nx[u], pz - nz[u])
            dv = math.hypot(px - nx[v], pz - nz[v])
            wu = snap_d * 1.4 + du * ff
            wv = snap_d * 1.4 + dv * rf
            if u not in goal_set or wu < goal_set[u][0]:
                goal_set[u] = (wu, snap_d + du)
            if v not in goal_set or wv < goal_set[v][0]:
                goal_set[v] = (wv, snap_d + dv)

        # ACE 0.10 verified world forward unit vector: (-sin(heading), +cos(heading))
        has_heading = heading is not None and math.isfinite(heading) and speed_kmh >= HEADING_MIN_SPEED_KMH
        if has_heading:
            assert heading is not None
            fx = -math.sin(heading)
            fz = math.cos(heading)
            u_turn_pen = min(680.0, 160.0 + speed_kmh * 5.8)
        else:
            fx = 0.0
            fz = 1.0
            u_turn_pen = 0.0

        # If moving along a road closely aligned with our heading right underneath us,
        # avoid snapping sideways onto a perpendicular overpass/underpass deck or cross street.
        aligned_on_road = False
        if has_heading:
            for snap_d, s_idx, _px, _pz, _t in start_segs:
                if snap_d > 14.0:
                    break
                u, v, _ff, _rf, _lay = segs[s_idx]
                sv = _unit_vec(nx[v] - nx[u], nz[v] - nz[u])
                if sv is not None and abs(fx * sv[0] + fz * sv[1]) >= 0.72:
                    aligned_on_road = True
                    break

        def heading_penalty(ux: float, uz: float, vx: float, vz: float) -> float:
            if not has_heading:
                return 0.0
            dv = _unit_vec(vx - ux, vz - uz)
            if dv is None:
                return 0.0
            dot = fx * dv[0] + fz * dv[1]
            extra = 1800.0 if (aligned_on_road and abs(dot) < 0.50) else 0.0
            if dot >= 0.55:
                return extra
            return extra + u_turn_pen * (((0.55 - dot) / 1.55) ** 1.35)

        # State is (node_id, prev_node_id) while within TURN_AWARE_RADIUS_M of a
        # moving vehicle so A* cannot dodge heading bias with an immediate 1-hop reversal.
        g_score: dict[tuple[int, int], float] = {}
        d_score: dict[tuple[int, int], float] = {}
        parent: dict[tuple[int, int], tuple[int, int]] = {}
        start_foot: dict[tuple[int, int], tuple[float, float, float]] = {}
        heap: list[tuple[float, int, int]] = []

        def seed_state(
            nid: int, prev_id: int, init_g: float, init_d: float, px: float, pz: float, snap_d: float
        ) -> None:
            st = (nid, prev_id if has_heading else -1)
            if init_g < g_score.get(st, 1e18):
                g_score[st] = init_g
                d_score[st] = init_d
                start_foot[st] = (px, pz, snap_d)
                h = math.hypot(tx - nx[nid], tz - nz[nid]) * h_scale
                heapq.heappush(heap, (init_g + h, st[0], st[1]))

        for snap_d, s_idx, px, pz, _t in start_segs:
            u, v, ff, rf, _lay = segs[s_idx]
            du = math.hypot(nx[u] - px, nz[u] - pz)
            dv = math.hypot(nx[v] - px, nz[v] - pz)
            base_snap = snap_d * 1.8
            pen_uv = heading_penalty(nx[u], nz[u], nx[v], nz[v])
            pen_vu = heading_penalty(nx[v], nz[v], nx[u], nz[u])
            seed_state(v, u, base_snap + dv * ff + pen_uv, snap_d + dv, px, pz, snap_d)
            seed_state(u, v, base_snap + du * rf + pen_vu, snap_d + du, px, pz, snap_d)

        best_goal_state: tuple[int, int] | None = None
        best_total_g = 1e18
        backtrack_pen = max(u_turn_pen, 320.0)
        expansions = 0

        while heap and expansions < MAX_ASTAR_EXPANSIONS:
            f_cur, cur, prev = heapq.heappop(heap)
            if f_cur >= best_total_g:
                break
            st = (cur, prev)
            cur_g = g_score.get(st, 1e18)
            h_cur = math.hypot(tx - nx[cur], tz - nz[cur]) * h_scale
            if f_cur > cur_g + h_cur + 1e-3:
                continue

            if cur in goal_set:
                exit_w, _exit_d = goal_set[cur]
                cand_g = cur_g + exit_w
                if cand_g < best_total_g:
                    best_total_g = cand_g
                    best_goal_state = st

            expansions += 1
            cur_d = d_score[st]
            cur_adj = adj[cur]
            deg = len(cur_adj)
            in_vec = _unit_vec(nx[cur] - nx[prev], nz[cur] - nz[prev]) if prev != -1 else None

            for nbr, w, seg_d in cur_adj:
                turn_pen = 0.0
                if prev != -1:
                    if nbr == prev:
                        turn_pen = 80.0 if deg <= 1 else backtrack_pen
                    elif deg >= 3 and in_vec is not None:
                        out_vec = _unit_vec(nx[nbr] - nx[cur], nz[nbr] - nz[cur])
                        if out_vec is not None and (in_vec[0] * out_vec[0] + in_vec[1] * out_vec[1]) < -0.68:
                            turn_pen = 260.0
                nd = cur_d + seg_d
                ng = cur_g + w + turn_pen
                if ng >= best_total_g:
                    continue
                nst = (nbr, cur if (has_heading and nd <= TURN_AWARE_RADIUS_M) else -1)
                if ng < g_score.get(nst, 1e18):
                    g_score[nst] = ng
                    d_score[nst] = nd
                    parent[nst] = st
                    h = math.hypot(tx - nx[nbr], tz - nz[nbr]) * h_scale
                    heapq.heappush(heap, (ng + h, nst[0], nst[1]))

        if best_goal_state is None:
            return direct

        total_m = d_score[best_goal_state] + goal_set[best_goal_state[0]][1]
        # Guard against wildly broken detours across tile artifacts
        if direct_dist > 150.0 and total_m > max(direct_dist * 4.5, direct_dist + 1800.0):
            return direct

        chain: list[list[float]] = []
        cursor: tuple[int, int] | None = best_goal_state
        first_state = best_goal_state
        while cursor is not None:
            first_state = cursor
            chain.append([round(nx[cursor[0]], 1), round(nz[cursor[0]], 1)])
            cursor = parent.get(cursor)
        chain.reverse()

        pts: list[list[float]] = [[round(sx, 1), round(sz, 1)]]
        foot = start_foot.get(first_state)
        if foot is not None and foot[2] >= 18.0:
            pts.append([round(foot[0], 1), round(foot[1], 1)])
        for pt in chain:
            if math.hypot(pt[0] - pts[-1][0], pt[1] - pts[-1][1]) >= 8.0:
                pts.append(pt)
        if math.hypot(tx - pts[-1][0], tz - pts[-1][1]) >= 2.0:
            pts.append([round(tx, 1), round(tz, 1)])

        return {
            "mode": "road",
            "distance_m": int(round(total_m)),
            "points": pts,
        }
