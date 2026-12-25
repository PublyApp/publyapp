/** @vitest-environment jsdom */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test, vi } from 'vitest';
import { getSecondaryPanelItems } from '~/lib/navigation/route-metadata';

import { buildStaffTeamPanelGroups } from './_staff-list-team';
import { buildJobsPanelGroups } from './jobs/_jobs-panel';

const translate = (key: string) => key.replace(/^common:/, '');

/** The Tabler glyph a rendered icon draws, read from its own class. */
const iconName = (markup: string) =>
	/tabler-icon-([a-z0-9-]+)/.exec(markup)?.[1];

const shellEntries = (pathname: string) =>
	getSecondaryPanelItems(pathname).map(({ Icon, labelKey }) => ({
		icon: iconName(renderToStaticMarkup(<Icon />)),
		label: labelKey,
	}));

const pageEntries = (
	group: ReturnType<typeof buildStaffTeamPanelGroups>[number] | undefined,
) =>
	group?.entries.map(({ icon, label }) => ({
		icon: iconName(renderToStaticMarkup(<>{icon}</>)),
		label,
	}));

describe('section links of the list pages', () => {
	test('the team panel has the icons and labels of the shell links', () => {
		const [group] = buildStaffTeamPanelGroups(
			translate,
			'staff',
			{ staff: 1, invitations: 1, roles: 1 },
			vi.fn<() => void>(),
		);

		expect(pageEntries(group)).toEqual([
			{ icon: 'users', label: 'nav-staff-all-users' },
			{ icon: 'user-plus', label: 'nav-staff-invitations' },
			{ icon: 'shield-lock', label: 'nav-staff-roles' },
			{ icon: 'file-search', label: 'nav-staff-audit-logs' },
		]);
		expect(shellEntries('/staff/staff-users')).toEqual(pageEntries(group));
	});

	test('the jobs panel has the icons and labels of the shell links', () => {
		const [group] = buildJobsPanelGroups({
			t: translate,
			current: 'queue',
			overview: {
				counts: { queue: 1, deadLetters: 1, systemJobs: 1 },
				queueCounts: null,
				deadLetterCounts: null,
				systemJobCounts: null,
			},
			filterCounts: {},
			filters: [],
			filtersValue: {},
			onSection: vi.fn<() => void>(),
			onShortcut: vi.fn<() => void>(),
		});

		expect(pageEntries(group)).toEqual([
			{ icon: 'stack-2', label: 'nav-staff-jobs-queue' },
			{ icon: 'alert-triangle', label: 'nav-staff-jobs-dead-letter' },
			{ icon: 'settings-automation', label: 'nav-staff-jobs-system' },
		]);
		expect(shellEntries('/staff/jobs')).toEqual(pageEntries(group));
	});
});
