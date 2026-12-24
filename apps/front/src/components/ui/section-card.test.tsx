/**
 * @vitest-environment jsdom
 */
import { IconBuilding } from '@tabler/icons-react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';

import { SectionCard } from './section-card';

afterEach(cleanup);

describe('SectionCard', () => {
	test('renders the uppercase label row, action and inner block', () => {
		render(
			<SectionCard
				label="Aperçu"
				icon={<IconBuilding />}
				action={<button type="button">Voir tout</button>}
			>
				<p>Contenu</p>
			</SectionCard>,
		);

		expect(screen.getByText('Aperçu')).toBeTruthy();
		expect(screen.getByText('Contenu')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Voir tout' })).toBeTruthy();
	});

	test('headerClassName and contentClassName reach the header and the body', () => {
		render(
			<SectionCard
				label="Aperçu"
				headerClassName="header-extra"
				contentClassName="body-extra"
			>
				<p>Contenu</p>
			</SectionCard>,
		);

		const label = screen.getByText('Aperçu');
		expect(label.closest('.header-extra')).toBeTruthy();
		expect(screen.getByText('Contenu').closest('.body-extra')).toBeTruthy();
	});
});
