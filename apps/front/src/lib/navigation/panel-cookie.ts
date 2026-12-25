import { parse as parseCookie } from 'cookie';

/** Only a closed panel is written as `closed`: no cookie means open. */
export const PANEL_COOKIE_KEY = 'publyapp-panel';
export const PANEL_CLOSED = 'closed';
export const PANEL_OPEN = 'open';

/** Whether the side panel is open, from a `Cookie` header (open by default). */
export const readPanelOpen = (cookieHeader: string | undefined): boolean =>
	parseCookie(cookieHeader ?? '')[PANEL_COOKIE_KEY] !== PANEL_CLOSED;
