"""Exercise native screenshot consent, screen geometry, and trusted pet restoration."""
from contextlib import contextmanager
import ctypes
import os
from pathlib import Path
import random
import runpy
from threading import Event, Thread
import time

from PIL import ImageGrab

COLORS = ((226, 60, 72), (48, 148, 87), (53, 92, 199), (238, 182, 43))
own_window_mouse = runpy.run_path(str(Path(__file__).with_name('native-navigation-audit.py')))['own_window_mouse']


@contextmanager
def synthetic_desktop(smoke, app, *, study=False):
    user, w = smoke.user, smoke.w
    assert user.GetSystemMetrics(80) == 1, 'The pixel fixture requires one synthetic test display'
    monitor = user.MonitorFromWindow(app, 2)
    info = smoke.MonitorInfo()
    info.size = ctypes.sizeof(info)
    assert monitor and user.GetMonitorInfoW(monitor, ctypes.byref(info))
    left, top = info.monitor.left, info.monitor.top
    width, height = info.monitor.right - left, info.monitor.bottom - top
    fixture, started, painted = [], Event(), Event()
    callback = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, w.HWND, w.UINT, w.WPARAM, w.LPARAM)

    class Paint(ctypes.Structure):
        _fields_ = [('dc', w.HDC), ('erase', w.BOOL), ('rect', w.RECT), ('restore', w.BOOL),
                    ('update', w.BOOL), ('reserved', ctypes.c_byte * 32)]

    class WindowClass(ctypes.Structure):
        _fields_ = [('style', w.UINT), ('callback', callback), ('class_extra', ctypes.c_int),
                    ('window_extra', ctypes.c_int), ('instance', w.HINSTANCE), ('icon', w.HICON),
                    ('cursor', w.HANDLE), ('brush', w.HBRUSH), ('menu', w.LPCWSTR), ('name', w.LPCWSTR)]

    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.GetModuleHandleW.argtypes = (w.LPCWSTR,)
    kernel.GetModuleHandleW.restype = w.HMODULE
    gdi = ctypes.WinDLL('gdi32', use_last_error=True)
    gdi.CreateSolidBrush.argtypes = (w.DWORD,)
    gdi.CreateSolidBrush.restype = w.HBRUSH
    gdi.DeleteObject.argtypes = (w.HANDLE,)
    user.BeginPaint.argtypes = (w.HWND, ctypes.POINTER(Paint))
    user.BeginPaint.restype = w.HDC
    user.EndPaint.argtypes = (w.HWND, ctypes.POINTER(Paint))
    user.RedrawWindow.argtypes = (w.HWND, ctypes.POINTER(w.RECT), w.HANDLE, w.UINT)
    user.FillRect.argtypes = (w.HDC, ctypes.POINTER(w.RECT), w.HBRUSH)
    user.RegisterClassW.argtypes = (ctypes.POINTER(WindowClass),)
    user.DefWindowProcW.argtypes = (w.HWND, w.UINT, w.WPARAM, w.LPARAM)
    user.DefWindowProcW.restype = ctypes.c_ssize_t
    user.GetMessageW.argtypes = (ctypes.POINTER(w.MSG), w.HWND, w.UINT, w.UINT)
    user.GetMessageW.restype = ctypes.c_int

    @callback
    def procedure(hwnd, message, a, b):
        if message == 0x000F:
            ps = Paint()
            dc = user.BeginPaint(hwnd, ctypes.byref(ps))
            complete = bool(dc)
            for index, (red, green, blue) in enumerate(COLORS):
                x1, x2 = (0, width // 2) if index % 2 == 0 else (width // 2, width)
                y1, y2 = (0, height // 2) if index < 2 else (height // 2, height)
                brush = gdi.CreateSolidBrush(red | green << 8 | blue << 16)
                if not brush:
                    complete = False
                    break
                try:
                    if not user.FillRect(dc, ctypes.byref(w.RECT(x1, y1, x2, y2)), brush):
                        complete = False
                finally:
                    gdi.DeleteObject(brush)
            if study:
                # A known high-contrast question, drawn before any screen read.
                gdi.CreateFontW.argtypes = (ctypes.c_int,) * 13 + (w.LPCWSTR,)
                gdi.CreateFontW.restype = w.HANDLE
                gdi.SelectObject.argtypes = (w.HDC, w.HANDLE)
                gdi.SelectObject.restype = w.HANDLE
                gdi.TextOutW.argtypes = (w.HDC, ctypes.c_int, ctypes.c_int, w.LPCWSTR, ctypes.c_int)
                font = gdi.CreateFontW(-48, 0, 0, 0, 500, 0, 0, 0, 1, 0, 0, 3, 0, 'Microsoft YaHei')
                old = gdi.SelectObject(dc, font)
                try:
                    for row, line in enumerate(('数学练习 Math', 'x = 24, y = 36', '求 x + y')):
                        complete &= bool(gdi.TextOutW(dc, 80, 100 + 72 * row, line, len(line)))
                finally:
                    gdi.SelectObject(dc, old)
                    gdi.DeleteObject(font)
            flushed = gdi.GdiFlush()
            if user.EndPaint(hwnd, ctypes.byref(ps)) and complete and flushed:
                painted.set()
            return 0
        if message == 0x0002:
            user.PostQuitMessage(0)
            return 0
        return user.DefWindowProcW(hwnd, message, a, b)

    def own_window():
        instance = kernel.GetModuleHandleW(None)
        title = f'NaiwaM5SyntheticDesktop{os.getpid()}'
        wc = WindowClass(callback=procedure, instance=instance, name=title)
        if not user.RegisterClassW(ctypes.byref(wc)):
            started.set()
            return
        handle = user.CreateWindowExW(0x08000088, title, title, 0x80000000, left, top,
                                     width, height, None, None, instance, None)
        if handle:
            fixture.append(handle)
        started.set()
        if handle:
            msg = w.MSG()
            while user.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
                user.DispatchMessageW(ctypes.byref(msg))

    thread = Thread(target=own_window, daemon=True)
    thread.start()
    assert started.wait(5) and fixture, 'Synthetic screen did not open'
    try:
        # Present the synthetic window in front first. A newly exposed HWND
        # can still contain the previous desktop frame until WM_PAINT completes.
        assert user.SetWindowPos(fixture[0], -1, left, top, width, height, 0x0050)
        painted.clear()
        assert user.RedrawWindow(fixture[0], None, None, 0x0101)  # INVALIDATE | UPDATENOW
        assert painted.wait(2), 'The synthetic surface never completed its GDI paint'
        yield fixture[0], (left, top, width, height)
    finally:
        user.PostMessageW(fixture[0], 0x0010, 0, 0)
        thread.join(5)
        assert not thread.is_alive(), 'Synthetic screen did not close'


def safe_cover(smoke, fixture, bounds, allowed):
    left, top, width, height = bounds
    actual = smoke.rect(fixture)
    assert actual == (left, top, left + width, top + height), (
        f'Physical surface is not aligned: actual={actual}, monitor={bounds}')
    # Verify the complete z-order before capture. A stray small window can
    # evade the later sample grid even while covering sensitive pixels.
    user, w = smoke.user, smoke.w
    user.GetTopWindow.argtypes = (w.HWND,)
    user.GetTopWindow.restype = w.HWND
    user.GetWindow.argtypes = (w.HWND, w.UINT)
    user.GetWindow.restype = w.HWND
    dwm = ctypes.WinDLL('dwmapi', use_last_error=True)
    dwm.DwmGetWindowAttribute.argtypes = (w.HWND, w.DWORD, ctypes.c_void_p, w.DWORD)
    current = user.GetTopWindow(None)
    visited = set()
    while current and current != fixture:
        assert current not in visited, 'The synthetic screen z-order changed during validation'
        visited.add(current)
        if current not in allowed and user.IsWindowVisible(current) and not user.IsIconic(current):
            cloaked = w.DWORD()
            dwm.DwmGetWindowAttribute(current, 14, ctypes.byref(cloaked), ctypes.sizeof(cloaked))
            rectangle = w.RECT()
            if not cloaked.value and user.GetWindowRect(current, ctypes.byref(rectangle)):
                assert not (max(left, rectangle.left) < min(left + width, rectangle.right)
                            and max(top, rectangle.top) < min(top + height, rectangle.bottom)), (
                    'An unrelated window intersected the synthetic capture screen')
        current = user.GetWindow(current, 2)
    assert current == fixture, 'The synthetic screen was lost from the active z-order'

    for nx in (.02, .10, .28, .50, .72, .90, .98):
        for ny in (.02, .10, .28, .50, .72, .90, .98):
            root = smoke.root_hit((left + round(width * nx), top + round(height * ny)))
            assert root in allowed, 'Another window covered the synthetic capture screen'


def accept_consent(api, pid, approve):
    smoke = api.smoke
    user, w = smoke.user, smoke.w
    user.GetDlgItem.argtypes = (w.HWND, ctypes.c_int)
    user.GetDlgItem.restype = w.HWND
    user.IsWindowEnabled.argtypes = (w.HWND,)
    control = 1 if approve else 2
    last = None

    def ready():
        nonlocal last
        dialog = smoke.find('奶蛙的荣光 · 屏幕截图', pid)
        button = user.GetDlgItem(dialog, control) if dialog else None
        state = (bool(dialog), bool(dialog and user.IsWindowVisible(dialog)),
                 bool(dialog and user.GetForegroundWindow() == dialog),
                 bool(button and user.IsWindowVisible(button) and user.IsWindowEnabled(button)))
        if state != last:
            api.event('m5_capture_step', step='consent_readiness', exists=state[0], visible=state[1],
                      foreground=state[2], button_ready=state[3])
            last = state
        return (dialog, button) if all(state) else None

    dialog, button = smoke.wait_for(ready, 'The owned native consent did not become visible and active')
    x1, y1, x2, y2 = smoke.rect(button)
    hit = smoke.root_hit(((x1 + x2) // 2, (y1 + y2) // 2))
    api.event('m5_capture_step', step='consent', target_pid=pid, hit_pid=smoke.hwnd_pid(hit),
              foreground_is_dialog=user.GetForegroundWindow() == dialog)
    assert hit == dialog, 'The native consent button was covered'
    smoke.checkpoint()
    assert (user.GetForegroundWindow() == dialog and user.GetDlgItem(dialog, control) == button
            and smoke.hwnd_pid(button) == pid), 'Native consent lost ownership before activation'
    # BM_CLICK invokes the verified Windows control even when a pointer move
    # would reawaken a third-party overlay. The region drag stays SendInput.
    user.SendMessageW.argtypes = (w.HWND, w.UINT, w.WPARAM, w.LPARAM)
    user.SendMessageW.restype = ctypes.c_ssize_t
    user.SendMessageW(button, 0x00F5, 0, 0)


def drag_in_overlay(smoke, handle, bounds, seed):
    x, y, width, height = bounds
    near = [x + width * 3 // 32, y + height * 3 // 32]
    far = [x + width * 11 // 32, y + height * 11 // 32]
    if seed % 2:
        near[0], far[0] = far[0], near[0]
    if seed % 4 >= 2:
        near[1], far[1] = far[1], near[1]
    assert smoke.user.GetForegroundWindow() == handle
    assert all(smoke.root_hit(tuple(point)) == handle for point in (near, far))
    virtual_x, virtual_y, virtual_width, virtual_height = (smoke.user.GetSystemMetrics(key) for key in (76, 77, 78, 79))

    def move(point):
        return smoke.Mouse(round((point[0] - virtual_x) * 65535 / (virtual_width - 1)),
                           round((point[1] - virtual_y) * 65535 / (virtual_height - 1)),
                           0, 0xC001, 0, smoke.OWNED_POINTER_TAG)

    events = [move(near), smoke.Mouse(0, 0, 0, 2, 0, smoke.OWNED_POINTER_TAG),
              move(far), smoke.Mouse(0, 0, 0, 4, 0, smoke.OWNED_POINTER_TAG)]
    values = (smoke.Input * len(events))(*(smoke.Input(0, smoke.InputData(mouse=value)) for value in events))
    assert smoke.user.SendInput(len(values), values, ctypes.sizeof(smoke.Input)) == len(values)
    return abs(far[0] - near[0]), abs(far[1] - near[1])


def sample_pixels(smoke, surface, bounds, output=None):
    left, top, width, height = bounds
    points = [(width * x // 4, height * y // 4) for y in (1, 3) for x in (1, 3)]
    if output is not None:
        safe_cover(smoke, surface, bounds, {surface})
    hits = [smoke.root_hit((left + x, top + y)) == surface for x, y in points]
    assert all(hits), f'The expected synthetic surface missed sample hits: {hits}'
    image = ImageGrab.grab(bbox=(left, top, left + width, top + height), include_layered_windows=True,
                           all_screens=True).convert('RGB')
    if output is not None:
        image.save(output)
    return [image.getpixel(point) for point in points]


def pixel_match(actual, expected):
    return len(actual) == len(expected) and all(
        max(abs(a - b) for a, b in zip(pixel, reference)) <= 2
        for pixel, reference in zip(actual, expected))


def compare_pixels(actual, expected):
    assert pixel_match(actual, expected), f'Synthetic pixel mismatch: actual={actual}, reference={expected}'


def expected_pixels(smoke, fixture, bounds, hwnd):
    left, top, width, height = bounds
    try:
        safe_cover(smoke, fixture, bounds, {fixture})
        assert ctypes.windll.dwmapi.DwmFlush() == 0
        # A Win32 hit test can see the raised window before the compositor does.
        # Sample only the proven synthetic surface until it has been presented.
        latest = []
        def presented():
            safe_cover(smoke, fixture, bounds, {fixture})
            latest[:] = sample_pixels(smoke, fixture, bounds)
            return list(latest) if pixel_match(latest, COLORS) else None
        try:
            return smoke.wait_for(presented, 'Synthetic screen never reached the compositor', timeout=2)
        except AssertionError as error:
            raise AssertionError(f'{error}: {latest}') from error
    finally:
        assert smoke.user.SetWindowPos(fixture, hwnd, left, top, width, height, 0x0050)


def preview_color(smoke, hwnd):
    point = smoke.point('本地截图预览', hwnd)
    if not point or smoke.root_hit(point) != hwnd:
        return None
    x, y = point
    return ImageGrab.grab(bbox=(x, y, x + 1, y + 1), include_layered_windows=True,
                          all_screens=True).convert('RGB').getpixel((0, 0))


def full_preview_colors(smoke, hwnd):
    rect = smoke.point('已捕获的画面', hwnd, bounds=True)
    if not rect:
        return None
    x, y, width, height = rect
    points = [(width * a // 4, height * b // 4) for b in (1, 3) for a in (1, 3)]
    if any(smoke.root_hit((x + dx, y + dy)) != hwnd for dx, dy in points):
        return None
    image = ImageGrab.grab(bbox=(x, y, x + width, y + height), include_layered_windows=True,
                           all_screens=True).convert('RGB')
    return [image.getpixel(point) for point in points]


@contextmanager
def observe_pet_hide(smoke, pet, enabled):
    hidden, closed = Event(), Event()
    if not enabled:
        yield hidden
        return
    smoke.user.IsWindow.argtypes = (smoke.w.HWND,)

    def observe():
        while not closed.is_set():
            if smoke.user.IsWindow(pet) and not smoke.user.IsWindowVisible(pet):
                hidden.set()
                return
            closed.wait(0.005)

    observer = Thread(target=observe, daemon=True)
    observer.start()
    try:
        yield hidden
    finally:
        closed.set()
        observer.join(timeout=1)


def take_capture(api, args, hwnd, pid, pet, fixture, bounds, reference, case, iteration, *, evidence=False):
    smoke = api.smoke
    width, height = bounds[2:]

    def step(name):
        api.event('m5_capture_step', step=name, case=case, iteration=iteration, window=smoke.window_snapshot(hwnd))

    smoke.checkpoint()
    began = time.perf_counter()
    pet_before = bool(smoke.user.IsWindowVisible(pet))
    timing = {}
    step('open_capture')
    if args.production:
        smoke.keys(0x11, 0x12, 0x53 if case == 'full' else 0x41, foreground=hwnd)
        scope = '全屏截图' if case == 'full' else '区域截图'
        smoke.wait_for(lambda: smoke.point(scope, hwnd, selected=True), 'Capture shortcut opened the wrong scope')
        if case == 'region':
            assert smoke.screenshot(hwnd, args.output / 'm5-privacy.png')
    else:
        smoke.invoke_named('屏幕截图', hwnd)
    if case == 'full' and not args.production:
        api.click_owned(hwnd, '全屏截图')
        smoke.wait_for(lambda: smoke.point('全屏截图', hwnd, selected=True), 'Full screen capture scope was not selected')
    step('check_cover')
    safe_cover(smoke, fixture, bounds, {fixture, hwnd, pet})
    step('continue_capture')
    smoke.invoke_named('继续截图', hwnd)
    approved = case != 'cancel' or iteration % 2 == 1
    with observe_pet_hide(smoke, pet, pet_before and approved) as hidden:
        accept_consent(api, pid, approve=approved)
        consent_returned = time.perf_counter()
        if pet_before and approved:
            assert hidden.wait(3), 'The owned pet was never observed hidden after screenshot consent'
    pixels, captured = None, None
    if not approved:
        api.wait_text(hwnd, '屏幕截图')
        assert not smoke.find('超级奶蛙助手 · 区域截图', pid)
    elif case == 'full':
        captured = (width, height)
    else:
        step('find_overlay')
        overlay = smoke.wait_for(lambda: smoke.find('超级奶蛙助手 · 区域截图', pid), 'Native region selector did not appear')
        api.wait_text(overlay, '拖动选区，或按 Enter 选择居中区域。')
        timing['consent_to_selector_seconds'] = round(time.perf_counter() - consent_returned, 3)
        assert not smoke.user.IsWindowVisible(hwnd), 'Assistant was visible alongside its capture overlay'
        if case == 'cancel':
            smoke.keys(0x1B, foreground=overlay)
        else:
            api.event('m5_capture_step', step='overlay_geometry', overlay_bounds=smoke.rect(overlay),
                      monitor_bounds=bounds, overlay_dpi=smoke.user.GetDpiForWindow(overlay),
                      overlay_foreground=smoke.user.GetForegroundWindow() == overlay)
            step('check_pixels')
            pixels = sample_pixels(smoke, overlay, bounds,
                                   args.output / 'm5-synthetic-overlay.png' if evidence else None)
            compare_pixels(pixels, reference)
            with own_window_mouse(smoke, overlay) as observations:
                def verify_pointer():
                    origins = [row['origin'] for row in list(observations)]
                    assert origins == ['tagged_probe'], 'The region drag was not uniquely attributable'
                    assert smoke.user.GetForegroundWindow() == overlay, 'Selection lost the owned foreground'

                try:
                    captured = drag_in_overlay(smoke, overlay, bounds, iteration - 1)
                    step('verify_selection_dimensions')
                    api.wait_text(overlay, f'{captured[0]} × {captured[1]} 像素')
                    verify_pointer()
                    if evidence:
                        sample_pixels(smoke, overlay, bounds, args.output / 'm5-selected-region.png')
                    step('commit_crop')
                    verify_pointer()
                    smoke.invoke_named('确认选区', overlay)
                finally:
                    origins = [row['origin'] for row in list(observations)]
                    api.event('m5_capture_step', step='drag_identity', origins=origins,
                              overlay_alive=bool(smoke.user.IsWindowVisible(overlay)))
                    if 'unmarked' in origins:
                        api.event('m5_nav_calibration', tagged='tagged_probe' in origins, under_test=True)
                        api.event('m5_nav_interference', origin='unmarked', foreground_owned=True)
                        raise RuntimeError('Unexpected input inside the owned region selector')
        smoke.wait_for(lambda: not smoke.user.IsWindowVisible(overlay)
                       and smoke.user.IsWindowVisible(hwnd), 'Capture did not restore the owned window')
    smoke.wait_for(lambda: bool(smoke.user.IsWindowVisible(pet)) == pet_before,
                   'Capture changed the original pet visibility')
    if captured:
        step('preview_expected')
        api.wait_text(hwnd, f'截图预览 {captured[0]} × {captured[1]} 像素')
        timing['consent_to_preview_seconds'] = round(time.perf_counter() - consent_returned, 3)
        if case == 'region':
            crop_pixel = smoke.wait_for(lambda: (color if (color := preview_color(smoke, hwnd))
                                                 and pixel_match([color], [reference[0]]) else None),
                                        'The crop preview did not show the expected source pixels')
            api.event('m5_capture_step', step='crop_pixel', actual=crop_pixel, reference=reference[0])
        elif case == 'full':
            api.click_owned(hwnd, '查看截图')
            pixels = smoke.wait_for(lambda: (colors if (colors := full_preview_colors(smoke, hwnd))
                                             and pixel_match(colors, reference) else None),
                                    'The expanded full-screen preview did not match its four source colors')
            api.event('m5_capture_step', step='full_preview_pixels', actual=pixels, reference=reference)
        if evidence:
            assert smoke.screenshot(hwnd, args.output / f'm5-{case}-preview.png')
        if case == 'full':
            smoke.keys(0x1B, foreground=hwnd)
            smoke.wait_for(lambda: not api.present(hwnd, '已捕获的画面'), 'Full screen preview did not close')
        step('clear_preview')
        smoke.invoke_named('移除截图', hwnd)
        smoke.wait_for(lambda: not api.present(hwnd, '查看截图'), 'Deleted capture remained visible')
    else:
        # HWND restoration can precede WebView2 settling the cancelled
        # command. The modal masks the chat and its toolbar while pending.
        # Require positive input readiness before counting this cancellation.
        last_state = None

        def cancel_settled():
            nonlocal last_state
            dialog = bool(api.present(hwnd, '继续截图'))
            ready = bool(not dialog and smoke.point('输入你的问题', hwnd, clickable=True))
            state = (dialog, ready)
            if state != last_state:
                api.event('m5_capture_step', step='cancel_ui', iteration=iteration,
                          dialog=dialog, editor=ready, consent=approved, window=smoke.window_snapshot(hwnd))
                last_state = state
            return ready and smoke.find(pid=pid) == hwnd and smoke.user.IsWindowVisible(hwnd)

        smoke.wait_for(cancel_settled, 'Capture cancellation did not return to the owned editor')
        assert not api.present(hwnd, '查看截图'), 'Cancelled capture left a screenshot in the composer'
        if args.production:
            assert smoke.screenshot(hwnd, args.output / 'm5-cancelled.png')
    return dict(dpi=smoke.user.GetDpiForWindow(hwnd), elapsed_seconds=round(time.perf_counter() - began, 3),
                pet_restored=True, pet_was_visible=pet_before, pet_hidden_observed=hidden.is_set(),
                consent=approved, capture_size=captured,
                actual_pixels=pixels, **timing)


def gui_objects(smoke, perf, process, sample):
    query = smoke.user.GetGuiResources
    query.argtypes = (smoke.w.HANDLE, smoke.w.DWORD)
    query.restype = smoke.w.DWORD
    handle = perf.kernel.OpenProcess(0x0400, False, process)
    if not handle:
        return None
    try:
        created, exited, kernel, user = (smoke.w.FILETIME() for _ in range(4))
        if not perf.kernel.GetProcessTimes(handle, *(ctypes.byref(field) for field in (created, exited, kernel, user))):
            return None
        if perf.filetime(created) != sample.get('created'):
            return None
        counts = {}
        for name, flag in (('gdi', 0), ('user', 1)):
            ctypes.set_last_error(0)
            value = query(handle, flag)
            counts[name] = value if value or not ctypes.get_last_error() else None
        return counts
    finally:
        perf.kernel.CloseHandle(handle)


def integrated_step(api, hwnd, pid, pet, calls, iteration):
    smoke, stability = api.smoke, api.stability
    action = ('shortcut', 'compact', 'tray', 'pet_visibility', 'appearance', 'chat')[iteration % 6]
    if action == 'shortcut':
        stability.hotkey_state(hwnd, False)
        stability.hotkey_state(hwnd, True)
    elif action == 'compact':
        stability.compact_checks(hwnd)
    elif action == 'tray':
        assert smoke.minimize_restore_checks(hwnd, restore_from_tray=pid, atomic=True) == 'brand'
    elif action == 'pet_visibility':
        shown = bool(smoke.user.IsWindowVisible(pet))
        smoke.keys(0x11, 0x12, 0x42)
        smoke.wait_for(lambda: bool(smoke.user.IsWindowVisible(pet)) != shown,
                       'Pet shortcut did not change the trusted window')
    elif action == 'appearance':
        stability.select_theme(hwnd, '浅色' if (iteration // 6) % 2 == 0 else '深色')
        stability.navigate(hwnd, '当前对话', lambda: stability.chat_active(hwnd), 'Chat did not return after changing appearance')
    else:
        api.new_chat(hwnd, semantic=True)
        question = f'answer M5 合成综合问答 {iteration}'
        count = len(calls)
        api.submit_accessibly(hwnd, question)
        smoke.wait_for(lambda: len(calls) == count + 1, 'Integrated question did not reach the Provider')
        assert calls[-1]['messages'][-1]['content'] == question and calls[-1]['stream']
        api.wait_text(hwnd, api.SUCCESS)
    api.event('m5_interaction_step', action=action, iteration=iteration)


@contextmanager
def main_guard(smoke, event, chat_active, hwnd, pid, reader):
    # Monitor only the verified application's foreground client, including the
    # interval after a native consent refusal. The selector has its own guard.
    with own_window_mouse(smoke, hwnd) as inputs, reader(hwnd, pid):
        original = smoke.checkpoint
        blocked = False

        def guarded():
            nonlocal blocked
            original()
            unexpected = next((e for e in list(inputs) if e['origin'] == 'unmarked'), None)
            if unexpected and not blocked:
                blocked = True
                event('m5_nav_interference', origin='unmarked', foreground_owned=True,
                      moment=unexpected['moment'], window=smoke.window_snapshot(hwnd))
            if blocked:
                raise RuntimeError('External pointer input in the isolated capture workflow')

        smoke.checkpoint = guarded
        try:
            assert smoke.hwnd_pid(hwnd) == pid
            smoke.wait_for(lambda: smoke.user.GetForegroundWindow() == hwnd and chat_active(hwnd),
                           'The new WebView did not start on its owned chat page')
            target = smoke.wait_for(lambda: smoke.point('输入你的问题', hwnd, scroll=True, clickable=True),
                                    'Editor is not a clickable target')
            guarded()
            assert smoke.user.GetForegroundWindow() == hwnd and smoke.hwnd_pid(hwnd) == pid
            smoke.click_owned_control(hwnd, target)
            smoke.wait_for(lambda: any(e['origin'] == 'tagged_probe' for e in list(inputs)),
                           'No attributable editor pointer event at startup')
            event('m5_nav_calibration', tagged=True, under_test=True)
            guarded()
            yield
            guarded()
        finally:
            smoke.checkpoint = original
            event('m5_nav_pointer', recent_pointer=list(inputs))


def run(api, args, hwnd, pid, calls):
    smoke, stability, perf = api.smoke, api.stability, api.perf
    pet, duration = stability.pet_start(hwnd)
    api.event('ai_pet', connected=True, elapsed_seconds=duration)
    stability.navigate(hwnd, '当前对话', lambda: stability.chat_active(hwnd), 'Native chat did not reopen')
    api.click_owned(hwnd, '设置')
    stability.navigate(hwnd, '桌宠', lambda: api.present(hwnd, '切换显隐'), 'Pet controls could not reopen')

    def trusted_visibility(visible):
        label = '已验证身份 · 可见' if visible else '已验证身份 · 隐藏'
        return (bool(smoke.user.IsWindowVisible(pet)) == visible
                and (api.present(hwnd, label) or api.present(hwnd, label + ' · 收到可见性事件')))

    smoke.wait_for(lambda: trusted_visibility(True), 'Reopened pet settings did not reflect the owned pet')
    for visible in (False, True):
        smoke.keys(0x11, 0x12, 0x42, foreground=hwnd)
        smoke.wait_for(lambda: trusted_visibility(visible), 'Pet settings did not follow the global shortcut')
    api.event('m5_capture_step', step='pet_status_reentry_and_shortcuts')
    stability.navigate(hwnd, '当前对话', lambda: stability.chat_active(hwnd), 'Native chat did not reopen')
    with synthetic_desktop(smoke, hwnd) as (fixture, bounds):
        reference = expected_pixels(smoke, fixture, bounds, hwnd)
        api.event('m5_capture_step', step='reference_pixels', pixels=reference)
        full = args.capture_rounds == 30
        cases = [('region', n) for n in range(1, args.capture_rounds + 1)]
        cases += [('full', n) for n in range(1, 11 if full else 2)]
        cases += [('cancel', n) for n in range(1, 21 if full else 2)]
        # Shuffle operations without reordering the observable sequence per case.
        order = [item[0] for item in cases]
        if full:
            random.Random(51225).shuffle(order)
        counts = {'region': 0, 'full': 0, 'cancel': 0}
        sample = perf.tree_sample(pid), time.perf_counter(), perf.system_cpu()
        began = time.perf_counter()
        interaction_rounds = 0
        x, y, width, height = bounds
        smoke.user.ShowWindow.argtypes = (smoke.w.HWND, ctypes.c_int)

        def interaction(operation=None):
            nonlocal interaction_rounds, sample
            smoke.user.ShowWindow(fixture, 0)
            try:
                integrated_step(api, hwnd, pid, pet, calls, interaction_rounds if operation is None else operation)
                interaction_rounds += 1
                sample = stability.stats(pid, hwnd, pet, *sample)
                api.event('m5_interaction_step', action='resources', iteration=interaction_rounds,
                          host_gui_objects=gui_objects(smoke, perf, pid, sample[0].get(pid, {})),
                          pet_gui_objects=gui_objects(smoke, perf, smoke.hwnd_pid(pet),
                                                      sample[0].get(smoke.hwnd_pid(pet), {})))
            finally:
                assert smoke.user.SetWindowPos(fixture, hwnd, x, y, width, height, 0x0050)
                assert smoke.user.RedrawWindow(fixture, None, None, 0x0101)
                assert ctypes.windll.dwmapi.DwmFlush() == 0

        combinations = []
        if args.capture_rounds == 3:
            for seed in (51226, 51227, 51230):
                rng = random.Random(seed)
                operations = rng.sample(range(3), 3)
                modes = rng.sample(('region', 'full', 'cancel'), 3)
                combinations.extend(zip([seed] * 3, operations, modes))
            order = [case for _, _, case in combinations]

        for index, case in enumerate(order):
            smoke.checkpoint()
            if combinations:
                seed, operation, _ = combinations[index]
                interaction(operation)
                assert smoke.find(pid=pid) == hwnd and smoke.user.IsWindowVisible(hwnd) and not smoke.user.IsIconic(hwnd)
            assert stability.chat_active(hwnd), 'Chat unexpectedly changed between captures'
            counts[case] += 1
            iteration = counts[case]
            capture = take_capture(api, args, hwnd, pid, pet, fixture, bounds, reference, case, iteration, evidence=iteration == 1)
            if combinations:
                capture.update(seed=seed, operation=operation)
            api.event('m5_capture_round', case=case, iteration=iteration, **capture)
            if full and sum(counts.values()) % 5 == 0:
                interaction()
        if full:
            captures = sum(counts.values())
            while captures < 100 or time.perf_counter() - began < 1800:
                interaction()
                smoke.checkpoint()
                assert stability.chat_active(hwnd), 'Chat unexpectedly changed during sustained interaction'
                case = ('region', 'full', 'cancel')[interaction_rounds % 3]
                capture = take_capture(api, args, hwnd, pid, pet, fixture, bounds, reference, case, interaction_rounds)
                api.event('m5_capture_soak_step', case=case, iteration=interaction_rounds, **capture)
                captures += 1
            api.event('m5_capture_soak_done', elapsed_seconds=round(time.perf_counter() - began, 3),
                      interactions=interaction_rounds, captures=captures)
    api.click_owned(hwnd, '设置')
    stability.navigate(hwnd, '桌宠', lambda: api.present(hwnd, '切换显隐'), 'Pet controls could not reopen')
    if smoke.user.IsWindowVisible(pet):
        api.click_owned(hwnd, '切换显隐')
        smoke.wait_for(lambda: not smoke.user.IsWindowVisible(pet), 'Pet did not hide for the tray exit')


def production(api, args, hwnd, pid, pet):
    """Exercise the unpacked release using its own empty profile and no network fixture."""
    smoke, stability = api.smoke, api.stability
    user = smoke.user
    assert args.production and args.pet and args.m3 and smoke.hwnd_pid(hwnd) == pid

    def save(name):
        assert smoke.hwnd_pid(hwnd) == pid and user.GetForegroundWindow() == hwnd
        assert smoke.screenshot(hwnd, args.output / f'm5-{name}.png')

    def topmost():
        return bool(user.GetWindowLongPtrW(hwnd, -20) & smoke.TOPMOST)

    api.wait_text(hwnd, '已验证身份 · 可见')
    save('pet-before')
    stability.select_theme(hwnd, '浅色')
    for key, label, name in ((0x51, '搜题模式', 'quiz'), (0x20, '助手模式', 'assistant')):
        # Both shortcuts must navigate away from settings and commit the mode.
        stability.open_settings(hwnd)
        smoke.keys(0x11, 0x12, key, foreground=hwnd)
        smoke.wait_for(lambda: stability.chat_active(hwnd), 'Mode shortcut did not return to chat')
        api.wait_text(hwnd, label)
        save(name)
    api.compact_drawer_checks(hwnd, args.output)
    stability.open_settings(hwnd)
    stability.navigate(hwnd, '通用', lambda: smoke.point('保持置顶', hwnd), 'Window settings unavailable')
    assert topmost(), 'Default topmost style missing'
    for enabled in (False, True):
        api.click_owned(hwnd, '保持置顶')
        smoke.wait_for(lambda: topmost() == enabled, 'Real HWND topmost style did not follow settings')
    api.wait_text(hwnd, '窗口不透明度')
    save('window-settings')
    stability.select_theme(hwnd, '深色')
    stability.navigate(hwnd, '通用', lambda: smoke.point('保持置顶', hwnd), 'Dark window settings unavailable')
    save('window-dark')
    stability.navigate(hwnd, '当前对话', lambda: stability.chat_active(hwnd), 'Chat did not reopen')
    api.event('m5_system_verified', modes=True, compact=True, topmost=True)
    with synthetic_desktop(smoke, hwnd) as (fixture, bounds):
        reference = expected_pixels(smoke, fixture, bounds, hwnd)
        for case in ('region', 'full', 'cancel'):
            result = take_capture(api, args, hwnd, pid, pet, fixture, bounds, reference, case, 1, evidence=True)
            assert result['pet_was_visible'] and result['pet_hidden_observed']
            api.event('m5_capture_round', case=case, iteration=1, **result)
    stability.open_settings(hwnd, scroll_to_pet=True)
    assert smoke.find('NaiwaDesktop.Source.v1') == pet and user.IsWindowVisible(pet)
    smoke.wait_for(lambda: api.present(hwnd, '已验证身份 · 可见')
                   or api.present(hwnd, '已验证身份 · 可见 · 收到可见性事件'), 'Pet did not reconnect after capture')
    save('pet-after')


def shortcuts(api, args, hwnd, pid, _calls):
    smoke = api.smoke
    user = smoke.user
    pet, duration = api.stability.pet_start(hwnd)
    api.event('ai_pet', connected=True, elapsed_seconds=duration)
    if user.IsWindowVisible(pet):
        api.click_owned(hwnd, '切换显隐')
        smoke.wait_for(lambda: not user.IsWindowVisible(pet), 'Pet did not hide for the shortcut fixture')
    api.stability.navigate(hwnd, '快捷键', lambda: api.present(hwnd, '保存快捷键'), 'Shortcut page did not open')

    top = '显示或隐藏窗口键位'
    bottom = '切换紧凑窗口键位'

    def owned():
        smoke.checkpoint()
        assert smoke.hwnd_pid(hwnd) == pid and user.GetForegroundWindow() == hwnd, 'Shortcut editor lost ownership'

    def reveal(label):
        owned()
        if not smoke.point(label, hwnd, clickable=True):
            # The conflict notice is below the fold, the F9 field above it.
            # Scroll from an identified control, never a guessed screen location.
            anchor = smoke.wait_for(lambda: next((pt for name in (top, bottom, '保存快捷键', '唤出搜题模式键位')
                                                  if (pt := smoke.point(name, hwnd, clickable=True))), None),
                                    'No owned shortcut pane anchor')
            owned()
            api.stability.wheel_in_window(hwnd, anchor, delta=1680 if label == top else -1680)
        smoke.wait_for(lambda: smoke.point(label, hwnd, clickable=True), 'Shortcut control is not reachable')
        owned()

    def set_field(label, text):
        reveal(label)
        api.click_owned(hwnd, label)
        smoke.wait_for(lambda: smoke.point(label, hwnd, focused=True), 'Shortcut input did not acquire focus')
        owned()
        smoke.keys(0x11, 0x41, foreground=hwnd)
        owned()
        assert smoke.point(label, hwnd, focused=True)
        if text:
            smoke.unicode_input(text, hwnd)
        else:
            smoke.keys(0x08, foreground=hwnd)
        smoke.wait_for(lambda: smoke.point(label, hwnd, value=text), 'Shortcut field did not reflect the synthetic value')

    def save_shortcuts():
        reveal('保存快捷键')
        api.click_owned(hwnd, '保存快捷键')

    def registered(key, modifiers=3):
        if user.RegisterHotKey(None, 937, modifiers, key):
            assert user.UnregisterHotKey(None, 937)
            return False
        assert ctypes.get_last_error() == 1409, 'Windows did not report an occupied shortcut'
        return True

    assert smoke.screenshot(hwnd, args.output / 'm5-shortcuts.png')
    if args.shortcut_rounds == 10:
        set_field('切换紧凑窗口键位', 'Alt+Ctrl+F10')
        save_shortcuts()
        api.wait_text(hwnd, '有两个操作使用了同一个组合键。')
        assert registered(0x79), 'An internal duplicate disturbed the real shortcut'
        api.event('m5_shortcut_duplicate', windows_unchanged=True)
    for iteration in range(1, args.shortcut_rounds + 1):
        external = 0x7B + iteration
        assert user.RegisterHotKey(None, 936, 7, external), 'Could not stage a distinct external shortcut owner'
        try:
            assert registered(0x79), 'Default window shortcut was unavailable before the transaction'
            set_field('切换紧凑窗口键位', 'Ctrl+Alt+Shift+A')
            set_field('当前屏幕截图键位', f'Ctrl+Alt+Shift+F{12 + iteration}')
            save_shortcuts()
            warning = 'Windows 未能注册全部键位。请检查其他应用的快捷键或系统保留键位。'
            api.wait_text(hwnd, warning)
            assert registered(0x79) and not registered(0x41, 7), 'Partial registration disturbed the real Windows bindings'
            if iteration == 1:
                assert user.GetForegroundWindow() == hwnd
                button = smoke.wait_for(lambda: smoke.point('保存快捷键', hwnd, clickable=True), 'Save button missing')
                api.stability.wheel_in_window(hwnd, button, delta=-480)

                def warning_visible():
                    rect = smoke.point(warning, hwnd, bounds=True)
                    return rect and rect[1] + rect[3] <= smoke.rect(hwnd)[3] - user.GetDpiForWindow(hwnd) // 6

                smoke.wait_for(warning_visible, 'Conflict warning was outside the visible content area')
                assert smoke.screenshot(hwnd, args.output / 'm5-shortcut-conflict.png')
            api.event('m5_shortcut_conflict', iteration=iteration, windows_rollback=True)
        finally:
            assert user.UnregisterHotKey(None, 936)

    set_field('切换紧凑窗口键位', '')
    set_field('当前屏幕截图键位', 'Ctrl+Alt+S')
    set_field('显示或隐藏窗口键位', 'Ctrl+Alt+F9')
    save_shortcuts()
    api.wait_text(hwnd, '快捷键已保存并在 Windows 生效。')
    assert registered(0x78) and not registered(0x79), 'New Windows key was not installed'
    for iteration in range(1, (30 if args.shortcut_rounds == 10 else 1) + 1):
        start = time.perf_counter()
        smoke.keys(0x11, 0x12, 0x78)
        smoke.wait_for(lambda: not user.IsWindowVisible(hwnd), 'Custom shortcut did not hide the app window')
        smoke.keys(0x11, 0x12, 0x78)
        smoke.wait_for(lambda: user.IsWindowVisible(hwnd), 'Custom shortcut did not show the app window')
        api.event('m5_shortcut_cycle', iteration=iteration, elapsed_seconds=round(time.perf_counter() - start, 3))

    set_field('显示或隐藏窗口键位', '')
    save_shortcuts()
    api.wait_text(hwnd, '快捷键已保存并在 Windows 生效。')
    smoke.wait_for(lambda: not registered(0x78), 'Disabling the custom shortcut did not release it')
    api.click_owned(hwnd, '恢复默认键位')
    api.wait_text(hwnd, '默认键位已恢复。')
    assert registered(0x79) and not registered(0x78), 'Restore defaults did not reapply the Windows bindings'
    api.event('m5_shortcut_restore', disabled=True, default_registered=True)
    if args.shortcut_rounds == 10:
        set_field('显示或隐藏窗口键位', 'Ctrl+Alt+F9')
        save_shortcuts()
        api.wait_text(hwnd, '快捷键已保存并在 Windows 生效。')
        assert registered(0x78)


def verify_shortcut_restart(api, args, env):
    smoke, perf = api.smoke, api.perf
    user = smoke.user
    for key in (0x78, 0x79):
        assert user.RegisterHotKey(None, 938, 3, key), 'An owned global shortcut remained registered after exit'
        assert user.UnregisterHotKey(None, 938)
    with smoke.prepare_reader() as reader, api.subprocess.Popen([str(args.bundle / 'naiwa-modern.exe')], env=env, cwd=args.bundle,
                              creationflags=api.subprocess.CREATE_NO_WINDOW) as app:
        try:
            with perf.ProcessTrace(app.pid) as trace:
                hwnd = smoke.wait_for(lambda: smoke.find(pid=app.pid), 'Restarted app window did not appear')
                with reader(hwnd, app.pid):
                    api.wait_text(hwnd, '输入你的问题')
                    smoke.keys(0x11, 0x12, 0x78)
                    smoke.wait_for(lambda: not user.IsWindowVisible(hwnd), 'Restarted app did not retain the custom shortcut')
                    smoke.keys(0x11, 0x12, 0x78)
                    smoke.wait_for(lambda: user.IsWindowVisible(hwnd), 'Restarted custom shortcut did not show the app')
                    smoke.tray_exit(app.pid, before_selection=trace.mark_exit, controls=smoke.tray_controls())
                assert app.wait(12) == 0
                evidence = trace.finish()
                assert not trace.errors and all(record['state'] == 'exited' for record in evidence['observed'])
                api.event('m5_shortcut_restart', persisted=True, released=True, clean=True)
        finally:
            if app.poll() is None:
                app.terminate()
                app.wait(8)
