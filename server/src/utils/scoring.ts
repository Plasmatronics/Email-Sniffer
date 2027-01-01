const MAX_SCORE = 100;
const MIN_SCORE = 0;

export function clampScore(score: number): number {
	return Math.min(Math.max(score, MIN_SCORE), MAX_SCORE);
}

export function normalizeWeights<K extends string>(
	weights: Record<K, number>,
): Record<K, number> {
	const entries = Object.entries<number>(weights);
	if (entries.some(([, weight]) => !Number.isFinite(weight) || weight < 0))
		throw new Error("Weights must be finite and nonnegative");

	const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
	if (total === 1) return weights;

	if (total !== MAX_SCORE)
		throw new Error(`Weights do not add to a total of ${MAX_SCORE}`);

	return Object.fromEntries(
		entries.map(([key, weight]) => [key, weight / MAX_SCORE]),
	) as Record<K, number>;
}
