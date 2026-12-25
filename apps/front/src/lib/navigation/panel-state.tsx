import { parse as parseCookie } from 'cookie';
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useState,
	type ReactNode,
} from 'react';
import {
	readBrowserCookies,
	writeBrowserCookie,
} from '~/lib/browser-cookie/browser-cookie';
import { browserStorage } from '~/lib/browser-storage/browser-storage-instance';

import { PANEL_CLOSED, PANEL_COOKIE_KEY, PANEL_OPEN } from './panel-cookie';

/** Where the choice lived before the server could read it. */
const LEGACY_PANEL_STORAGE_KEY = 'publyapp:sidebar-open';

type PanelState = { open: boolean; toggle: () => void };

const PanelStateContext = createContext<PanelState>({
	open: true,
	toggle: () => {},
});

/** The old browser value; `null` when there is none. */
const readLegacyPanelOpen = (): boolean | null => {
	const raw = browserStorage.get(LEGACY_PANEL_STORAGE_KEY);
	if (raw === 'true') {
		return true;
	}

	return raw === 'false' ? false : null;
};

const writePanelCookie = (open: boolean): boolean =>
	writeBrowserCookie(PANEL_COOKIE_KEY, open ? PANEL_OPEN : PANEL_CLOSED);

/**
 * Owns the state of the side panel and keeps it in a cookie, so the server
 * draws the right state on the first paint. `initialOpen` is what the server
 * read from the request.
 */
export const PanelStateProvider = ({
	initialOpen,
	children,
}: {
	initialOpen: boolean;
	children: ReactNode;
}) => {
	const [open, setOpen] = useState(initialOpen);

	useEffect(() => {
		const legacy = readLegacyPanelOpen();
		const hasCookie = parseCookie(readBrowserCookies() ?? '')[PANEL_COOKIE_KEY];
		if (legacy === null) {
			return;
		}
		// The cookie wins when there is one. Otherwise the old value moves into
		// it, and is removed only once the cookie is known to hold it.
		if (hasCookie !== undefined || writePanelCookie(legacy)) {
			browserStorage.remove(LEGACY_PANEL_STORAGE_KEY);
		}
		if (hasCookie === undefined) {
			queueMicrotask(() => setOpen(legacy));
		}
	}, []);

	const toggle = useCallback(() => {
		setOpen(!open);
		writePanelCookie(!open);
	}, [open]);
	const value = useMemo(() => ({ open, toggle }), [open, toggle]);

	return <PanelStateContext value={value}>{children}</PanelStateContext>;
};

export const usePanelState = (): PanelState => useContext(PanelStateContext);
