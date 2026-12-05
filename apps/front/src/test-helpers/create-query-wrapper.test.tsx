/**
 * @vitest-environment jsdom
 */
import { useQueryClient } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';

import {
	clearActiveQueryClient,
	createWrapper,
	getActiveQueryClient,
	renderWithQueryClient,
} from './create-query-wrapper';

afterEach(() => {
	cleanup();
	clearActiveQueryClient();
});

const RetryProbe = () => {
	const queryClient = useQueryClient();
	const retry = queryClient.getDefaultOptions().queries?.retry;

	return <div>{retry === false ? 'no-retry' : 'retry'}</div>;
};

describe('createWrapper', () => {
	test('provides a fresh no-retry client and tracks it for teardown', () => {
		const Wrapper = createWrapper();

		render(
			<Wrapper>
				<RetryProbe />
			</Wrapper>,
		);

		expect(screen.getByText('no-retry')).toBeTruthy();
		expect(getActiveQueryClient()).toBeDefined();

		clearActiveQueryClient();

		expect(getActiveQueryClient()).toBeUndefined();
	});

	test('builds a distinct client per call', () => {
		createWrapper();
		const first = getActiveQueryClient();
		createWrapper();
		const second = getActiveQueryClient();

		expect(first).not.toBe(second);
	});
});

describe('renderWithQueryClient', () => {
	test('renders the element under a default client without tracking it', () => {
		clearActiveQueryClient();

		renderWithQueryClient(<RetryProbe />);

		expect(screen.getByText('retry')).toBeTruthy();
		expect(getActiveQueryClient()).toBeUndefined();
	});
});
