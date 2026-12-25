import { createServerFn } from '@tanstack/react-start';
import { getRequestHeader } from '@tanstack/react-start/server';
import { readPanelOpen } from '~/lib/navigation/panel-cookie';

/** Whether this request's cookie says the side panel is open. */
export const readPanelOpenForRequest = createServerFn({
	method: 'GET',
}).handler(async () => readPanelOpen(getRequestHeader('cookie')));
