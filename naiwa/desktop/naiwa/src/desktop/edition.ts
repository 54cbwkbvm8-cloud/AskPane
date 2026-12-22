// Only explicit Start/Stop persists. Visibility shortcuts are temporary.
const preference = 'askpane.pet.startWithApp'
export function restorePet() {
  try { return localStorage.getItem(preference) === '1' } catch { return false }
}

export function rememberPet(enabled: boolean) {
  try { localStorage.setItem(preference, enabled ? '1' : '0'); return true } catch { return false }
}
