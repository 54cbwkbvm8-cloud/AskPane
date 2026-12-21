"""No real microphone, network or default profile access."""
from pathlib import Path
import tempfile
from threading import Event
import unittest
from unittest.mock import patch, Mock, MagicMock

from ai_quiz_overlay.services import voice_service as service

audio = service.audio


class VoiceTests(unittest.TestCase):
    def test_sounddevice_returns_buffer_and_overflow_flag(self):
        stream = MagicMock()
        stream.read.return_value = (memoryview(bytes(audio.FRAME_BYTES)), False)
        vad = Mock()
        vad.is_speech.side_effect = [True, False]
        def capture():
            return audio.record_once(device_name="", silence_seconds=.03, max_seconds=1,
                                     stop_event=Event(), cancel_event=Event(),
                                     stream_factory=lambda: stream, vad_factory=lambda: vad)
        self.assertTrue(capture().stopped_by_silence)
        stream.read.return_value = (b"", True)
        with self.assertRaises(audio.VoiceAudioError):
            capture()

    def test_model_or_cancel_prevents_opening_device(self):
        with patch.object(service.models, "validate_model_directory", return_value=(False, "")) as model, \
             patch.object(audio, "record_once") as microphone:
            request = {"kind": "record", "device": ""}
            self.assertEqual(service.execute(request, Event(), Event(), Mock()), {"error": "model"})
            model.return_value = (True, "")
            cancelled = Event()
            cancelled.set()
            self.assertEqual(service.execute(request, Event(), cancelled, Mock()), {"error": "cancelled"})
            microphone.assert_not_called()

    def test_only_local_text_returns(self):
        events = []
        with patch.object(service.models, "validate_model_directory", return_value=(True, "")), \
             patch.object(audio, "record_once", return_value=audio.VoiceCaptureResult(b"audio", 2, True, True)), \
             patch.object(audio, "transcribe_pcm", return_value="合成测试"):
            result = service.execute({"kind": "record", "device": ""}, Event(), Event(), events.append)
        self.assertEqual(result, {"text": "合成测试"})
        self.assertEqual(events, [{"phase": "recording"}, {"phase": "recognizing"}])

    def test_bad_import_or_unsolicited_url(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / service.models.MODEL_FILE_NAME
            path.write_bytes(b"invalid")
            with self.assertRaises(ValueError):
                service._check_import(path)
        with self.assertRaises(ValueError):
            service.execute({"kind": "download", "url": "https://example.invalid"}, Event(), Event(), Mock())
