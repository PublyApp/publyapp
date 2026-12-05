/**
 * The six lane decisions the central classifier emits, shared by the
 * classifier and the gate's independent push-skip proof so both name the same
 * set instead of keeping two literals that can drift apart.
 */
export const LANE_OUTPUTS = [
	'quality',
	'front',
	'api',
	'e2e',
	'docs',
	'react',
] as const;

export type LaneOutput = (typeof LANE_OUTPUTS)[number];

export type LaneOutputMap = {
	quality: 'true' | 'false';
	front: 'true' | 'false';
	api: 'true' | 'false';
	e2e: 'true' | 'false';
	docs: 'true' | 'false';
	react: 'true' | 'false';
};
