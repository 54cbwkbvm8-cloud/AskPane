"""Verify only the just-installed candidate. Never type or click into a shared desktop."""
import base64
import ctypes
import json
from pathlib import Path
import runpy
import sqlite3
from contextlib import closing
import subprocess
import sys
import time
from ctypes import wintypes

from guest_windows import inspect_desktop

perf = runpy.run_path(str(Path(__file__).with_name('native-perf.py')))
ui = perf['smoke']
user = ui.user
user.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
user.ShowWindowAsync.argtypes = (wintypes.HWND, ctypes.c_int)


def rendered(hwnd, destination):
    # Ignore startup surfaces with only a shadow and a solid WebView background.
    if not ui.screenshot(hwnd, destination):
        return False
    with ui.Image.open(destination) as image:
        width, height = image.size
        body = image.crop((width//3, height//4, width*5//6, height*3//4))
        low, high = body.convert('L').getextrema()
        return high - low > 70


def settings_flow(owned, out, result, onboarding=False):
    # Invoke only controls from the owned window. Never retry a mutation.
    actions = result['actions'] = []

    def show(label, expected, frame):
        if not ui.point(label, owned(), invoke=True):
            raise AssertionError('Control not found: ' + label)
        actions.append(label)
        ui.wait_for(lambda: ui.point(expected, owned(), exists=True), 'Missing ' + expected)
        if frame:
            ui.wait_for(lambda: rendered(owned(), out / (frame + '.png')), 'No settings frame')

    if onboarding:
        ui.wait_for(lambda: ui.point('配置 AI 服务', owned(), exists=True), 'No first-use shortcut')
        assert rendered(owned(), out / 'welcome.png')
        show('配置 AI 服务', '保存 Key', 'models')
        assert ui.point('DeepSeek API Key', owned(), exists=True)
        show('通用', '登录时启动', 'general')
        # Verify ownership detection, never enable or remove actual login entries.
        ui.wait_for(lambda: ui.point('登录时启动', owned(), clickable=True), 'No editable installed login policy')
        result['login_control_enabled'] = True
        show('外观', '浅色', 'appearance')
    else:
        show('设置', '设置分类', 'appearance')
    show('语音', '检测设备与模型', 'voice')
    show('检测设备与模型', '模型缺失或校验失败', 'voice-result')
    show('对话与人设', '人设强度', 'mode')
    if globals().get('PUBLIC_EDITION', False):
        show('桌宠', '启动桌宠', 'edition')
        assert ui.point('切换显隐', owned(), exists=True)
        show('个性化', '选择助手头像', 'personal')
        show('快捷键', '显示或隐藏窗口', 'shortcuts')
        show('关于', 'v1.1.0-rc.4', 'about')
        result['public_edition'] = True
        return
    show('桌宠', '启动桌宠', None)
    show('启动桌宠', '停止桌宠', None)
    ui.wait_for(lambda: ui.point('切换显隐', owned(), clickable=True), 'Pet not trusted')
    result['trusted_pet'] = True
    ui.wait_for(lambda: rendered(owned(), out / 'pet.png'), 'No trusted pet frame')


def expand_history_trigger(hwnd):
    # Radix marks the trigger as a popup. WebView2 can expose ExpandCollapse
    # rather than Invoke. Only the owned, enabled history trigger may be expanded.
    script = r"""
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$root=[Windows.Automation.AutomationElement]::FromHandle([IntPtr]__HANDLE__)
if ($root.Current.ProcessId -ne __OWNER__) {exit 2}
$c=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,'启用会话保存')
$nodes=$root.FindAll([Windows.Automation.TreeScope]::Descendants,$c)
if ($nodes.Count -ne 1) {exit 3}
$node=$nodes[0]
if (!$node.Current.IsEnabled -or $node.Current.IsOffscreen) {exit 4}
$p=$null
if ($node.TryGetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern,[ref]$p)) {
  if ($p.Current.ExpandCollapseState -ne 'Collapsed') {exit 5}
  $p.Expand()
  'expanded'
} else {
  'no_expand'
}
""".replace('__HANDLE__', str(hwnd)).replace('__OWNER__', str(ui.hwnd_pid(hwnd)))
    response = subprocess.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-EncodedCommand',
                               base64.b64encode(script.encode('utf-16-le')).decode()],
                              capture_output=True, timeout=12, creationflags=subprocess.CREATE_NO_WINDOW)
    if response.returncode:
        raise AssertionError('History trigger state unavailable')
    return response.stdout.strip() == b'expanded'


