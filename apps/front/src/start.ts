import { createStart } from '@tanstack/react-start';
import { serverFailureAdapter } from '~/lib/server/server-failure-adapter';

export const startInstance = createStart(() => ({
	serializationAdapters: [serverFailureAdapter],
}));
