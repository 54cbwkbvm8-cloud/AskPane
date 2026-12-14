"""One local audio/model operation per supervised process. No audio crosses IPC."""
import json
import os
from pathlib import Path
import stat
import struct
import sys
import threading
from typing import BinaryIO, Callable

from . import voice_audio as audio, voice_models as models
from .ai_service import read_frame


def _check_import(path: Path) -> None:
    if not path.is_absolute() or path.name != models.MODEL_FILE_NAME:
        raise ValueError
    for item in [*path.parents, *models.model_files(path.parent)]:
        info = item.lstat()
        if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400:
            raise ValueError
        if item.parent == path.parent and item != path.parent and (
            not stat.S_ISREG(info.st_mode) or info.st_size != models.EXPECTED_MODEL_FILES[item.name][0]
        ):
            raise ValueError


def execute(request: dict, stop: threading.Event, cancel: threading.Event,
            emit: Callable[[dict], None]) -> dict:
    kind = request.get("kind")
    fields = {"status": set(), "record": {"device"}, "import": {"path"}, "download": {"source"}}
    if kind not in fields or set(request) != {"kind"} | fields[kind]:
        raise ValueError
    if kind == "status":
        devices = list(dict.fromkeys(d.name for d in audio.list_microphone_devices()
                                     if d.name and len(d.name.encode()) <= 256))
        return {"ready": models.validate_model_directory()[0], "devices": devices[:64]}
    if kind == "import":
        path = Path(request["path"])
        _check_import(path)
        models.import_model_directory(path.parent)
        return {"ready": True}
    if kind == "download":
        source = models.MODEL_SOURCE_BY_KEY[request["source"]]
        previous = -1

        def progress(done: int, total: int) -> None:
            nonlocal previous
            percent = min(99, done * 100 // max(total, 1))
            if percent > previous:
                previous = percent
                emit({"progress": percent})

        models.install_model_from_source(source, progress=progress, cancel_event=cancel)
        return {"ready": True}
    device = request["device"]
    if not isinstance(device, str) or len(device.encode()) > 256:
        raise ValueError
    if not models.validate_model_directory()[0]:
        return {"error": "model"}
    if stop.is_set() or cancel.is_set():
        return {"error": "cancelled"}
    emit({"phase": "recording"})
    result = audio.record_once(device_name=device, silence_seconds=1.5, max_seconds=60,
                               stop_event=stop, cancel_event=cancel)
    if cancel.is_set():
        return {"error": "cancelled"}
    if not result.speech_detected:
        return {"error": "silence"}
    emit({"phase": "recognizing"})
    text = audio.transcribe_pcm(result.pcm, "auto")
    if cancel.is_set():
        return {"error": "cancelled"}
    if not text or len(text.encode()) > 32768:
        return {"error": "speech"}
    return {"text": text}


def _control(source: BinaryIO, stop: threading.Event, cancel: threading.Event) -> None:
    try:
        if read_frame(source) == {"kind": "stop"}:
            stop.set()
            read_frame(source)
    except Exception:
        pass
    cancel.set()


def main() -> int:
    # The Rust owner supplies a profile-local directory, never a webview path.
    models.DEFAULT_MODEL_DIRECTORY = Path(os.environ["NAIWA_VOICE_ROOT"])
    source = sys.stdin.buffer.raw
    target = sys.stdout.buffer
    # Native decoders may print diagnostics to stdout. Reserve a separate fd for IPC.
    with os.fdopen(os.dup(target.fileno()), "wb") as output:
        os.dup2(sys.stderr.fileno(), target.fileno())

        def emit(message: dict) -> None:
            data = json.dumps(message, ensure_ascii=False).encode()
            output.write(struct.pack(">I", len(data)) + data)
            output.flush()

        stop, cancel = threading.Event(), threading.Event()
        try:
            request = read_frame(source)
            if request.get("kind") in ("download", "record"):
                threading.Thread(target=_control, args=(source, stop, cancel), daemon=True).start()
            result = execute(request, stop, cancel, emit)
        except audio.VoiceAudioError:
            result = {"error": "audio"}
        except Exception:
            result = {"error": "operation"}
        emit({"error": "cancelled"} if cancel.is_set() else result)
    return 0