def persistence_flow(owned, local, out, result, restart):
    def invoke(label):
        try:
            ui.wait_for(lambda: ui.point(label, owned(), exists=True), 'Missing ' + label)
            if not ui.point(label, owned(), invoke=True):
                raise AssertionError(label)
        except (AssertionError, RuntimeError):
            ui.screenshot(owned(), out / 'control-failure.png')
            raise
        result.setdefault('actions', []).append(label)

    def enabled():
        path = local / 'history-v1.sqlite3'
        with closing(sqlite3.connect(path.as_uri() + '?mode=ro', uri=True)) as db:
            return db.execute('SELECT enabled FROM workspace WHERE row_id=1').fetchone()[0]

    def light():
        return json.loads((local / 'appearance-v1.json').read_text(encoding='utf-8'))['theme'] == 'light'

    assert enabled() == int(restart)
    if restart:
        assert light()
        ui.wait_for(lambda: rendered(owned(), out / 'resumed.png'), 'No content after restart')
    invoke('设置')
    ui.wait_for(lambda: ui.point('设置分类', owned(), exists=True), 'No settings')
    if not restart:
        if not ui.point('浅色', owned(), select=True):
            raise AssertionError('Light theme not selectable')
        ui.wait_for(light, 'Theme not saved')
        invoke('对话与人设')
        ui.wait_for(lambda: ui.point('人设强度', owned(), exists=True), 'No persona')
        ui.wait_for(lambda: rendered(owned(), out / 'persona.png'), 'No persona frame')
    invoke('隐私与安全')
    ui.wait_for(lambda: ui.point('清除本机历史', owned(), exists=True), 'No privacy page')
    ui.wait_for(lambda: rendered(owned(), out / ('privacy-resumed.png' if restart else 'privacy.png')),
                'No privacy frame')
    if not restart:
        if expand_history_trigger(owned()):
            result['trigger'] = 'ExpandCollapse'
        else:
            hit = ui.point('启用会话保存', owned(), clickable=True)
            if not hit:
                raise AssertionError('Cannot verify history button')
            ui.click_owned_control(owned(), hit)
            result['trigger'] = 'UIA hit-tested pointer'
        invoke('确认启用')
        ui.wait_for(enabled, 'History opt-in not saved')
    ui.wait_for(lambda: ui.point('关闭会话保存', owned(), exists=True), 'History not enabled')
    result.update(history_enabled=enabled(), theme_light=light())


