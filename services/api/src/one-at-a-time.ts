/**
 * Runs tasks with the same key one after another, in arrival order; different keys run in
 * parallel. In-process only: correct while the API runs as one task, like the rate limits.
 */
export function oneAtATime() {
	const tails = new Map<string, Promise<unknown>>();

	return async function run<T>(key: string, task: () => Promise<T>): Promise<T> {
		const previous = tails.get(key) ?? Promise.resolve();
		// Start after the previous task settles either way. Its result or error belongs to
		// its own caller, so it is neither awaited nor caught here.
		const current = previous.then(task, task);
		tails.set(key, current);
		try {
			return await current;
		} finally {
			// Forget the key once the queue is empty, so the map doesn't grow forever.
			if (tails.get(key) === current) tails.delete(key);
		}
	};
}
