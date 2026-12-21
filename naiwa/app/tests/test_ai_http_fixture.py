"""Contract for the hold-open HTTP stream used by the Windows cancel probe."""
from http.client import HTTPConnection
from urllib.parse import urlsplit
import unittest

from ai_http_fixture import ANSWER, chunk, synthetic_http


class AiHttpFixtureTests(unittest.TestCase):
    def test_held_stream_stays_readable_for_user_cancellation(self):
        with synthetic_http("held_stream") as (url, records, entered):
            target = urlsplit(url)
            connection = HTTPConnection(target.hostname, target.port, timeout=2)
            try:
                connection.request("POST", "/chat/completions", body=b"{}")
                with connection.getresponse() as response:
                    self.assertEqual(response.status, 200)
                    initial = b": keep-alive\r\n\r\n" + chunk("") + chunk(ANSWER[:6])
                    self.assertEqual(response.read(len(initial)), initial)
                    for _ in range(3):
                        self.assertEqual(response.readline(), b": hold-open\r\n")
                        self.assertEqual(response.readline(), b"\r\n")
                    self.assertTrue(entered.is_set())
                    self.assertEqual(records, [{}])
            finally:
                connection.close()
