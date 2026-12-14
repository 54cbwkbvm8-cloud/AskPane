"""Negative controls for independent replay of M5 guest JSONL evidence."""
import unittest

from m5_capture_report import COLORS, analyze, inspect_capture


class CaptureEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.region = dict(case='region', dpi=192, consent=True, capture_size=[900,565], actual_pixels=COLORS,
                           pet_restored=True, pet_was_visible=True, pet_hidden_observed=True)
        self.size = [3600, 2260]

    def test_wrong_pixel_size_or_pet_state_rejects_a_successful_command(self):
        self.assertTrue(inspect_capture(self.region, self.size))
        for changes in (dict(actual_pixels=COLORS[::-1]), dict(actual_pixels=[[]]*4),
                        dict(capture_size=[800,576]), dict(pet_restored=False), dict(pet_hidden_observed=False),
                        dict(dpi=96), dict(consent=False)):
            with self.subTest(changes=changes):
                self.assertFalse(inspect_capture(self.region | changes, self.size))

    def test_decline_and_escape_never_leave_preview_data(self):
        cancel = self.region | dict(case='cancel')
        self.assertFalse(inspect_capture(cancel, self.size))
        cancel.update(capture_size=None, actual_pixels=None)
        self.assertTrue(inspect_capture(cancel, self.size))
        self.assertTrue(inspect_capture(cancel | dict(consent=False, pet_hidden_observed=False), self.size))

    def test_summary_cannot_replace_missing_interactions(self):
        record = dict(suite='m5-capture-matrix', classification='PASS', verified=True, id='0'*32)
        events = [dict(event='m5_capture_soak_done', elapsed_seconds=1800, captures=100)]
        self.assertFalse(analyze(record,events)['complete'])

    def test_valid_single_run_and_interruption(self):
        result = dict(suite='m5-capture-matrix', classification='PASS', verified=True, id='1'*32)
        events = [dict(event='ai_ready'), dict(event='m5_capture_step', step='reference_pixels', pixels=COLORS)]
        for mode, count in [('region',30),('cancel',20),('full',10),('pressure',40)]:
            for i in range(count):
                case = 'region' if mode == 'pressure' else mode
                if case == 'region':
                    events.extend(dict(event='m5_capture_step', step=step, **fields) for step,fields in [
                        ('overlay_geometry',dict(monitor_bounds=[0,0,*self.size],overlay_bounds=[0,0,*self.size],overlay_dpi=192)),
                        ('crop_pixel',dict(actual=COLORS[0])),('drag_identity',dict(origins=['tagged_probe']))])
                if case == 'full':
                    events.append(dict(event='m5_capture_step',step='full_preview_pixels',actual=COLORS))
                row = self.region | dict(case=case, event='m5_capture_round',iteration=i+1,elapsed_seconds=1)
                if mode == 'pressure':
                    row.update(event='m5_capture_soak_step',iteration=i+13)
                if case == 'full':
                    row.update(capture_size=self.size)
                if case == 'cancel':
                    row.update(capture_size=None,actual_pixels=None,consent=i%2==0,pet_hidden_observed=i%2==0)
                events.append(row)
        for i, action in enumerate(['appearance','compact','chat','shortcut','tray','pet_visibility']*8 + ['tray']*4):
            events.append(dict(event='m5_interaction_step',action=action,iteration=i))
            events.append(dict(event='m5_interaction_step',action='resources',host_gui_objects=None,pet_gui_objects=None))
            events.append(dict(event='resource_sample',process_count=8,windows_cpu_percent=15,observed_tree_totals={}))
        events.extend([dict(event='m5_capture_soak_done',elapsed_seconds=1800,captures=100),
                       dict(event='ai_exit',clean=True,observed=[dict(state='exited')])])
        self.assertTrue(analyze(result,events)['complete'])
        self.assertFalse(analyze(result,events+[dict(event='m5_nav_interference')])['complete'])
        self.assertFalse(analyze(result,events+events)['complete'])
        self.assertFalse(analyze(result,events[:-1])['complete'])