def pet_chat(owned, out, result, calls):
    """Test only against the isolated bundle and synthetic loopback provider."""
    root = ui.hwnd_pid(owned())
    assert ui.point('设置', owned(), invoke=True)
    ui.wait_for(lambda: ui.point('桌宠', owned(), exists=True), 'No navigation')
    assert ui.point('桌宠', owned(), invoke=True)
    ui.wait_for(lambda: ui.point('启动桌宠', owned(), exists=True), 'No pet controls')
    assert ui.point('启动桌宠', owned(), invoke=True)
    ui.wait_for(lambda: ui.point('切换显隐', owned(), clickable=True), 'No trusted pet')
    pet = ui.wait_for(lambda: ui.find('NaiwaDesktop.Source.v1'), 'Missing pet window')
    pid = ui.hwnd_pid(pet)
    result['pet_pid'] = pid

    def pet_owned():
        assert ui.hwnd_pid(owned()) == root and ui.hwnd_pid(pet) == pid
        assert any(p == pid and pp == root and exe == '奶蛙桌宠.exe'
                   for p, pp, exe, _ in perf['tree_entries'](root))
        return pet

    def windows():
        pet_owned()
        found = []
        @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
        def visit(hwnd, _):
            if hwnd != pet and user.IsWindowVisible(hwnd) and ui.hwnd_pid(hwnd) == pid:
                found.append(hwnd)
            return True
        assert user.EnumWindows(visit, 0)
        return found

    result['trusted_pet'] = True
    for visible in (False, True):
        assert ui.point('切换显隐', owned(), invoke=True)
        ui.wait_for(lambda: bool(user.IsWindowVisible(pet_owned())) == visible, 'Pet visibility')
        ui.wait_for(lambda: ui.point('切换显隐', owned(), clickable=True), 'Toggle pending')
    result['pet_hide_restore'] = True
    prior = set(windows())
    # No desktop pointer input. The verified WinForms HWND handles its own menu.
    assert user.PostMessageW(pet_owned(), 0x204, 2, 0x00100010)
    assert user.PostMessageW(pet_owned(), 0x205, 0, 0x00100010)
    menu = ui.wait_for(lambda: next((h for h in windows() if h not in prior
                                     and ui.point('打开对话', h, exists=True)), None), 'No pet menu')
    assert menu in windows() and ui.point('打开对话', menu, invoke=True)
    ui.wait_for(lambda: ui.point('快捷提问', owned(), value=''), 'No quick editor')
    result['quick_editor'] = True
    question = '合成验证：请回答一个问题'
    assert ui.point('快捷提问', owned(), set_value=question)
    assert rendered(owned(), out / 'quick-dialog.png')
    assert not calls and ui.point('发送并显示气泡', owned(), invoke=True)
    ui.wait_for(lambda: len(calls) == 1, 'No quick request')
    assert calls[0]['stream'] and calls[0]['messages'][-1] == {'role':'user','content':question}
    def bubble():
        for h in windows():
            if h in prior or h == menu:
                continue
            if user.GetWindowLongPtrW(h, -20) & 0x8080000 != 0x8080000:
                continue
            x,y,r,b = ui.rect(h)
            if r-x > 60 and b-y > 30:
                return [r-x,b-y]
    result['bubble_window_px'] = ui.wait_for(bubble, 'No new layered pet window')
    ui.wait_for(lambda: ui.point('正式 Provider 已接收网络回复。', owned(), exists=True)
                and not ui.point('停止生成', owned(), exists=True), 'No matching quick response')
    result['quick_answer'] = True
    assert len(calls) == 1 and rendered(owned(), out / 'quick-answer.png')


def study_flow(owned, out, result, calls, pid):
    from types import SimpleNamespace
    capture = runpy.run_path(str(Path(__file__).with_name('native-m5.py')))
    api = SimpleNamespace(smoke=ui, event=lambda *a, **kw: None)

    def press(name):
        ui.wait_for(lambda: ui.point(name, owned(), clickable=True), 'Missing test control: ' + name)
        assert ui.point(name, owned(), invoke=True), name

    ui.wait_for(lambda: ui.point('切换模型', owned(), exists=True) and not ui.point('配置 AI 服务', owned(), exists=True), 'No fixture service')
    press('屏幕截图')
    press('全屏截图')
    ui.wait_for(lambda: ui.point('全屏截图', owned(), selected=True), 'Screen not selected')
    with capture['synthetic_desktop'](ui, owned(), study=True) as (fixture, bounds):
        assert user.SetWindowPos(owned(), -1, 0, 0, 0, 0, 0x13)
        capture['safe_cover'](ui, fixture, bounds, {fixture, owned()})
        press('继续截图')
        capture['accept_consent'](api, pid, True)
        ui.wait_for(lambda: ui.point('查看与识别', owned(), exists=True), 'No preview')
    press('查看与识别')
    press('本机提取文字')
    field = '本机识别结果'
    ui.wait_for(lambda: ui.point(field, owned(), exists=True), 'No local OCR')
    assert not calls and rendered(owned(), out/'ocr.png')
    result['ocr_editable'] = True
    prompt = '数学练习 Math：x = 24, y = 36，求 x + y'
    ui.point(field, owned(), set_value=prompt)
    ui.wait_for(lambda: ui.point(field, owned(), value=prompt), 'Edited OCR mismatch')
    press('填入输入框')
    ui.wait_for(lambda: ui.point('输入你的问题', owned(), value=prompt), 'Draft did not match')
    assert not calls
    press('发送')
    ui.wait_for(lambda: len(calls) == 1, 'HTTP absent')
    assert calls[0]['stream'] and calls[0]['messages'][-1] == dict(role='user', content=prompt)
    ui.wait_for(lambda: ui.point('正式 Provider 已接收网络回复。', owned(), exists=True)
                and not ui.point('停止生成', owned(), exists=True), 'Missing final response')
    result['edited_text_only'] = True
    assert rendered(owned(), out/'study-answer.png')


