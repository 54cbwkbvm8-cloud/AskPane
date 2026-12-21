//! A single bounded snapshot of a monitor in the caller's interactive desktop.
use crate::{capture_pixels::Bounds, error::Error};
use image::RgbImage;
use std::{
    cell::Cell,
    ptr::null_mut,
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
    Graphics::{
        Dwm::{
            DwmFlush, DwmGetCompositionTimingInfo, DwmSetWindowAttribute,
            DWMWA_TRANSITIONS_FORCEDISABLED, DWM_TIMING_INFO,
        },
        Gdi::{
            BitBlt, ClientToScreen, CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject,
            GdiFlush, GetDC, GetMonitorInfoW, MonitorFromWindow, ReleaseDC, SelectObject,
            BITMAPINFO, BI_RGB, CAPTUREBLT, DIB_RGB_COLORS, HDC, HGDIOBJ, MONITORINFO,
            MONITOR_DEFAULTTONULL, SRCCOPY,
        },
    },
    System::{
        StationsAndDesktops::{
            CloseDesktop, GetUserObjectInformationW, OpenInputDesktop, DESKTOP_READOBJECTS,
            UOI_NAME,
        },
        Threading::GetCurrentThreadId,
    },
    UI::WindowsAndMessaging::{
        CallNextHookEx, FindWindowExW, GetClientRect, GetForegroundWindow, GetWindow,
        GetWindowDisplayAffinity, GetWindowThreadProcessId, IsWindowVisible, MessageBoxW,
        SetWindowDisplayAffinity, SetWindowsHookExW, UnhookWindowsHookEx, GW_OWNER, HCBT_ACTIVATE,
        IDOK, MB_DEFBUTTON2, MB_ICONINFORMATION, MB_OKCANCEL, WDA_EXCLUDEFROMCAPTURE, WH_CBT,
    },
};

fn disable_transitions(hwnd: HWND, disabled: bool) -> Result<(), Error> {
    let value = i32::from(disabled);
    let result = unsafe {
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_TRANSITIONS_FORCEDISABLED as u32,
            (&value as *const i32).cast(),
            std::mem::size_of_val(&value) as u32,
        )
    };
    if result < 0 {
        Err(Error::CaptureTarget)
    } else {
        Ok(())
    }
}

pub struct CaptureProtection {
    hwnd: isize,
    affinity: Option<u32>,
}

impl CaptureProtection {
    pub fn new(hwnd: isize) -> Result<Self, Error> {
        disable_transitions(hwnd as _, true)?;
        let mut old = 0;
        let affinity = unsafe {
            (GetWindowDisplayAffinity(hwnd as _, &mut old) != 0
                && SetWindowDisplayAffinity(hwnd as _, WDA_EXCLUDEFROMCAPTURE) != 0)
                .then_some(old)
        };
        Ok(Self { hwnd, affinity })
    }
}

impl Drop for CaptureProtection {
    fn drop(&mut self) {
        if let Some(affinity) = self.affinity {
            unsafe { SetWindowDisplayAffinity(self.hwnd as _, affinity) };
        }
        let _ = disable_transitions(self.hwnd as _, false);
    }
}

thread_local! {
    static CAPTURE_CONSENT: Cell<(isize, bool)> = const { Cell::new((0, false)) };
}

unsafe extern "system" fn consent_activation(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HCBT_ACTIVATE as i32 {
        let hwnd = wparam as HWND;
        CAPTURE_CONSENT.with(|consent| {
            let (owner, protected) = consent.get();
            if !protected
                && owner != 0
                && unsafe { GetWindow(hwnd, GW_OWNER) } as isize == owner
                && disable_transitions(hwnd, true).is_ok()
            {
                // This thread's own native dialog is destroyed on dismissal.
                unsafe { SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE) };
                consent.set((owner, true));
            }
        });
    }
    unsafe { CallNextHookEx(null_mut(), code, wparam, lparam) }
}

pub fn request_consent(owner: isize) -> Result<bool, Error> {
    local_consent(
        owner,
        "屏幕截图",
        "允许捕获所选屏幕？截图只用于本地预览，保存在内存中。请确认画面适合截取。",
    )
}

