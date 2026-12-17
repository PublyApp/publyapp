import { createStart } from '@tanstack/react-start';
import { serializationAdapters } from '~/lib/server/server-failure-adapter';

export const startInstance = createStart(() => ({ serializationAdapters }));
