"""
EifelRP — Win32 Display, Window-Anchor & Overlay Style Helpers
================================================================
Strictly read-only inspection of the target game window rectangle
(no injection, no hooks, no graphics API interception).

Handles:
  - Per-Monitor V2 DPI awareness so crisp physical pixel geometry matches CSS
  - Tracking AssettoCorsaEVO.exe across Fullscreen (DX12 Flip/FSO),
    Borderless Windowed, and movable Windowed sessions
  - Automatic center-screen targeting for triple-screen spanned setups
    (aspect ratio >= 3.2, e.g. 5760x1080 or 7680x1440)
  - Explicit monitor selection overrides (monitor:0, monitor:1, ...)
  - Click-through + WS_EX_NOACTIVATE overlay toggling so pulling open the
    phone in Driving/D-pad mode NEVER steals focus from ACE or drops FFB
  - Win32 rounded-rectangle window region matching the smartphone titanium bezel
    (zero chroma-key fringe, minimal DX12 DWM compositing overhead)
"""

from __future__ import annotations

import ctypes
from ctypes import wintypes
from dataclasses import dataclass
import sys
from typing import Any

if sys.platform != "win32":
    raise SystemExit("window_anchor.py requires Windows.")

user32 = ctypes.WinDLL("user32", use_last_error=True)
gdi32 = ctypes.WinDLL("gdi32", use_last_error=True)
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
try:
    dwmapi = ctypes.WinDLL("dwmapi", use_last_error=True)
except OSError:
    dwmapi = None

DWMWA_NCRENDERING_POLICY = 2
DWMNCRP_DISABLED = 1
DWMWA_WINDOW_CORNER_PREFERENCE = 33
DWMWCP_DONOTROUND = 1
DWMWA_BORDER_COLOR = 34
DWMWA_COLOR_NONE = 0xFFFFFFFE
DWMWA_SYSTEMBACKDROP_TYPE = 38
DWMSBT_NONE = 1

# Constants
GWL_EXSTYLE = -20
GWL_STYLE = -16

WS_CAPTION = 0x00C00000
WS_THICKFRAME = 0x00040000

WS_EX_LAYERED = 0x00080000
WS_EX_TRANSPARENT = 0x00000020
WS_EX_TOPMOST = 0x00000008
WS_EX_TOOLWINDOW = 0x00000080
WS_EX_APPWINDOW = 0x00040000
WS_EX_NOACTIVATE = 0x08000000

LWA_ALPHA = 0x00000002

HWND_TOPMOST = ctypes.c_void_p(-1)
SWP_NOSIZE = 0x0001
SWP_NOMOVE = 0x0002
SWP_NOZORDER = 0x0004
SWP_NOACTIVATE = 0x0010
SWP_FRAMECHANGED = 0x0020
SWP_SHOWWINDOW = 0x0040
SWP_HIDEWINDOW = 0x0080

SW_HIDE = 0
SW_SHOWNOACTIVATE = 4

PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
MONITORINFOF_PRIMARY = 0x00000001
DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = ctypes.c_void_p(-4)
SM_CXSCREEN = 0
SM_CYSCREEN = 1

TARGET_EXE_NAMES = {"assettocorsaevo.exe"}


class RECT(ctypes.Structure):
    _fields_ = [
        ("left", ctypes.c_long),
        ("top", ctypes.c_long),
        ("right", ctypes.c_long),
        ("bottom", ctypes.c_long),
    ]


class POINT(ctypes.Structure):
    _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]


class MONITORINFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", wintypes.DWORD),
        ("rcMonitor", RECT),
        ("rcWork", RECT),
        ("dwFlags", wintypes.DWORD),
    ]


# Pointer-safe Win32 signatures (x64)
is_64bit = ctypes.sizeof(ctypes.c_void_p) == 8
LONG_PTR = ctypes.c_ssize_t

