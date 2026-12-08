/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, test } from 'vitest';

import { useClientSnapshot, useHydrated } from './use-hydrated';

afterEach(cleanup);

const HydratedProbe = () => <p>{String(useHydrated())}</p>;
const SnapshotProbe = () => (
	<p>{useClientSnapshot(() => 'client', 'server')}</p>
);

describe('useHydrated / useClientSnapshot', () => {
	test('the server render uses the server value', () => {
		expect(renderToString(<HydratedProbe />)).toContain('false');
		expect(renderToString(<SnapshotProbe />)).toContain('server');
	});

	test('the client render reads the live value', () => {
		render(
			<>
				<HydratedProbe />
				<SnapshotProbe />
			</>,
		);

		expect(screen.getByText('true')).toBeTruthy();
		expect(screen.getByText('client')).toBeTruthy();
	});
});
