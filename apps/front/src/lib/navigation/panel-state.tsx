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
import { readBrowserCookies } from '~/lib/browser-cookie/browser-cookie';
import { browserStorage } from '~/lib/browser-storage/browser-storage-instance';
import { setPanelOpen } from '~/server/panel-state';

import { PANEL_COOKIE_KEY } from './panel-cookie';

/** Where the choice lived before the server could read it. */
const LEGACY_PANEL_STORAGE_KEY = 'publyapp:sidebar-open';

type PanelState = { open: boolean; toggle: () => void };

const PanelStateContext = createContext<PanelState>({
	open: true,
	toggle: () => {},
});

/** The old browser value, read once and removed; `null` when there is none. */
const takeLegacyPanelOpen = (): boolean | null => {
	const raw = browserStorage.get(LEGACY_PANEL_STORAGE_KEY);
	browserStorage.remove(LEGACY_PANEL_STORAGE_KEY);
	if (raw === 'true') {
		return true;
	}

	return raw === 'false' ? false : null;
};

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
		const legacy = takeLegacyPanelOpen();
		const hasCookie = parseCookie(readBrowserCookies() ?? '')[PANEL_COOKIE_KEY];
		if (legacy === null || hasCookie !== undefined) {
			return;
		}
		void setPanelOpen({ data: { open: legacy } }).then(() => setOpen(legacy));
	}, []);

	const toggle = useCallback(() => {
		setOpen(!open);
		void setPanelOpen({ data: { open: !open } });
	}, [open]);
	const value = useMemo(() => ({ open, toggle }), [open, toggle]);

	return <PanelStateContext value={value}>{children}</PanelStateContext>;
};

export const usePanelState = (): PanelState => useContext(PanelStateContext);
