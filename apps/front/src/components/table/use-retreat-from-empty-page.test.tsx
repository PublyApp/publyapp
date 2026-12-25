/** @vitest-environment jsdom */
import { renderHook } from '@testing-library/react';
import { useState } from 'react';
import { expect, test } from 'vitest';

import { useRetreatFromEmptyPage } from './use-retreat-from-empty-page';

const answeredEmpty = {
	data: [],
	isError: false,
	isFetching: false,
	isPlaceholderData: false,
};

test('two cached empty pages in a row end on page 1 with a stable callback', () => {
	const { result } = renderHook(() => {
		const [pageIndex, setPage] = useState(3);
		const [back] = useState(
			() => () => setPage((page) => Math.max(page - 1, 0)),
		);
		useRetreatFromEmptyPage(
			{ pageIndex, onPreviousPage: back },
			answeredEmpty,
			0,
		);
		return pageIndex;
	});

	expect(result.current).toBe(0);
});
