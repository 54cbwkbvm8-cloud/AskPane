"""Summarize one completed M5 capture run without combining batches or retaining screenshot data."""
import argparse
from collections import Counter
import json
from pathlib import Path
from statistics import median

COLORS = [[226, 60, 72], [48, 148, 87], [53, 92, 199], [238, 182, 43]]
CASES = ('region', 'full', 'cancel')


def distribution(values):
    samples = [value for value in values if value is not None]
    if not samples:
        return None
    return dict(n=len(samples), first=samples[0], minimum=min(samples), median=round(median(samples), 3),
                maximum=max(samples), last=samples[-1])


def match(actual, expected):
    return (isinstance(actual, list) and len(actual) == len(expected)
            and all(isinstance(row, list) and len(row) == 3 and
                    all(type(x) is int and abs(x-y) <= 2 for x, y in zip(row, reference))
                    for row, reference in zip(actual, expected)))


def inspect_capture(row, size):
    mode = row['case']
    approved = row['consent']
    width, height = size
    if row['dpi'] != 192 or row['pet_restored'] is not True:
        return False
    if approved and row['pet_was_visible'] and row['pet_hidden_observed'] is not True:
        return False
    if mode == 'cancel':
        return row['capture_size'] is None and row['actual_pixels'] is None
    if not approved or not match(row['actual_pixels'], COLORS):
        return False
    expected = [11*x//32 - 3*x//32 for x in size] if mode == 'region' else [width, height]
    return mode in CASES and row['capture_size'] == expected


def analyze(result, events):
    def group(name):
        return [e for e in events if e['event'] == name]

    def steps(name):
        return [e for e in group('m5_capture_step') if e['step'] == name]

    rounds, pressure = group('m5_capture_round'), group('m5_capture_soak_step')
    cases = rounds + pressure
    counts = Counter(e['case'] for e in cases)
    actions = group('m5_interaction_step')
    gui = [e for e in actions if e['action'] == 'resources']
    resources = group('resource_sample')
    totals = [e['observed_tree_totals'] for e in resources]
    summary = group('m5_capture_soak_done')
    geometries = steps('overlay_geometry')
    bounds = geometries[0]['monitor_bounds'] if geometries else None
    interactions = [e for e in actions if e['action'] != 'resources']
    required = {'appearance', 'compact', 'shortcut', 'pet_visibility', 'chat', 'tray'}
    exit_events = group('ai_exit')
    checks = {
        'guest_pass': result['classification'] == 'PASS' and result['suite'] == 'm5-capture-matrix'
                      and result.get('verified') is True,
        'one_continuous_run': len(summary) == 1 and summary[0]['elapsed_seconds'] >= 1800
                               and summary[0]['captures'] == len(cases) and len(group('ai_ready')) == 1,
        'matrix': all([e['iteration'] for e in rounds if e['case'] == case] == list(range(1, n+1))
                      for case, n in zip(CASES, (30, 10, 20))),
        'pressure': len(pressure) >= 40 and [e['iteration'] for e in pressure] == list(range(13, 13+len(pressure))),
        'geometry': bool(bounds) and len(geometries) == counts['region'] and all(
            e['monitor_bounds'] == bounds and e['overlay_bounds'] == [*bounds[:2], bounds[0]+bounds[2], bounds[1]+bounds[3]]
            and e['overlay_dpi'] == 192 for e in geometries),
        'capture': bool(bounds) and all(inspect_capture(e, bounds[2:]) for e in cases),
        'source': len(steps('reference_pixels')) == 1 and match(steps('reference_pixels')[0]['pixels'], COLORS),
        'thumbnail': len(steps('crop_pixel')) == counts['region'] > 0
                     and all(match([e['actual']], COLORS[:1]) for e in steps('crop_pixel')),
        'expanded': len(steps('full_preview_pixels')) == counts['full'] > 0
                    and all(match(e['actual'], COLORS) for e in steps('full_preview_pixels')),
        'attribution': not group('m5_nav_interference') and len(steps('drag_identity')) == counts['region'] > 0
                       and all(e['origins'] == ['tagged_probe'] for e in steps('drag_identity')),
        'interactions': required <= {e['action'] for e in interactions} and
                        [e['iteration'] for e in interactions] == list(range(len(interactions))),
        'resources': len(interactions) == len(gui) == len(resources) > 0,
        'clean': len(exit_events) == 1 and exit_events[0]['clean'] is True
                 and all(e['state'] == 'exited' for e in exit_events[0]['observed']),
    }
    return dict(id=result['id'], guest=result['classification'], complete=all(checks.values()), checks=checks,
                counts=dict(counts), elapsed_seconds=summary[0]['elapsed_seconds'] if summary else None,
                cancellations=dict(Counter('esc' if r['consent'] else 'declined' for r in cases if r['case']=='cancel')),
                pet_hidden_observed=sum(e['pet_hidden_observed'] for e in cases),
                hidden_before=sum(not e['pet_was_visible'] for e in cases),
                uia_errors=len(group('uia_query_error')), actions=dict(Counter(e['action'] for e in interactions)),
                seconds={mode: {key: distribution(e.get(key) for e in cases if e['case'] == mode)
                                for key in ('elapsed_seconds', 'consent_to_selector_seconds', 'consent_to_preview_seconds')}
                         for mode in CASES},
                process_tree={key: distribution(e.get(key) for e in totals)
                              for key in ('private_working_set', 'private', 'threads', 'handles', 'cpu_single_core_percent')},
                windows_cpu_percent=distribution(e['windows_cpu_percent'] for e in resources),
                processes=distribution(e['process_count'] for e in resources),
                gui={component: {key: distribution((e[component] or {}).get(key) for e in gui)
                                 for key in ('gdi', 'user')} for component in ('host_gui_objects','pet_gui_objects')})


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('run', type=Path)
    folder = parser.parse_args().run
    result = json.loads((folder/'result.json').read_text(encoding='utf-8'))
    if folder.name != result['id']:
        parser.error('Run directory and result ID differ')
    with (folder/'events.jsonl').open(encoding='utf-8') as stream:
        report = analyze(result, [json.loads(line) for line in stream])
    print(json.dumps(report, ensure_ascii=False, indent=2))
    raise SystemExit(0 if report['complete'] else 1)