user32.GetWindowLongPtrW.argtypes = [wintypes.HWND, ctypes.c_int] if is_64bit else []
if is_64bit:
    user32.GetWindowLongPtrW.restype = LONG_PTR
    user32.SetWindowLongPtrW.argtypes = [wintypes.HWND, ctypes.c_int, LONG_PTR]
    user32.SetWindowLongPtrW.restype = LONG_PTR
else:
    user32.GetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int]
    user32.GetWindowLongW.restype = ctypes.c_long
    user32.SetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_long]
    user32.SetWindowLongW.restype = ctypes.c_long

user32.SetWindowPos.argtypes = [
    wintypes.HWND,
    ctypes.c_void_p,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    wintypes.UINT,
]
user32.SetWindowPos.restype = wintypes.BOOL
user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
user32.ShowWindow.restype = wintypes.BOOL
user32.SetLayeredWindowAttributes.argtypes = [
    wintypes.HWND,
    wintypes.COLORREF,
    wintypes.BYTE,
    wintypes.DWORD,
]
user32.SetLayeredWindowAttributes.restype = wintypes.BOOL
user32.SetWindowRgn.argtypes = [wintypes.HWND, wintypes.HRGN, wintypes.BOOL]
user32.SetWindowRgn.restype = ctypes.c_int
user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(RECT)]
user32.GetWindowRect.restype = wintypes.BOOL
user32.GetClientRect.argtypes = [wintypes.HWND, ctypes.POINTER(RECT)]
user32.GetClientRect.restype = wintypes.BOOL
user32.ClientToScreen.argtypes = [wintypes.HWND, ctypes.POINTER(POINT)]
user32.ClientToScreen.restype = wintypes.BOOL
user32.IsWindowVisible.argtypes = [wintypes.HWND]
user32.IsWindowVisible.restype = wintypes.BOOL
user32.IsIconic.argtypes = [wintypes.HWND]
user32.IsIconic.restype = wintypes.BOOL
user32.IsWindow.argtypes = [wintypes.HWND]
user32.IsWindow.restype = wintypes.BOOL
user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user32.GetWindowThreadProcessId.restype = wintypes.DWORD
user32.GetForegroundWindow.argtypes = []
user32.GetForegroundWindow.restype = wintypes.HWND
user32.GetAncestor.argtypes = [wintypes.HWND, wintypes.UINT]
user32.GetAncestor.restype = wintypes.HWND
user32.SetForegroundWindow.argtypes = [wintypes.HWND]
user32.SetForegroundWindow.restype = wintypes.BOOL

GA_ROOT = 2
GA_ROOTOWNER = 3
SM_XVIRTUALSCREEN = 76
SM_YVIRTUALSCREEN = 77
SM_CXVIRTUALSCREEN = 78
SM_CYVIRTUALSCREEN = 79
user32.FindWindowW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR]
user32.FindWindowW.restype = wintypes.HWND
user32.GetSystemMetrics.argtypes = [ctypes.c_int]
user32.GetSystemMetrics.restype = ctypes.c_int
user32.GetCursorPos.argtypes = [ctypes.POINTER(POINT)]
user32.GetCursorPos.restype = wintypes.BOOL

gdi32.CreateRoundRectRgn.argtypes = [
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
]
gdi32.CreateRoundRectRgn.restype = wintypes.HRGN
gdi32.DeleteObject.argtypes = [wintypes.HGDIOBJ]
gdi32.DeleteObject.restype = wintypes.BOOL

kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
kernel32.OpenProcess.restype = wintypes.HANDLE
kernel32.QueryFullProcessImageNameW.argtypes = [
    wintypes.HANDLE,
    wintypes.DWORD,
    wintypes.LPWSTR,
    ctypes.POINTER(wintypes.DWORD),
]
kernel32.QueryFullProcessImageNameW.restype = wintypes.BOOL
kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
kernel32.CloseHandle.restype = wintypes.BOOL

WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, ctypes.c_ssize_t)
MONITORENUMPROC = ctypes.WINFUNCTYPE(
    wintypes.BOOL, wintypes.HMONITOR, wintypes.HDC, ctypes.POINTER(RECT), ctypes.c_ssize_t
)