pub fn local_consent(owner: isize, action: &str, message: &str) -> Result<bool, Error> {
    let title: Vec<u16> = format!("AskPane · {action}\0").encode_utf16().collect();
    let description: Vec<u16> = format!("{message}\0").encode_utf16().collect();
    CAPTURE_CONSENT.with(|consent| consent.set((owner, false)));
    // Only observe activation on the calling thread while its own modal
    // prompt exists. Unhook before this worker is returned to the pool.
    let hook = unsafe {
        SetWindowsHookExW(
            WH_CBT,
            Some(consent_activation),
            null_mut(),
            GetCurrentThreadId(),
        )
    };
    if hook.is_null() {
        CAPTURE_CONSENT.with(|consent| consent.set((0, false)));
        return Err(Error::CaptureTarget);
    }
    let result = unsafe {
        MessageBoxW(
            owner as _,
            description.as_ptr(),
            title.as_ptr(),
            MB_OKCANCEL | MB_ICONINFORMATION | MB_DEFBUTTON2,
        )
    };
    unsafe { UnhookWindowsHookEx(hook) };
    let (_, protected) = CAPTURE_CONSENT.with(|consent| consent.replace((0, false)));
    if result == IDOK && !protected {
        return Err(Error::CaptureTarget);
    }
    Ok(result == IDOK)
}

pub fn foreground() -> HWND {
    unsafe { GetForegroundWindow() }
}

pub fn visible(hwnd: HWND) -> bool {
    !hwnd.is_null() && unsafe { IsWindowVisible(hwnd) != 0 }
}

pub fn client_bounds(hwnd: HWND) -> Option<Bounds> {
    let mut rect = RECT::default();
    let mut origin = POINT::default();
    if unsafe { GetClientRect(hwnd, &mut rect) == 0 || ClientToScreen(hwnd, &mut origin) == 0 } {
        return None;
    }
    Some(Bounds {
        x: origin.x,
        y: origin.y,
        width: rect.right.checked_sub(rect.left)?.try_into().ok()?,
        height: rect.bottom.checked_sub(rect.top)?.try_into().ok()?,
    })
}

pub fn foreground_monitor() -> Option<Bounds> {
    let monitor = unsafe { MonitorFromWindow(foreground(), MONITOR_DEFAULTTONULL) };
    if monitor.is_null() {
        return None;
    }
    let mut info = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    if unsafe { GetMonitorInfoW(monitor, &mut info) } == 0 {
        return None;
    }
    let RECT {
        left,
        top,
        right,
        bottom,
    } = info.rcMonitor;
    Some(Bounds {
        x: left,
        y: top,
        width: right.checked_sub(left)?.try_into().ok()?,
        height: bottom.checked_sub(top)?.try_into().ok()?,
    })
}

fn default_input_desktop() -> bool {
    // Do not capture or switch to the secure desktop. The same check is made
    // after copying, so a transition discards the provisional pixels.
    let input = unsafe { OpenInputDesktop(0, 0, DESKTOP_READOBJECTS) };
    if input.is_null() {
        return false;
    }
    let mut name = [0_u16; 64];
    let mut bytes = 0;
    let valid = unsafe {
        let ok = GetUserObjectInformationW(
            input,
            UOI_NAME,
            name.as_mut_ptr().cast(),
            std::mem::size_of_val(&name) as u32,
            &mut bytes,
        ) != 0;
        CloseDesktop(input);
        ok
    };
    valid
        && name
            .split(|ch| *ch == 0)
            .next()
            .is_some_and(|value| String::from_utf16_lossy(value).eq_ignore_ascii_case("Default"))
}

struct Screen(HDC);
impl Drop for Screen {
    fn drop(&mut self) {
        unsafe { ReleaseDC(null_mut(), self.0) };
    }
}

struct Canvas(HDC);
impl Drop for Canvas {
    fn drop(&mut self) {
        unsafe { DeleteDC(self.0) };
    }
}

struct Bitmap(HGDIOBJ);
impl Drop for Bitmap {
    fn drop(&mut self) {
        unsafe { DeleteObject(self.0) };
    }
}

