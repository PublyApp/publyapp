type StubbedResult = string | number | boolean | null | undefined | object;

/**
 * A partial stub typed as what the real hook returns. The mock keeps the real
 * hook's parameters and return type; the stub only supplies the members the
 * surface under test reads (a full query or mutation result is far larger).
 */
export const stubHookResult = <
	Hook extends (...args: never[]) => StubbedResult,
>(
	partial: Record<string, StubbedResult>,
): ReturnType<Hook> => partial as ReturnType<Hook>;