def loopback_chat(owned, out, result, calls):
    """Only for a separate frozen fixture. Never synthesize keystrokes or retry send."""
    def present(name):
        return ui.point(name, owned(), exists=True)

    ui.wait_for(lambda: present("切换模型") and not present("配置 AI 服务"), "No fixture health response")
    questions = ["合成验证：请回答一个问题", "请结合上一条继续回答"]
    for index, text in enumerate(questions, 1):
        # UIA can see the editor before the new document is ready for input.
        # Wait on read-only state. Never replay an ambiguous write or send.
        ui.wait_for(lambda: ui.point("输入你的问题", owned(), value=""), "Editor not empty")
        # A stale ValuePattern may still contain the old value after SetValue.
        # Write once, then require an independent exact read from the owned editor
        # on every turn. The actual provider payload is checked again below.
        immediate = ui.point("输入你的问题", owned(), set_value=text)
        result.setdefault("immediate_editor_echo", []).append(bool(immediate))
        ui.wait_for(lambda: ui.point("输入你的问题", owned(), value=text), "Editor mismatch")
        ui.wait_for(lambda: ui.point("发送", owned(), clickable=True), "No enabled send")
        assert ui.point("发送", owned(), invoke=True)
        ui.wait_for(lambda: len(calls) == index, "No matching loopback call")
        messages = calls[-1]["messages"]
        assert calls[-1]["stream"] and messages[-1] == {"role": "user", "content": text}
        if index == 2:
            assert [m["role"] for m in messages] == ["system", "user", "assistant", "user"]
            assert messages[1]["content"] == questions[0]
            assert "正式 Provider 已接收网络回复。" in messages[2]["content"]
        ui.wait_for(lambda: present("正式 Provider 已接收网络回复。") and
                    not present("停止生成"), "Incomplete response")
        result["loopback_rounds"] = index
        assert rendered(owned(), out / f"loopback-{index}.png")
    assert len(calls) == 2


