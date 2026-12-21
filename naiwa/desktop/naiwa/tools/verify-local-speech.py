"""Exercise the installed model importer, then run the production recognizer on synthetic PCM.

Run with app/src on PYTHONPATH and an isolated Windows profile. The input fixture is
16 kHz mono 16-bit synthesized Mandarin, never a microphone. No transcript is printed.
"""
from __future__ import annotations

import argparse
from contextlib import closing
import io
import json
import os
from pathlib import Path
import struct
import subprocess
from tempfile import TemporaryDirectory
import threading
import time
from unittest.mock import patch
import wave

from ai_quiz_overlay.services import voice_audio, voice_models, voice_service


class Source(io.BytesIO):
    def read(self, frames: int = -1) -> tuple[bytes, bool]:
        chunk = super().read(frames * 2)
        if not chunk:
            raise AssertionError("Voice activity detector failed to stop")
        return chunk, False


def run(worker: Path, model: Path, sample: Path, root: Path) -> None:
    with closing(wave.open(str(sample), "rb")) as stream:
        assert (stream.getframerate(), stream.getnchannels(), stream.getsampwidth()) == (16000, 1, 2)
        assert 0 < stream.getnframes() <= 16000 * 30
        pcm = stream.readframes(stream.getnframes())
    directory = root / "models"
    env = dict(os.environ, NAIWA_VOICE_ROOT=str(directory), APPDATA=str(root / "Roaming"),
               LOCALAPPDATA=str(root / "Local"))
    request = json.dumps({"kind": "import", "path": str(model)}).encode()
    result = subprocess.run([str(worker), "--voice"], env=env, cwd=root, timeout=90,
                            input=struct.pack(">I", len(request)) + request, capture_output=True)
    assert result.returncode == 0 and not result.stderr
    assert struct.unpack(">I", result.stdout[:4])[0] == len(result.stdout) - 4
    assert json.loads(result.stdout[4:]) == {"ready": True}
    assert voice_models.validate_model_directory(directory)[0]
    source = Source(pcm + bytes(32000 * 4))
    original = voice_audio.record_once

    def capture(**kwargs):
        recording = original(stream_factory=lambda: source, **kwargs)
        assert recording.speech_detected and recording.stopped_by_silence
        return recording

    phases = []
    start = time.monotonic()
    with patch.object(voice_models, "DEFAULT_MODEL_DIRECTORY", directory), \
            patch.object(voice_audio, "record_once", capture):
        answer = voice_service.execute({"kind": "record", "device": ""}, threading.Event(),
                                       threading.Event(), lambda event: phases.append(event["phase"]))
    assert phases == ["recording", "recognizing"] and source.closed
    text = answer["text"].replace(" ", "")
    words = ["你好", "今天", "测试", "语音", "识别", "北京", "天气"]
    matches = sum(word in text for word in words)
    print(json.dumps(dict(frozen_import=True, real_vad=True, stream_closed=True,
                          keywords=matches, expected=len(words), seconds=round(time.monotonic()-start, 3))))
    assert matches >= 5 and "语音" in text and "北京" in text


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions are required")
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("worker", "model", "sample"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    with TemporaryDirectory(prefix="naiwa-synthetic-") as temp:
        run(args.worker.resolve(), args.model.resolve(), args.sample.resolve(), Path(temp))
