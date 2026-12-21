"""Keep GUI acceptance runners from sharing a Windows input session."""

from contextlib import contextmanager
import ctypes
import os
from pathlib import Path
from ctypes import wintypes


class AcceptanceStopped(KeyboardInterrupt):
    """Cooperative stop request for the currently scoped test."""


def exposed_taskbar_edge(monitor, taskbar):
    """Physical point on the remaining strip of an auto-hidden shell bar."""
    x0, y0, x1, y1 = monitor
    left, top, right, bottom = taskbar
    a, b, c, d = max(x0, left), max(y0, top), min(x1, right), min(y1, bottom)
    if a >= c or b >= d:
        return None
    if right - left >= bottom - top:
        if (d - b) * 2 < bottom - top:
            return ((a+c)//2, d-1 if bottom > y1 else b)
    elif (c - a) * 2 < right - left:
        return (c-1 if right > x1 else a, (b+d)//2)
    return None


def checkpoint():
    marker = os.environ.get('NAIWA_ACCEPTANCE_STOP_FILE')
    if marker and Path(marker).is_file():
        raise AcceptanceStopped


@contextmanager
def exclusive_native_desktop(name=r'Local\Naiwa.GuiAcceptance'):
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.CreateMutexW.argtypes = (ctypes.c_void_p, wintypes.BOOL, wintypes.LPCWSTR)
    kernel.CreateMutexW.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
    kernel.CloseHandle.restype = wintypes.BOOL
    handle = kernel.CreateMutexW(None, False, name)
    status = ctypes.get_last_error()
    if not handle:
        raise ctypes.WinError(status)
    try:
        # The handle keeps the session marker alive even when the host CLI
        # disconnects. Windows closes it if the guest runner itself terminates.
        if status == 183:  # ERROR_ALREADY_EXISTS
            raise RuntimeError('A Naiwa GUI acceptance runner already owns this Windows session')
        yield
    finally:
        kernel.CloseHandle(handle)
