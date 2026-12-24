/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock call above
import { MemberRolesChip } from './member-roles-chip';

afterEach(cleanup);

test('a long role name truncates inside its chip and stays readable in the title', () => {
	const name = 'Responsable des partenariats et de la communication';
	render(
		<MemberRolesChip
			roles={[{ id: 'r1', name, isDefault: false, isFullAccess: false }]}
		/>,
	);

	const chip = screen.getByTitle(name);
	expect(chip.className).toContain('max-w-full');
	expect(screen.getByText(name).className).toContain('truncate');
});
