"""Only the pinned manual browser may start. No web content or real profile."""
from io import BytesIO
import json
from pathlib import Path
from struct import pack
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
import zipfile
from unittest.mock import patch

from ai_quiz_overlay.services import browser_service as service
from ai_quiz_overlay.services.official_web_component import ComponentImportError


def frames(*messages):
    data = BytesIO()
    for message in messages:
        body = json.dumps(message).encode()
        data.write(pack(">I", len(body)) + body)
    data.seek(0)
    return data


class ManualBrowserTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.events = []

    def invoke(self, *messages):
        service.run(frames(*messages), self.events.append, self.root)

    @patch.object(service.subprocess, "Popen")
    def test_absent_component_never_launches(self, spawn):
        self.invoke({"kind": "open"})
        self.assertEqual(self.events, ["missing"])
        self.assertFalse((self.root / "profile").exists())
        spawn.assert_not_called()

    @patch.object(service.subprocess, "Popen")
    def test_no_arbitrary_commands_or_files(self, spawn):
        for message in ({"kind": "show"}, {"kind": "open", "url": "https://example.invalid"},
                        {"kind": "import", "path": "unknown.zip"}, {"kind": "read"}):
            with self.assertRaises(ValueError):
                self.invoke(message)
        spawn.assert_not_called()

    @patch.object(service.subprocess, "Popen")
    def test_reject_untrusted_archive(self, spawn):
        archive = self.root / "fake.zip"
        archive.write_bytes(b"not a signed component")
        with self.assertRaises(zipfile.BadZipFile):
            self.invoke({"kind": "import", "path": str(archive)})
        with zipfile.ZipFile(archive, "w") as fake:
            fake.writestr("bogus.exe", b"not an application")
        with self.assertRaises(ComponentImportError):
            self.invoke({"kind": "import", "path": str(archive)})
        spawn.assert_not_called()

    @patch.object(service, "component_status")
    @patch.object(service.subprocess, "Popen")
    def test_only_show_and_shutdown_reach_browser(self, spawn, status):
        status.return_value = SimpleNamespace(installed=True, entrypoint=self.root / "verified.exe")
        child = spawn.return_value.__enter__.return_value
        child.poll.return_value = None
        child.stdin = BytesIO()
        self.invoke({"kind": "open"}, {"kind": "show"}, {"kind": "inject"})
        self.assertEqual(self.events, ["started", "started"])
        self.assertEqual(spawn.call_args.args[0], [str(self.root / "verified.exe"), "--browser-mode",
                                                  "--profile-dir", str(self.root / "profile")])
        self.assertEqual([json.loads(line) for line in child.stdin.getvalue().splitlines()],
                         [{"command": "show"}, {"command": "shutdown"}])
        child.wait.assert_called_once()
