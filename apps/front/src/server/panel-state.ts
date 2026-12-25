import { createServerFn } from '@tanstack/react-start';
import { getRequestHeader, setCookie } from '@tanstack/react-start/server';
import { compile, z } from 'zod';
import {
	PANEL_CLOSED,
	PANEL_COOKIE_KEY,
	PANEL_OPEN,
	readPanelOpen,
} from '~/lib/navigation/panel-cookie';
import { parseServerInput } from '~/lib/server/parse-server-input';

import duration from '@org/shared-ts/utils/duration.utils';

/** Whether this request's cookie says the side panel is open. */
export const readPanelOpenForRequest = createServerFn({
	method: 'GET',
}).handler(async () => readPanelOpen(getRequestHeader('cookie')));

const buildSetPanelOpenInputSchema = () =>
	compile(z.object({ open: z.boolean() }));

let compiledSetPanelOpenInput:
	| ReturnType<typeof buildSetPanelOpenInputSchema>
	| undefined;
const getSetPanelOpenInputSchema = () =>
	(compiledSetPanelOpenInput ??= buildSetPanelOpenInputSchema());

type SetPanelOpenInput = z.infer<
	ReturnType<typeof buildSetPanelOpenInputSchema>
>;

/** Keeps the choice in a cookie, so the next page is drawn right at once. */
export const setPanelOpen = createServerFn({ method: 'POST' })
	.validator((data): SetPanelOpenInput =>
		parseServerInput(getSetPanelOpenInputSchema(), data),
	)
	.handler(async ({ data }) => {
		setCookie(PANEL_COOKIE_KEY, data.open ? PANEL_OPEN : PANEL_CLOSED, {
			path: '/',
			maxAge: duration.toSeconds('365d'),
			sameSite: 'lax',
		});
		return { open: data.open };
	});
