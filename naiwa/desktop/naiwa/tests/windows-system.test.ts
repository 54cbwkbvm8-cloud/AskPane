import { describe, expect, it } from 'vitest'
import { physicalPoint } from '../src/pages/capture-overlay'
import { shortcutFromKey } from '../src/pages/shortcut-settings'

describe('selection coordinates', () => {
  for (const scale of [1, 1.25, 1.5, 2]) {
    it(`maps the displayed client area at ${scale * 100}% rather than the monitor origin`, () => {
      const bounds = { x: -1800, y: -200, width: 1800, height: 1100 }
      const area = { left: 8, top: 24, width: bounds.width / scale, height: bounds.height / scale }
      expect(physicalPoint([8 + 450 / scale, 24 + 825 / scale], area, bounds)).toEqual([450, 825])
      expect(physicalPoint([-20, area.top + 1600], area, bounds)).toEqual([0, 1100])
    })
  }
})

describe('global shortcut recording', () => {
  const plain = { code: 'KeyQ', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }
  it('normalizes modifiers and uses the physical key code', () => {
    expect(shortcutFromKey({ ...plain, ctrlKey: true, altKey: true, shiftKey: true })).toBe('Ctrl+Alt+Shift+Q')
    expect(shortcutFromKey({ ...plain, code: 'F24', metaKey: true })).toBe('Super+F24')
  })
  it('leaves typing, navigation keys and unsupported chords to the focused control', () => {
    expect(shortcutFromKey(plain)).toBeNull()
    expect(shortcutFromKey({ ...plain, shiftKey: true })).toBeNull()
    expect(shortcutFromKey({ ...plain, code: 'Tab', ctrlKey: true })).toBeNull()
  })
})
