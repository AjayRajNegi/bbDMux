import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";

/**
 * Runs `fn` with a fresh directory under `workDir` and always deletes it afterwards,
 * even if `fn` throws, so a failed transcode cannot fill the task's ephemeral disk.
 */
export async function withTempDir<T>(
	workDir: string,
	prefix: string,
	fn: (dir: string) => Promise<T>,
): Promise<T> {
	await mkdir(workDir, { recursive: true });
	const dir = await mkdtemp(join(workDir, prefix));
	try {
		return await fn(dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}
