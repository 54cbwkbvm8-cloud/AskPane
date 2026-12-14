"""Check the Windows probe's read-only boundary without importing user32 on Mac."""
import ast
from contextlib import contextmanager
import queue
import threading
import base64
from contextlib import redirect_stdout
from io import StringIO
import json
import subprocess
from pathlib import Path
import unittest
from unittest.mock import Mock


def load_reader():
    path = Path(__file__).resolve().parents[2] / 'desktop/naiwa/tools/native-smoke.py'
    module = ast.parse(path.read_text(encoding='utf-8'))
    module.body = [n for n in module.body
                   if isinstance(n, ast.FunctionDef) and n.name in ('_read_script', 'point', '_tray_script', 'prepare_reader')
                   or isinstance(n, ast.Assign) and getattr(n.targets[0], 'id', None) in ('UIA', 'TRAY_LABELS')]
    scope = dict(base64=base64, json=json, subprocess=Mock(), time=Mock(monotonic=lambda: 0), hwnd_pid=lambda hwnd: 41)
    scope.update(contextmanager=contextmanager, threading=threading, queue=queue, _reader=None, find=lambda pid: 123)
    exec(compile(module, str(path), 'exec'), scope)
    return scope


class ReadSessionTests(unittest.TestCase):
    def test_static_script_only_accepts_data(self):
        build = load_reader()['_read_script']
        script = build()
        self.assertLess(script.index("WriteLine('READY')"), script.index('$bound=[long]'))
        self.assertLess(script.index("WriteLine('BOUND')"), script.index('ConvertFrom-Json'))
        self.assertNotIn('__', script)
        self.assertNotIn('Invoke-Expression', script)
        self.assertIn('else{$bound}', script)
        self.assertIn('FromHandle([IntPtr]$handle)', script)
        for option in ('invoke', 'scroll', 'focus', 'focus_target', 'set_value', 'select'):
            self.assertNotIn('$q.' + option + ')', script)
        self.assertIn('$q.match_value', script)
        self.assertIn('$q.focused', script)
        self.assertIn('Read-Tray $q', script)
        self.assertIn('$current.ProcessId -ne $q.owner', script)
        self.assertIn('$current.BoundingRectangle.Contains($position)', script)
        self.assertIn("if($name -ceq '奶蛙的荣光')", script)
        self.assertLess(len(base64.b64encode(script.encode('utf-16-le'))), 31000)

    def test_owned_read_only_routing(self):
        scope = load_reader()
        reader = Mock(return_value=(1, 2))
        scope['_reader'] = (123, reader, 41)
        point = scope['point']
        label = "合成'字段"
        self.assertEqual(point(label, 123, value='多行\n文本'), (1, 2))
        self.assertEqual(reader.call_args.kwargs['value'], '多行\n文本')
        for option in ('invoke', 'select', 'scroll', 'focus', 'focus_target', 'set_value'):
            scope['subprocess'].run.return_value.stdout = '3|4'
            value = '' if option == 'set_value' else True
            self.assertEqual(point(label, 123, **{option: value}), (3, 4))
        self.assertEqual(point(label, 456), (3, 4))
        self.assertEqual(reader.call_count, 1)

    def test_clickable_hit_before_scroll_and_scroll_fallback(self):
        scope = load_reader()
        reader = Mock(side_effect=[(12, 34), None])
        scope['_reader'] = (123, reader, 41)
        scope['subprocess'].run.return_value.stdout = '56|78'
        for coords in [(12, 34), (56, 78)]:
            self.assertEqual(scope['point']('合成', 123, scroll=True, clickable=True), coords)
        self.assertEqual(scope['subprocess'].run.call_count, 1)
        self.assertTrue(reader.call_args.kwargs['clickable'])

    def test_only_verified_overlay_can_share_an_existence_query(self):
        scope = load_reader()
        reader = Mock(return_value=(0, 0))
        scope['_reader'] = (123, reader, 41)
        scope['find'] = Mock(return_value=456)
        scope['subprocess'].run.return_value.stdout = ''
        self.assertEqual(scope['point']('图案', 456, exists=True), (0, 0))
        self.assertIsNone(scope['point']('图案', 789, exists=True))
        scope['find'].assert_called_with('超级奶蛙助手 · 区域截图', 41)
        self.assertEqual(reader.call_count, 1)
        self.assertEqual(reader.call_args.kwargs['target'], 456)

    def test_missing_action_ack_never_replays_or_records_arguments(self):
        scope = load_reader()
        scope['_reader'] = (123, Mock(), 41)
        runner = scope['subprocess']
        runner.TimeoutExpired = subprocess.TimeoutExpired
        runner.run.side_effect = subprocess.TimeoutExpired('private-command', 8)
        output = StringIO()
        with redirect_stdout(output), self.assertRaisesRegex(RuntimeError, 'refusing replay'):
            scope['point']('private-label', 123, invoke=True)
        self.assertEqual(runner.run.call_count, 1)
        self.assertEqual(json.loads(output.getvalue()),
                         {'event': 'uia_query_error', 'kind': 'action_timeout', 'readonly': False})

    def test_preload_cannot_query_or_rebind_until_owner_verified(self):
        scope = load_reader()
        child = scope['subprocess'].Popen.return_value
        child.stdout = Mock()
        child.stdout.__iter__ = Mock(return_value=iter([b'READY', b'BOUND', b'R0|0']))
        scope['checkpoint'] = Mock()
        with redirect_stdout(StringIO()), scope['prepare_reader']() as bind:
            for bad in (0, -1, '1;exit', True, 456):
                with self.assertRaises(RuntimeError), bind(bad, 41):
                    pass
            with self.assertRaises(RuntimeError), bind(123, 42):
                pass
            child.stdin.write.assert_not_called()
            with bind(123, 41):
                self.assertEqual(scope['point']('合成', 123, exists=True), (0, 0))
            self.assertIsNone(scope['_reader'])
            with self.assertRaises(RuntimeError), bind(123, 41):
                pass
        self.assertEqual(child.stdin.write.call_args_list[0].args[0], b'123\n')
        child.stdin.close.assert_called_once()
        child.wait.assert_called_once()
