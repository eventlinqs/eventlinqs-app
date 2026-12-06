/**
 * Whether the desktop section panel is open, remembered per browser in one cookie the server reads (so the first paint
 * is already right) and the rail's button writes. Open unless the person hid it. Pure.
 */
export const PANEL_COOKIE = 'el_admin_panel'

export function panelCookieValue(open: boolean): 'open' | 'hidden' {
  return open ? 'open' : 'hidden'
}

export function panelOpenFromCookie(value: string | undefined | null): boolean {
  return value !== 'hidden'
}