pub fn compositor_refresh() -> Result<u64, Error> {
    // DWM_TIMING_INFO is a C structure with a required size field.
    let mut timing: DWM_TIMING_INFO = unsafe { std::mem::zeroed() };
    timing.cbSize = std::mem::size_of::<DWM_TIMING_INFO>() as u32;
    if unsafe { DwmGetCompositionTimingInfo(null_mut(), &mut timing) } < 0 {
        return Err(Error::CaptureTarget);
    }
    // Some virtual displays do not populate cFrameDisplayed. The global
    // refresh counter is available even when that presentation ID is zero.
    Ok(timing.cRefresh)
}

pub fn flush_compositor(previous: u64) -> Result<(), Error> {
    if unsafe { DwmFlush() } < 0 {
        return Err(Error::CaptureTarget);
    }
    // A flush only observes this process. Require the compositor refresh to
    // advance as well as the caller's independent HWND visibility check.
    let started = Instant::now();
    while compositor_refresh()? <= previous {
        if started.elapsed() >= Duration::from_secs(1) {
            return Err(Error::Timeout);
        }
        thread::sleep(Duration::from_millis(8));
    }
    Ok(())
}

pub fn snapshot(bounds: Bounds) -> Result<RgbImage, Error> {
    let pixels = bounds.check()?;
    if !default_input_desktop() {
        return Err(Error::CaptureTarget);
    }
    let width = bounds.width as i32;
    let height = bounds.height as i32;
    let screen = unsafe { GetDC(null_mut()) };
    if screen.is_null() {
        return Err(Error::CaptureTarget);
    }
    let screen = Screen(screen);
    let dc = unsafe { CreateCompatibleDC(screen.0) };
    if dc.is_null() {
        return Err(Error::CaptureTarget);
    }
    let canvas = Canvas(dc);
    let mut info = BITMAPINFO::default();
    info.bmiHeader.biSize = std::mem::size_of_val(&info.bmiHeader) as u32;
    info.bmiHeader.biWidth = width;
    info.bmiHeader.biHeight = -height;
    info.bmiHeader.biPlanes = 1;
    info.bmiHeader.biBitCount = 32;
    info.bmiHeader.biCompression = BI_RGB;
    let mut data = null_mut();
    let handle =
        unsafe { CreateDIBSection(screen.0, &info, DIB_RGB_COLORS, &mut data, null_mut(), 0) };
    if handle.is_null() {
        return Err(Error::CaptureTarget);
    }
    let bitmap = Bitmap(handle);
    if data.is_null() {
        return Err(Error::CaptureTarget);
    }
    let previous = unsafe { SelectObject(canvas.0, bitmap.0) };
    if previous.is_null() || previous == std::ptr::without_provenance_mut(usize::MAX) {
        return Err(Error::CaptureTarget);
    }
    // The top-down DIB holds tightly packed BGRA rows. Restore the selected
    // object before Bitmap is dropped, including a failed copy.
    let copied = unsafe {
        let valid = BitBlt(
            canvas.0,
            0,
            0,
            width,
            height,
            screen.0,
            bounds.x,
            bounds.y,
            SRCCOPY | CAPTUREBLT,
        ) != 0
            && GdiFlush() != 0;
        SelectObject(canvas.0, previous);
        valid
    };
    if !copied || !default_input_desktop() {
        return Err(Error::CaptureTarget);
    }
    let bgra = unsafe { std::slice::from_raw_parts(data.cast::<u8>().cast_const(), pixels * 4) };
    let mut rgb = Vec::with_capacity(pixels * 3);
    for pixel in bgra.as_chunks::<4>().0 {
        rgb.extend_from_slice(&[pixel[2], pixel[1], pixel[0]]);
    }
    if rgb.iter().all(|channel| *channel == 0) {
        return Err(Error::CaptureTarget);
    }
    RgbImage::from_raw(bounds.width, bounds.height, rgb).ok_or(Error::CaptureTarget)
}

pub fn unowned_pet(expected: Option<u32>) -> bool {
    let title: Vec<u16> = "NaiwaDesktop.Source.v1\0".encode_utf16().collect();
    let mut found = null_mut();
    loop {
        found = unsafe { FindWindowExW(null_mut(), found, std::ptr::null(), title.as_ptr()) };
        if found.is_null() {
            return false;
        }
        let mut pid = 0;
        if unsafe { GetWindowThreadProcessId(found, &mut pid) } == 0 || Some(pid) != expected {
            return true;
        }
    }
}
