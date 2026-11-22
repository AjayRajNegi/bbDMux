import type { ZodType } from "zod";

/** Environment variables as seen by a service process. */
export type Env = Record<string, string | undefined>;

/** Thrown when the environment does not satisfy a config schema. */
export class ConfigError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ConfigError";
	}
}

/**
 * Parses `env` with `schema` and returns the typed result.
 *
 * All problems are reported together. Messages contain variable names and
 * validation reasons only, never the values, so secrets are not leaked.
 */
export function loadConfig<T>(schema: ZodType<T>, env: Env): T {
	const result = schema.safeParse(env);

	if (!result.success) {
		const details = result.error.issues.map((issue) => {
			const variable = issue.path.length > 0 ? issue.path.map(String).join(".") : "(root)";
			return `  ${variable}: ${issue.message}`;
		});

		throw new ConfigError(`Invalid environment configuration:\n${details.join("\n")}`);
	}

	return result.data;
}
