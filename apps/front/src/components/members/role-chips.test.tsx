/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';

import { RoleChips, RoleNameChip } from './role-name-chip';

afterEach(cleanup);

const LONG = 'Responsable des publications régionales';

test('a role chip truncates on an inner span, never on the flex chip, and keeps the full name', () => {
	render(<RoleNameChip name={LONG} />);

	const chip = screen.getByTitle(LONG);
	expect(chip.className).toContain('max-w-full');
	expect(chip.className).not.toContain('truncate');
	expect(screen.getByText(LONG).className).toContain('truncate');
});

test('several roles show the first one whole and a +N chip listing the others', () => {
	render(
		<RoleChips
			roles={[
				{ id: 'a', name: LONG },
				{ id: 'b', name: 'Éditeur' },
				{ id: 'c', name: 'Lecteur' },
			]}
		/>,
	);

	expect(screen.getByText(LONG)).toBeTruthy();
	expect(screen.queryByText('Éditeur')).toBeNull();
	expect(screen.getByText('+2').getAttribute('title')).toBe('Éditeur, Lecteur');
});
