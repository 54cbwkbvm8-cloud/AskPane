"""Platform-independent regression tests for guest acceptance records."""
import json
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from guest_acceptance import Journal, ProbeLog, classify, mirror_progress, planned_suite, run_path, tracked_identity


class GuestAcceptanceTests(unittest.TestCase):
    def test_mirror_locks_only_the_guest_read_and_releases_before_share_writes(self):
        from unittest.mock import patch
        with TemporaryDirectory() as tmp:
            root = Path(tmp) / ('a' * 32)
            root.mkdir()
            target = Path(tmp) / 'mirror'
            journal = Journal(root, {'id': root.name})
            journal.finish(state='completed')
            read = Path.read_text
            replace = __import__('os').replace
            seen = []

            def observed(path, **kwargs):
                self.assertTrue(journal.lock.locked())
                seen.append(path.name)
                return read(path, **kwargs)

            def relay(src, dst):
                self.assertFalse(journal.lock.locked())
                return replace(src, dst)

            with patch.object(Path, 'read_text', observed), patch('os.replace', relay):
                self.assertTrue(mirror_progress(root, target, journal.lock))
            self.assertEqual(seen, ['status.json', 'result.json'])

    def test_denied_status_replacement_preserves_old_record_and_sanitizes_sites(self):
        from unittest.mock import patch
        from guest_acceptance import atomic_json, failure_sites
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / 'status.json'
            atomic_json(path, {'id': 1})
            with patch('os.replace', side_effect=PermissionError(13, 'secret argument', str(path))):
                try:
                    atomic_json(path, {'id': 2})
                except PermissionError as exc:
                    facts = failure_sites(exc)
                    self.assertEqual(facts['failure_code'], 13)
                    self.assertIn('write_and_replace', str(facts))
                    self.assertNotIn(tmp, str(facts))
                    self.assertNotIn('secret', str(facts))
                else:
                    self.fail('Persistent access denial was suppressed')
            self.assertEqual(json.loads(path.read_text()), {'id': 1})
            self.assertEqual(list(path.parent.iterdir()), [path])

    def test_shell_reveal_point_uses_only_visible_monitor_intersection(self):
        from native_test_session import exposed_taskbar_edge
        screen = (0, 0, 3600, 2260)
        self.assertEqual(exposed_taskbar_edge(screen, (0, 2258, 3600, 2354)), (1800, 2259))
        self.assertEqual(exposed_taskbar_edge(screen, (0, -94, 3600, 2)), (1800, 0))
        self.assertEqual(exposed_taskbar_edge((-900, -800, 0, 0), (-994,-800,-898,0)), (-900,-400))
        self.assertEqual(exposed_taskbar_edge(screen, (3598, 0, 3694, 2260)), (3599, 1130))
        self.assertIsNone(exposed_taskbar_edge(screen, (0, 2164, 3600, 2260)))
        self.assertIsNone(exposed_taskbar_edge(screen, (0, 2260, 3600, 2356)))

    def test_m5_window_guard_is_scoped_and_interference_is_sticky(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.assertIn('--m5-guard', planned_suite(root, 'm5-windows', root, None)[1])
            self.assertNotIn('--m5-guard', planned_suite(root, 'm3-windows', root, None)[1])
            log = ProbeLog(StringIO(), Journal(root, {'id': 'a' * 32}))
            log.process('{"event":"m5_nav_calibration","under_test":true,"tagged":true}')
            log.process('{"event":"m5_nav_interference","origin":"unmarked","foreground_owned":true}')
            log.process('{"event":"m5_nav_interference","origin":"tagged_probe","foreground_owned":true}')
            self.assertTrue(log.m5_external_input)
            self.assertFalse(log.verified('m5-windows'))

    def test_window_policy_proof_must_be_complete_and_ordered(self):
        with TemporaryDirectory() as directory:
            log = ProbeLog(StringIO(), Journal(Path(directory), {'id': 'b' * 32}))
            log.m5_pointer_calibrated = True
            log.last_summary = dict(requested=1, passed=1, failed=0)
            log.iterations = set(range(1, 21))
            log.combinations = {1, 2, 3}
            for iteration in range(1, 21):
                self.assertFalse(log.verified('m5-windows'))
                log.process(json.dumps(dict(event='m5_policy_reset', iteration=iteration,
                                            passive_reapplied=True, active_restored=True)))
            self.assertTrue(log.verified('m5-windows'))
            log.m5_policy_rounds.reverse()
            self.assertFalse(log.verified('m5-windows'))

    def test_recent_input_blocks_before_launch_without_clearing_other_blockers(self):
        from guest_acceptance import check_m5_input
        for age, reason in ((None, 'input_activity_unknown'), (False, 'input_activity_unknown'),
                            (0xffffffff, 'input_activity_unknown'), (406, 'recent_session_input'),
                            (9999, 'recent_session_input'), (10000, None)):
            blockers = ['existing_product_instance']
            check_m5_input({'input_age_ms': age}, blockers)
            self.assertEqual(blockers, ['existing_product_instance'] + ([reason] if reason else []))

    def test_m5_production_requires_real_system_actions_and_three_capture_cases(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            _, options = planned_suite(root, 'm5-production', root / 'production', None)
            self.assertIn('--m5-system', options)
            self.assertIn('--production', options)
            self.assertNotIn('--workspace', options)
            log = ProbeLog(StringIO(), Journal(root, {'id': 'd' * 32}))
            log.markers.update(('ai_ready', 'ai_pet', 'ai_exit', 'ai_production_boundary'))
            self.assertTrue(log.verified('m41-production'))
            self.assertFalse(log.verified('m5-production'))
            for case in ('region', 'full', 'cancel'):
                log.process(json.dumps({'event': 'm5_capture_round', 'case': case, 'iteration': 1,
                                        'dpi': 192, 'pet_restored': True}))
            self.assertFalse(log.verified('m5-production'))
            log.process('{"event":"m5_system_verified","modes":true,"topmost":true,"compact":false}')
            self.assertFalse(log.verified('m5-production'))
            log.process('{"event":"m5_system_verified","modes":true,"topmost":true,"compact":true}')
            self.assertTrue(log.verified('m5-production'))

    def test_id_cannot_select_other_folders(self):
        for value in ('../profile', 'a' * 31, 'A' * 32, 'a' * 32 + '/profile'):
            with self.subTest(value=value), self.assertRaises(ValueError):
                run_path(Path('runs'), value)
        self.assertEqual(run_path(Path('runs'), 'a' * 32), Path('runs') / ('a' * 32))

    def test_classification_requires_evidence(self):
        self.assertEqual(classify('completed', 0, True), 'PASS')
        self.assertEqual(classify('completed', 0, False), 'UNVERIFIED')
        self.assertEqual(classify('completed', 1, True), 'UNVERIFIED')
        self.assertEqual(classify('environment_blocked', None, False), 'ENVIRONMENT_BLOCKED')
        self.assertEqual(classify('runner_error', None, False), 'HARNESS_FAIL')
        self.assertEqual(classify('stopped', None, True), 'UNVERIFIED')

    def test_status_refuses_reused_pid_and_unknown_identity(self):
        self.assertEqual(tracked_identity(800, 17, ('present', 17)), 'alive')
        self.assertEqual(tracked_identity(800, 17, ('present', 18)), 'pid_reused')
        self.assertEqual(tracked_identity(800, 17, ('absent', None)), 'gone')
        self.assertEqual(tracked_identity(800, 17, ('unknown', None)), 'unknown')

    def test_interrupted_journal_has_no_completion_marker(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            journal = Journal(root, {'id': 'b' * 32, 'state': 'starting'})
            journal.update(state='running', step='window_round_start')
            state = json.loads((root / 'status.json').read_text())
            self.assertEqual(state['step'], 'window_round_start')
            self.assertFalse((root / 'result.json').exists())
            journal.finish(state='completed', classification='PASS')
            self.assertEqual(json.loads((root / 'result.json').read_text())['classification'], 'PASS')
            self.assertEqual(json.loads((root / 'status.json').read_text())['state'], 'completed')

    def test_mirror_copies_only_guest_journals(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp) / ('b' * 32)
            root.mkdir()
            target = Path(tmp) / 'host' / root.name
            journal = Journal(root, {'id': root.name, 'state': 'running'})
            (root / 'probe.log').write_text('guest-only detailed diagnostics')
            self.assertFalse(mirror_progress(root, target))
            self.assertEqual(json.loads((target / 'status.json').read_text())['state'], 'running')
            self.assertFalse((target / 'result.json').exists())
            self.assertFalse((target / 'probe.log').exists())
            (root / 'events.jsonl').write_text('{"event":"pulse"}\n')
            journal.finish(state='completed', classification='PASS')
            self.assertTrue(mirror_progress(root, target))
            self.assertEqual((target / 'events.jsonl').read_text(), (root / 'events.jsonl').read_text())
            self.assertEqual((target / 'result.json').read_text(), (root / 'result.json').read_text())

    def test_single_legacy_cycle_cannot_pass_the_thirty_cycle_specialty(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            log = ProbeLog(StringIO(), Journal(root, {'id': 'b' * 32}))
            log.process('PASS tray cycle 1/1: visible, hidden, visible')
            self.assertFalse(log.verified('legacy-basic'))
            log.process('PASS tray exit closed both processes and completed cleanup')
            self.assertTrue(log.verified('legacy-basic'))
            self.assertFalse(log.verified('legacy'))

    def test_exceptional_exit_scenarios_are_single_fixed_probes(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            modern = root / 'candidate'
            for suite, action in (('exit-crash', 'crash-host'), ('exit-stream', 'during-stream'),
                                  ('exit-stream-held', 'during-stream')):
                with self.subTest(suite=suite):
                    _, options = planned_suite(root, suite, modern, None)
                    expected = [modern, root / 'captures', '--group', 'C', '--exit', action]
                    if suite == 'exit-stream-held':
                        expected.append('--diagnostic-hold')
                    self.assertEqual(options, expected)
                    log = ProbeLog(StringIO(), Journal(root, {'id': 'b' * 32}))
                    log.process('{"event":"run_summary","requested":1,"passed":1,"failed":0}')
                    self.assertFalse(log.verified(suite))
                    log.process(json.dumps({'event': 'exit_mode', 'mode': action}))
                    self.assertFalse(log.verified(suite))
                    log.process(json.dumps({'event': 'lifecycle', 'sampling_errors': [],
                                            'observed': [{'component': component, 'state': 'exited'}
                                                         for component in ('tauri', 'webview2', 'python', 'pet')]}))
                    if suite == 'exit-stream-held':
                        self.assertFalse(log.verified(suite))
                        log.process('{"event":"diagnostic_chunk_visible","sample":1}')
                    self.assertTrue(log.verified(suite))
                    self.assertFalse(log.verified('exit-c'))

    def test_summary_cannot_replace_window_or_soak_evidence(self):
        with TemporaryDirectory() as tmp:
            log = ProbeLog(StringIO(), Journal(Path(tmp), {'id': 'b' * 32}))
            log.process('{"event":"run_summary","requested":1,"passed":1,"failed":0}')
            self.assertFalse(log.verified('windows'))
            log.process('{"event":"soak_complete","scenario":"interaction","elapsed_seconds":1799}')
            self.assertFalse(log.verified('interaction'))
            log.process('{"event":"soak_complete","scenario":"interaction","elapsed_seconds":1800}')
            self.assertTrue(log.verified('interaction'))

    def test_passive_focus_preview_requires_screen_capture_marker(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            path, options = planned_suite(root, 'm3-focus-preview', root / 'bundle', None)
            self.assertEqual(path.name, 'native-stability.py')
            self.assertEqual(options[-3:], ['A', '--m3', '--focus-preview'])
            log = ProbeLog(StringIO(), Journal(root, {'id': 'b' * 32}))
            log.process('{"event":"run_summary","requested":1,"passed":1,"failed":0}')
            self.assertFalse(log.verified('m3-focus-preview'))
            log.process('{"event":"window_focus_preview","dpi":192}')
            self.assertTrue(log.verified('m3-focus-preview'))

    def test_ai_acceptance_requires_full_run_and_recovery_evidence(self):
        with TemporaryDirectory() as tmp:
            log = ProbeLog(StringIO(), Journal(Path(tmp), {'id': 'b' * 32}))
            for kind in ('ai_ready', 'ai_pet'):
                log.process(json.dumps({'event': kind}))
            log.process(json.dumps({'event': 'ai_exit', 'clean': True, 'observed': [
                {'state': 'exited', 'component': c} for c in ('tauri', 'webview2', 'python', 'pet')
            ]}))
            for case in ('complete', 'context', 'cancel', 'http_error'):
                log.process(json.dumps({'event': 'ai_result', 'case': case}))
            log.process('{"event":"ai_soak","elapsed_seconds":1799}')
            self.assertFalse(log.verified('ai-soak'))
            self.assertFalse(log.verified('ai-probe'))
            log.process('{"event":"ai_soak","elapsed_seconds":1800}')
            self.assertFalse(log.verified('ai-soak'))
            for i in range(1, 31):
                log.process(json.dumps({'event': 'ai_iteration', 'iteration': i,
                                        'case': 'answer' if i % 2 else 'auth'}))
            self.assertTrue(log.verified('ai-soak'))
            self.assertFalse(log.verified('ai-probe'))
            log.process('{"event":"ai_result","case":"recovery"}')
            self.assertTrue(log.verified('ai-probe'))

    def test_tray_recovery_requires_each_branded_restore_and_clean_exit(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            path, options = planned_suite(root, 'm4-tray-recovery', root / 'bundle', None)
            self.assertEqual(path.name, 'native-ai.py')
            self.assertEqual(options[-3:], ['--m3', '--tray-recovery-rounds', '5'])
            for last_tooltip, last_focus, expected in (('brand', True, True), ('historical', True, False),
                                                       ('brand', False, False)):
                with self.subTest(last_tooltip=last_tooltip, last_focus=last_focus):
                    log = ProbeLog(StringIO(), Journal(root, {'id': 'b' * 32}))
                    for event in ({'event': 'ai_ready'}, {'event': 'ai_pet'}, {'event': 'ai_result', 'case': 'recovery'}):
                        log.process(json.dumps(event))
                    for iteration in range(1, 6):
                        log.process(json.dumps({'event': 'tray_recovery_round', 'iteration': iteration,
                                                'tooltip': last_tooltip if iteration == 5 else 'brand',
                                                'window': {'hwnd': 1, 'visible': True, 'minimized': False,
                                                           'foreground_hwnd': 1 if iteration < 5 or last_focus else 2}}))
                    self.assertFalse(log.verified('m4-tray-recovery'))
                    log.process(json.dumps({'event': 'ai_exit', 'clean': True, 'observed': [
                        {'state': 'exited', 'component': c} for c in ('tauri', 'webview2', 'python', 'pet')
                    ]}))
                    self.assertEqual(log.verified('m4-tray-recovery'), expected)

    def test_m41_tray_requires_crash_recovery_in_all_ten_cycles(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            _, options = planned_suite(root, 'm41-tray-recovery', root / 'bundle', None)
            self.assertEqual(options[-4:], ['--m3', '--tray-recovery-rounds', '10', '--recover-every-round'])
            for skipped in (None, 4):
                log = ProbeLog(StringIO(), Journal(root, {'id': 'a' * 32}))
                for name in ('ai_ready', 'ai_pet'):
                    log.process(json.dumps({'event': name}))
                for step in range(1, 11):
                    if step != skipped:
                        log.process(json.dumps({'event': 'ai_result', 'case': 'recovery'}))
                    log.process(json.dumps({'event': 'tray_recovery_round', 'iteration': step, 'tooltip': 'brand',
                                            'recovery_before_restore': step != skipped,
                                            'window': {'hwnd': 1, 'foreground_hwnd': 1, 'visible': True,
                                                       'minimized': False}}))
                self.assertFalse(log.verified('m41-tray-recovery'))
                log.process(json.dumps({'event': 'ai_exit', 'clean': True, 'observed': [
                    {'state': 'exited', 'component': c} for c in ('tauri', 'webview2', 'python', 'pet')
                ]}))
                self.assertEqual(log.verified('m41-tray-recovery'), skipped is None)

    def test_m41_workspace_soak_requires_native_restart_and_fifty_completed_operations(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            _, options = planned_suite(root, 'm41-workspace-soak', root / 'bundle', None)
            self.assertEqual(options[-4:], ['--minutes', '30', '--m3', '--workspace'])
            log = ProbeLog(StringIO(), Journal(root, {'id': 'a' * 32}))
            for event in ({'event': 'ai_ready'}, {'event': 'ai_pet'},
                          {'event': 'm41_workspace', 'context': True, 'provider_attachment': True, 'original_unchanged': True},
                          {'event': 'ai_exit', 'clean': True, 'observed': [
                              {'state': 'exited', 'component': c} for c in ('tauri', 'webview2', 'python', 'pet')]}):
                log.process(json.dumps(event))
            log.process('{"event":"ai_soak","elapsed_seconds":1800}')
            for index in range(1, 51):
                log.process(json.dumps({'event': 'ai_iteration', 'iteration': index,
                                        'case': ('answer', 'stop', 'attachment')[index % 3]}))
            self.assertFalse(log.verified('m41-workspace-soak'))
            log.process('{"event":"m41_restart","restored":true,"clean":true}')
            self.assertFalse(log.verified('m41-workspace-soak'))
            log.process('{"event":"m41_soak_setup","history":true,"provider":true}')
            self.assertTrue(log.verified('m41-workspace-soak'))
            self.assertFalse(log.verified('m41-workspace'))
            log.process('{"event":"m41_history_controls","delete_context":true,"clear_storage":false}')
            self.assertFalse(log.verified('m41-workspace'))
            log.process('{"event":"m41_history_controls","delete_context":true,"clear_storage":true}')
            self.assertTrue(log.verified('m41-workspace'))

    def test_m5_seeded_windows_and_captures_are_one_ordered_batch(self):
        import random
        from guest_acceptance import planned_suite
        suite = 'm5-capture-combinations'
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            options = planned_suite(root, suite, root, None)[1]
            self.assertEqual(options[options.index('--capture-rounds') + 1], '3')
            log = ProbeLog(StringIO(), Journal(root, {'id': 'b' * 32}))
            log.markers.update(('ai_ready', 'ai_pet', 'ai_exit'))
            log.process('{"event":"m5_nav_calibration","under_test":true,"tagged":true}')
            for iteration, seed in enumerate((51226, 51227, 51230), 1):
                rng = random.Random(seed)
                for operation, case in zip(rng.sample(range(3), 3), rng.sample(('region', 'full', 'cancel'), 3)):
                    action = ('shortcut', 'compact', 'tray')[operation]
                    log.process(json.dumps(dict(event='m5_interaction_step', action=action)))
                    self.assertFalse(log.verified(suite))
                    log.process(json.dumps(dict(event='m5_capture_round', case=case, iteration=iteration,
                                                seed=seed, operation=operation, dpi=192, pet_restored=True)))
            self.assertTrue(log.verified(suite))
            self.assertFalse(log.verified('m5-capture-matrix'))
            log.m5_window_actions.reverse()
            self.assertFalse(log.verified(suite))

    def test_m5_capture_acceptance_requires_each_system_dpi_case_and_clean_exit(self):
        with TemporaryDirectory() as tmp:
            log = ProbeLog(StringIO(), Journal(Path(tmp), {'id': 'c' * 32}))
            log.markers.update(('ai_ready', 'ai_pet', 'ai_exit'))

            def record(case, dpi):
                log.process(json.dumps({'event': 'm5_capture_round', 'case': case,
                                        'iteration': 1, 'dpi': dpi, 'pet_restored': True}))

            record('region', 192)
            record('full', 192)
            record('cancel', 96)
            self.assertFalse(log.verified('m5-capture-pilot'))
            record('cancel', 192)
            self.assertTrue(log.verified('m5-capture-pilot'))
            self.assertFalse(log.verified('m5-capture-matrix'))
            log.markers.remove('ai_exit')
            self.assertFalse(log.verified('m5-capture-pilot'))

    def test_m5_shortcut_pilot_requires_real_rollback_and_restored_registration(self):
        with TemporaryDirectory() as tmp:
            log = ProbeLog(StringIO(), Journal(Path(tmp), {'id': 'd' * 32}))
            log.markers.update(('ai_ready', 'ai_pet', 'ai_exit'))
            log.process('{"event":"m5_shortcut_cycle","iteration":1}')
            log.process('{"event":"m5_shortcut_restore","disabled":true,"default_registered":true}')
            self.assertFalse(log.verified('m5-shortcut-pilot'))
            log.process('{"event":"m5_shortcut_conflict","iteration":1,"windows_rollback":true}')
            self.assertTrue(log.verified('m5-shortcut-pilot'))

    def test_m5_capture_matrix_requires_separate_pressure_rounds(self):
        with TemporaryDirectory() as tmp:
            log = ProbeLog(StringIO(), Journal(Path(tmp), {'id': 'e' * 32}))
            log.markers.update(('ai_ready', 'ai_pet', 'ai_exit'))
            for case, count in (('region', 30), ('full', 10), ('cancel', 20)):
                for index in range(1, count + 1):
                    log.process(json.dumps({'event': 'm5_capture_round', 'case': case,
                                            'iteration': index, 'dpi': 192, 'pet_restored': True}))
            for action in ('shortcut', 'compact', 'tray', 'pet_visibility', 'appearance', 'resources'):
                log.process(json.dumps({'event': 'm5_interaction_step', 'action': action}))
            log.process('{"event":"m5_capture_soak_done","elapsed_seconds":1800}')

            def pressure(index, dpi):
                log.process(json.dumps({'event': 'm5_capture_soak_step', 'iteration': index,
                                        'dpi': dpi, 'pet_restored': True}))

            for index in range(1, 40):
                pressure(index, 192)
            pressure(2, 192)
            pressure(40, 96)
            self.assertFalse(log.verified('m5-capture-matrix'))
            pressure(40, 192)
            self.assertFalse(log.verified('m5-capture-matrix'))
            log.process('{"event":"m5_interaction_step","action":"chat"}')
            self.assertTrue(log.verified('m5-capture-matrix'))
            self.assertFalse(log.verified('m5-shortcut-matrix'))

    def test_m5_navigation_requires_twenty_strict_rounds_and_clean_exit(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            _, options = planned_suite(root, 'm5-navigation-audit', root / 'bundle', None)
            self.assertEqual(options[-3:], ['--m3', '--navigation-rounds', '20'])
            for invalid in (None, 'theme', 'route', 'interference'):
                log = ProbeLog(StringIO(), Journal(root, {'id': 'a' * 32}))
                for name in ('ai_ready', 'ai_pet'):
                    log.process(json.dumps({'event': name}))
                for index in range(1, 21):
                    log.process(json.dumps({'event': 'm5_nav_round', 'iteration': index,
                                            'theme_matches': index != 20 or invalid != 'theme',
                                            'route_matches': index != 20 or invalid != 'route'}))
                self.assertFalse(log.verified('m5-navigation-audit'))
                log.process(json.dumps({'event': 'ai_exit', 'clean': True, 'observed': [
                    {'state': 'exited', 'component': c} for c in ('tauri', 'webview2', 'python', 'pet')
                ]}))
                if invalid == 'interference':
                    log.process('{"event":"m5_nav_calibration","under_test":true,"tagged":true}')
                    log.process('{"event":"m5_nav_interference","origin":"unmarked","foreground_owned":true}')
                    self.assertTrue(log.m5_external_input)
                self.assertEqual(log.verified('m5-navigation-audit'), invalid is None)

    def test_live_progress_includes_only_known_interaction_actions(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            journal = Journal(root, {'id': 'b' * 32})
            log = ProbeLog(StringIO(), journal)
            log.process('{"event":"interaction_step","step":"scroll_chat","iteration":5}')
            log.process('{"event":"interaction_step","step":"C:/private","iteration":5}')
            recent = json.loads((root / 'status.json').read_text())['recent']
            self.assertEqual(recent[0]['action'], 'scroll_chat')
            self.assertNotIn('action', recent[1])

    def test_transferable_failure_event_removes_absolute_path(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            log = ProbeLog(StringIO(), Journal(root, {'id': 'b' * 32}))
            log.process(json.dumps({'event': 'failed', 'sample': 1, 'reason': 'E:/unsafe/private.txt'}))
            exported = (root / 'events.jsonl').read_text()
            self.assertNotIn('private.txt', exported)
            self.assertEqual(json.loads(exported)['sample'], 1)


if __name__ == '__main__':
    unittest.main()
