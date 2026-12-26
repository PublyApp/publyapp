/**
 * @vitest-environment jsdom
 */
import {
	createBrowserHistory,
	createRootRoute,
	createRouter,
	RouterProvider,
} from '@tanstack/react-router';
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import { useRef } from 'react';
import { useForm } from 'react-hook-form';
import { afterEach, describe, expect, test } from 'vitest';
import {
	destroyOpenHistories,
	registerOpenHistory,
} from '~/test-helpers/history-tracker';

import { useLeaveGuard } from './use-leave-guard';

// A real form: it is « unsaved » exactly when react-hook-form says it is dirty,
// like every form that uses the guard. « Save » raises the same ref the pages use.
const GuardedForm = () => {
	const {
		register,
		formState: { isDirty },
	} = useForm({ defaultValues: { name: '' } });
	const hasSavedRef = useRef(false);
	useLeaveGuard(() => isDirty && !hasSavedRef.current);

	return (
		<div>
			<input aria-label="name" {...register('name')} />
			<button
				type="button"
				onClick={() => {
					hasSavedRef.current = true;
				}}
			>
				save
			</button>
		</div>
	);
};

const renderForm = async () => {
	window.history.replaceState(null, '', '/');
	const history = createBrowserHistory();
	registerOpenHistory(history);
	const router = createRouter({
		routeTree: createRootRoute({
			component: GuardedForm,
			staticData: { crumbs: 'shell' },
		}),
		history,
	});
	render(<RouterProvider router={router} />);
	await waitFor(() => expect(screen.getByLabelText('name')).toBeTruthy());
};

/** A real cancelable `beforeunload`, as a reload or a tab close fires it. */
const reloadIsStopped = (): boolean => {
	const event = new Event('beforeunload', { cancelable: true });
	window.dispatchEvent(event);
	return event.defaultPrevented;
};

const type = (value: string) =>
	fireEvent.input(screen.getByLabelText('name'), { target: { value } });

afterEach(() => {
	cleanup();
	destroyOpenHistories();
});

describe('useLeaveGuard', () => {
	test('an untouched form does not stop a reload', async () => {
		await renderForm();

		expect(reloadIsStopped()).toBe(false);
	});

	test('a form with something typed stops a reload', async () => {
		await renderForm();
		type('Acme');

		await waitFor(() => expect(reloadIsStopped()).toBe(true));
	});

	test('typed then erased does not stop a reload', async () => {
		await renderForm();
		type('Acme');
		await waitFor(() => expect(reloadIsStopped()).toBe(true));
		type('');

		await waitFor(() => expect(reloadIsStopped()).toBe(false));
	});

	test('typed then saved does not stop a reload', async () => {
		await renderForm();
		type('Acme');
		await waitFor(() => expect(reloadIsStopped()).toBe(true));
		fireEvent.click(screen.getByText('save'));

		expect(reloadIsStopped()).toBe(false);
	});
});