def run(exe, out, profile, result, settings, roundtrip=False, restart=False, loopback=None, onboarding=False, restore_chat=False, quick=False, study=False):
    env = ui.profile_env(profile)
    if loopback:
        env["NAIWA_M2_FIXTURE_ORIGIN"] = loopback[0]
        if roundtrip:
            env["NAIWA_M4_FIXTURE"] = "1"
    local = Path(env['LOCALAPPDATA']) / 'NaiwaModern'
    local.mkdir(parents=True, exist_ok=True)
    (local / 'window-policy-v1.json').write_text(json.dumps(dict(
        version=1, topmost=True, passive=False, close_to_tray=False, restore_position=True, opacity=100)))
    (local / 'shortcuts-v1.json').write_text(json.dumps(dict(version=1, bindings={'visibility':'Ctrl+Alt+F10'})))
    with ui.exclusive_native_desktop():
        facts, blockers = inspect_desktop()
        result['preflight'] = {k: facts.get(k) for k in ('guest_cpu_percent', 'free_memory_mib')}
        if blockers or ui.find() or ui.find('NaiwaDesktop.Source.v1') or ui.shortcut_unavailable():
            result.update(classification='ENVIRONMENT_BLOCKED', blockers=blockers)
            raise RuntimeError('Session unavailable')
        start = time.monotonic()
        proc = subprocess.Popen([exe], cwd=exe.parent, env=env)
        with perf['ProcessTrace'](proc.pid) as trace:
            try:
                hwnd = ui.wait_for(lambda: ui.find(pid=proc.pid), 'No owned HWND', 35)
                def owned():
                    if proc.poll() is not None or ui.find(pid=proc.pid) != hwnd:
                        raise RuntimeError('Window changed')
                    return hwnd
                result['hwnd_s'] = round(time.monotonic() - start, 3)
                try:
                    ui.wait_for(lambda: user.IsWindowVisible(owned()), 'Not visible')
                except AssertionError:
                    # Preserve the 20 s failure, then observe delayed startup before requesting exit.
                    result['late_visibility'] = True
                    ui.wait_for(lambda: user.IsWindowVisible(owned()), 'Still not visible', 20)
                result.update(visible_s=round(time.monotonic()-start, 3), dpi=user.GetDpiForWindow(hwnd))
                assert user.GetWindowLongPtrW(owned(), -20) & ui.TOPMOST
                ui.wait_for(ui.shortcut_unavailable, 'No shortcut')
                result.update(hotkey=True)
                ui.wait_for(lambda: rendered(owned(), out/'window.png'), 'No safe frame')
                result.update(frame_s=round(time.monotonic()-start, 3))
                user.ShowWindowAsync(owned(), 6)
                ui.wait_for(lambda: user.IsIconic(owned()), 'No minimize')
                user.ShowWindowAsync(owned(), 9)
                ui.wait_for(lambda: not user.IsIconic(owned()) and user.IsWindowVisible(owned()), 'No restore')
                result['restore'] = True
                result['foreground_owned'] = user.GetForegroundWindow() == owned()
                result['sample'] = perf['idle_stats'](proc.pid, 5)
                result['frame'] = ui.wait_for(lambda: rendered(owned(), out/'restored.png'), 'No restored content')
                if restore_chat:
                    ui.wait_for(lambda: ui.point("请结合上一条继续回答", owned(), exists=True),
                                "The second question was not restored")
                    assert ui.point("正式 Provider 已接收网络回复。", owned(), exists=True)
                    assert rendered(owned(), out / "restored-chat.png")
                    result["chat_restored"] = True
                if loopback:
                    if roundtrip:
                        persistence_flow(owned, local, out, result, False)
                        assert ui.point("当前对话", owned(), invoke=True)
                        ui.wait_for(lambda: ui.point("输入你的问题", owned(), exists=True), "No editor")
                    if study:
                        study_flow(owned, out, result, loopback[1], proc.pid)
                    else:
                        (pet_chat if quick else loopback_chat)(owned, out, result, loopback[1])
                if settings:
                    settings_flow(owned, out, result, onboarding)
                if roundtrip and not loopback:
                    persistence_flow(owned, local, out, result, restart)
                if study:
                    ui.tray_exit(proc.pid, before_selection=trace.mark_exit, controls=ui.tray_controls())
                    proc.wait(timeout=15)
                    result['tray_exit'] = True
            finally:
                trace.mark_exit()
                if proc.poll() is None and (target := ui.find(pid=proc.pid)):
                    user.PostMessageW(target, 0x10, 0, 0)
                result['trace'] = trace.finish()
                result.update(exit=proc.poll(), released=not ui.shortcut_unavailable())
            assert result['exit'] == 0 and result['released']
            assert not result['trace']['sampling_errors']
            assert all(row['state'] == 'exited' for row in result['trace']['observed'])
            result['classification'] = 'UNVERIFIED' if result.get('late_visibility') else 'PASS'


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('target', 'output', 'isolated'):
        parser.add_argument(name, type=Path)
    parser.add_argument('--settings', action='store_true')
    parser.add_argument('--onboarding', action='store_true')
    parser.add_argument('--roundtrip', action='store_true')
    parser.add_argument('--public-edition', action='store_true')
    args = parser.parse_args()
    PUBLIC_EDITION = args.public_edition
    if args.onboarding:
        args.settings = True
    if args.settings and args.roundtrip:
        parser.error('Choose one flow')
    target, output, isolated = args.target, args.output, args.isolated
    output.mkdir(exist_ok=False)
    isolated.mkdir(exist_ok=False)
    evidence = {'classification':'UNVERIFIED'}
    try:
        run(target, output, isolated, evidence, args.settings, args.roundtrip, onboarding=args.onboarding)
        if args.roundtrip:
            evidence['restart'] = {'classification': 'UNVERIFIED'}
            try:
                run(target, output, isolated, evidence['restart'], False, True, True)
            finally:
                if evidence['restart']['classification'] != 'PASS':
                    evidence['classification'] = 'UNVERIFIED'
    finally:
        (output/'result.json').write_text(json.dumps(evidence, indent=2))
        print(evidence['classification'])