user32.EnumWindows.argtypes = [WNDENUMPROC, ctypes.c_ssize_t]
user32.EnumWindows.restype = wintypes.BOOL
user32.EnumDisplayMonitors.argtypes = [
    wintypes.HDC,
    ctypes.POINTER(RECT),
    MONITORENUMPROC,
    ctypes.c_ssize_t,
]
user32.EnumDisplayMonitors.restype = wintypes.BOOL
user32.GetMonitorInfoW.argtypes = [wintypes.HMONITOR, ctypes.POINTER(MONITORINFO)]
user32.GetMonitorInfoW.restype = wintypes.BOOL


@dataclass
class ScreenRect:
    left: int
    top: int
    right: int
    bottom: int

    @property
    def width(self) -> int:
        return max(1, self.right - self.left)

    @property
    def height(self) -> int:
        return max(1, self.bottom - self.top)

    @property
    def aspect(self) -> float:
        return self.width / float(self.height)


def enable_dpi_awareness() -> None:
    try:
        user32.SetProcessDpiAwarenessContext.argtypes = [ctypes.c_void_p]
        user32.SetProcessDpiAwarenessContext.restype = wintypes.BOOL
        user32.SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)
    except Exception:
        try:
            user32.SetProcessDPIAware()
        except Exception:
            pass


def _get_exstyle(hwnd: int) -> int:
    if is_64bit:
        return int(user32.GetWindowLongPtrW(hwnd, GWL_EXSTYLE))
    return int(user32.GetWindowLongW(hwnd, GWL_EXSTYLE))


def _set_exstyle(hwnd: int, value: int) -> None:
    if is_64bit:
        user32.SetWindowLongPtrW(hwnd, GWL_EXSTYLE, value)
    else:
        user32.SetWindowLongW(hwnd, GWL_EXSTYLE, value)


def _get_exe_basename(pid: int) -> str:
    handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
    if not handle:
        return ""
    try:
        buf = ctypes.create_unicode_buffer(512)
        size = wintypes.DWORD(len(buf))
        if kernel32.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(size)):
            path = buf.value
            sep = max(path.rfind("\\"), path.rfind("/"))
            return path[sep + 1 :].lower()
    finally:
        kernel32.CloseHandle(handle)
    return ""


def list_monitors() -> list[dict[str, Any]]:
    monitors: list[dict[str, Any]] = []

    @MONITORENUMPROC
    def _cb(hmon, _hdc, _lprect, _data):
        info = MONITORINFO()
        info.cbSize = ctypes.sizeof(MONITORINFO)
        if user32.GetMonitorInfoW(hmon, ctypes.byref(info)):
            r = info.rcMonitor
            monitors.append(
                {
                    "index": len(monitors),
                    "left": int(r.left),
                    "top": int(r.top),
                    "right": int(r.right),
                    "bottom": int(r.bottom),
                    "width": int(r.right - r.left),
                    "height": int(r.bottom - r.top),
                    "primary": bool(info.dwFlags & MONITORINFOF_PRIMARY),
                }
            )
        return True

    user32.EnumDisplayMonitors(None, None, _cb, 0)
    if not monitors:
        w = int(user32.GetSystemMetrics(SM_CXSCREEN) or 1920)
        h = int(user32.GetSystemMetrics(SM_CYSCREEN) or 1080)
        monitors.append(
            {"index": 0, "left": 0, "top": 0, "right": w, "bottom": h, "width": w, "height": h, "primary": True}
        )
    return monitors


def get_primary_monitor_rect() -> ScreenRect:
    for m in list_monitors():
        if m["primary"]:
            return ScreenRect(m["left"], m["top"], m["right"], m["bottom"])
    m0 = list_monitors()[0]
    return ScreenRect(m0["left"], m0["top"], m0["right"], m0["bottom"])


def find_ace_window() -> tuple[int | None, ScreenRect | None, str]:
    """
    Find AssettoCorsaEVO.exe's largest visible non-minimized window.
    Returns (hwnd, client_screen_rect, display_mode_guess).
    """
    best_hwnd: int | None = None
    best_rect: ScreenRect | None = None
    best_area = 0

    @WNDENUMPROC
    def _cb(hwnd, _lparam):
        nonlocal best_hwnd, best_rect, best_area
        if not user32.IsWindowVisible(hwnd) or user32.IsIconic(hwnd):
            return True
        pid = wintypes.DWORD(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if not pid.value:
            return True
        if _get_exe_basename(pid.value) not in TARGET_EXE_NAMES:
            return True

        crect = RECT()
        if user32.GetClientRect(hwnd, ctypes.byref(crect)) and crect.right > 300 and crect.bottom > 200:
            tl = POINT(0, 0)
            br = POINT(crect.right, crect.bottom)
            user32.ClientToScreen(hwnd, ctypes.byref(tl))
            user32.ClientToScreen(hwnd, ctypes.byref(br))
            sr = ScreenRect(tl.x, tl.y, br.x, br.y)
        else:
            wrect = RECT()
            if not user32.GetWindowRect(hwnd, ctypes.byref(wrect)):
                return True
            sr = ScreenRect(wrect.left, wrect.top, wrect.right, wrect.bottom)

        area = sr.width * sr.height
        if area > best_area and sr.width >= 640 and sr.height >= 360:
            best_area = area
            best_hwnd = int(hwnd)
            best_rect = sr
        return True

    user32.EnumWindows(_cb, 0)
    if best_hwnd is None or best_rect is None:
        return None, None, "Desktop (ACE not found)"

    if best_rect.aspect >= 3.2:
        mode = f"Triple / Spanned ({best_rect.width}x{best_rect.height})"
    else:
        style = (
            int(user32.GetWindowLongPtrW(best_hwnd, GWL_STYLE))
            if is_64bit
            else int(user32.GetWindowLongW(best_hwnd, GWL_STYLE))
        )
        if style & WS_CAPTION:
            mode = f"Windowed ({best_rect.width}x{best_rect.height})"
        else:
            mode = f"Fullscreen / Borderless ({best_rect.width}x{best_rect.height})"
    return best_hwnd, best_rect, mode


def get_virtual_screen_rect() -> ScreenRect:
    vw = int(user32.GetSystemMetrics(SM_CXVIRTUALSCREEN))
    vh = int(user32.GetSystemMetrics(SM_CYVIRTUALSCREEN))
    if vw > 100 and vh > 100:
        vx = int(user32.GetSystemMetrics(SM_XVIRTUALSCREEN))
        vy = int(user32.GetSystemMetrics(SM_YVIRTUALSCREEN))
        return ScreenRect(vx, vy, vx + vw, vy + vh)
    return get_primary_monitor_rect()


def get_cursor_pos() -> tuple[int, int] | None:
    pt = POINT()
    if user32.GetCursorPos(ctypes.byref(pt)):
        return int(pt.x), int(pt.y)
    return None


def get_window_rect_xy(hwnd: int) -> tuple[int, int] | None:
    if not hwnd or not user32.IsWindow(hwnd):
        return None
    rc = RECT()
    if user32.GetWindowRect(hwnd, ctypes.byref(rc)):
        return int(rc.left), int(rc.top)
    return None


def xy_to_custom_pct(x: int, y: int, geom: dict[str, Any]) -> tuple[float, float]:
    tl, tt, tr, tb = geom.get("target_rect", (0, 0, 1920, 1080))
    pw = int(geom.get("width", 360))
    ph = int(geom.get("height", 720))
    avail_w = max(1, (int(tr) - int(tl)) - pw)
    avail_h = max(1, (int(tb) - int(tt)) - ph)
    xp = round(max(-4.0, min(5.0, (int(x) - int(tl)) / avail_w)), 4)
    yp = round(max(-4.0, min(5.0, (int(y) - int(tt)) / avail_h)), 4)
    return xp, yp


def compute_phone_geometry(
    anchor_mode: str = "auto",
    scale: float = 1.0,
    custom_x_pct: float | None = None,
    custom_y_pct: float | None = None,
) -> dict[str, Any]:
    """
    Compute exact physical pixel size and open/peek/hidden positions for the
    slide-up smartphone overlay.
    """
    ace_hwnd, ace_rect, detected_mode = find_ace_window()
    target = ace_rect or get_primary_monitor_rect()
    monitors = list_monitors()

    if anchor_mode.startswith("monitor:"):
        try:
            idx = int(anchor_mode.split(":", 1)[1])
            if 0 <= idx < len(monitors):
                m = monitors[idx]
                target = ScreenRect(m["left"], m["top"], m["right"], m["bottom"])
        except ValueError:
            pass
    elif anchor_mode in ("auto", "custom") and target.aspect >= 3.2:
        # Automatically clamp onto the center screen on Nvidia Surround / Eyefinity triples
        third = target.width // 3
        target = ScreenRect(target.left + third, target.top, target.left + third * 2, target.bottom)

    clamped_scale = max(0.7, min(1.4, float(scale)))
    # Target ~57% of viewport height with classic 1:2.02 modern phone aspect ratio
    phone_h = int(round(max(480, min(target.height * 0.86, target.height * 0.57 * clamped_scale))))
    phone_w = int(round(phone_h * 0.495))
    margin_x = max(18, int(round(target.height * 0.026)))
    margin_y = max(16, int(round(target.height * 0.024)))
    corner_radius = max(28, int(round(phone_w * 0.132)))
    peek_visible = max(78, int(round(phone_h * 0.145)))

    slide_bottom = target.bottom
    if anchor_mode == "custom" and custom_x_pct is not None and custom_y_pct is not None:
        avail_w = max(1, target.width - phone_w)
        avail_h = max(1, target.height - phone_h)
        raw_x = int(round(target.left + float(custom_x_pct) * avail_w))
        raw_y = int(round(target.top + float(custom_y_pct) * avail_h))
        vs = get_virtual_screen_rect()
        x = max(vs.left, min(vs.right - phone_w, raw_x))
        y_open = max(vs.top, min(vs.bottom - phone_h, raw_y))
        cx = x + phone_w // 2
        cy = y_open + phone_h // 2
        for m in monitors:
            if m["left"] <= cx < m["right"] and m["top"] <= cy < m["bottom"]:
                slide_bottom = int(m["bottom"])
                break
    elif anchor_mode == "full_right":
        x = target.right - phone_w - margin_x
        y_open = target.bottom - phone_h - margin_y
    else:
        x = target.left + margin_x
        y_open = target.bottom - phone_h - margin_y

    y_peek = slide_bottom - peek_visible
    y_hidden = slide_bottom + 24

    return {
        "ace_hwnd": ace_hwnd,
        "detected_mode": detected_mode,
        "target_rect": (int(target.left), int(target.top), int(target.right), int(target.bottom)),
        "x": int(x),
        "width": int(phone_w),
        "height": int(phone_h),
        "y_open": int(y_open),
        "y_peek": int(y_peek),
        "y_hidden": int(y_hidden),
        "corner_radius": int(corner_radius),
        "monitors": monitors,
    }


def apply_phone_window_styles(
    hwnd: int,
    width: int,
    height: int,
    corner_radius: int,
    *,
    click_through: bool,
    opacity: float = 0.98,
) -> None:
    """Apply always-on-top, toolwindow, optional click-through + rounded bezel clipping."""
    if not hwnd or not user32.IsWindow(hwnd):
        return

    ex = _get_exstyle(hwnd)
    ex |= WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_LAYERED
    ex &= ~WS_EX_APPWINDOW
    if click_through:
        ex |= WS_EX_TRANSPARENT | WS_EX_NOACTIVATE
    else:
        ex &= ~(WS_EX_TRANSPARENT | WS_EX_NOACTIVATE)
    _set_exstyle(hwnd, ex)

    alpha = max(80, min(255, int(round(opacity * 255))))
    user32.SetLayeredWindowAttributes(hwnd, 0, alpha, LWA_ALPHA)

    # Disable Windows 10/11 DWM square drop-shadow, Mica backdrop & border so rounded phone corners clip cleanly
    if dwmapi is not None:
        for attr, val in (
            (DWMWA_NCRENDERING_POLICY, DWMNCRP_DISABLED),
            (DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND),
            (DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE),
            (DWMWA_SYSTEMBACKDROP_TYPE, DWMSBT_NONE),
        ):
            try:
                cval = wintypes.DWORD(val)
                dwmapi.DwmSetWindowAttribute(hwnd, attr, ctypes.byref(cval), ctypes.sizeof(cval))
            except Exception:
                pass

    # Crisp titanium rounded-corner clipping matching CSS border-radius (calc(100vw * 0.132))
    rc = RECT()
    if user32.GetWindowRect(hwnd, ctypes.byref(rc)) and (rc.right - rc.left) > 40 and (rc.bottom - rc.top) > 40:
        w_clip = int(rc.right - rc.left)
        h_clip = int(rc.bottom - rc.top)
        eff_r = max(28, int(round(w_clip * 0.132)))
    else:
        w_clip = max(1, int(width))
        h_clip = max(1, int(height))
        eff_r = max(28, int(corner_radius))
    diam = max(4, eff_r * 2)
    rgn = gdi32.CreateRoundRectRgn(0, 0, w_clip + 1, h_clip + 1, diam, diam)
    if rgn:
        # Windows takes ownership of rgn when SetWindowRgn succeeds (non-zero)
        if not user32.SetWindowRgn(hwnd, rgn, True):
            gdi32.DeleteObject(rgn)

    user32.SetWindowPos(
        hwnd,
        HWND_TOPMOST,
        0,
        0,
        0,
        0,
        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
    )


def move_phone_window(hwnd: int, x: int, y: int, width: int, height: int, *, show: bool, activate: bool = False) -> None:
    if not hwnd or not user32.IsWindow(hwnd):
        return
    flags = SWP_SHOWWINDOW if show else SWP_HIDEWINDOW
    if not activate:
        flags |= SWP_NOACTIVATE
    user32.SetWindowPos(hwnd, HWND_TOPMOST, int(x), int(y), int(width), int(height), flags)


def keep_topmost(hwnd: int) -> None:
    if not hwnd or not user32.IsWindow(hwnd):
        return
    user32.SetWindowPos(
        hwnd,
        HWND_TOPMOST,
        0,
        0,
        0,
        0,
        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
    )


def restore_focus_to_window(hwnd: int | None) -> None:
    if hwnd and user32.IsWindow(hwnd) and user32.IsWindowVisible(hwnd):
        user32.SetForegroundWindow(hwnd)


def is_ace_or_overlay_foreground(overlay_hwnd: int) -> bool:
    """
    Return True only when AssettoCorsaEVO.exe or our own EifelOS overlay window
    (including child WebView2 surfaces) holds Windows foreground focus.
    """
    fg = user32.GetForegroundWindow()
    if not fg:
        return False
    fg_int = int(fg)
    if overlay_hwnd:
        if fg_int == overlay_hwnd:
            return True
        root = user32.GetAncestor(fg, GA_ROOT)
        if root and int(root) == overlay_hwnd:
            return True
        owner_root = user32.GetAncestor(fg, GA_ROOTOWNER)
        if owner_root and int(owner_root) == overlay_hwnd:
            return True
    pid = wintypes.DWORD(0)
    user32.GetWindowThreadProcessId(fg, ctypes.byref(pid))
    if not pid.value:
        return False
    return _get_exe_basename(pid.value) in TARGET_EXE_NAMES
