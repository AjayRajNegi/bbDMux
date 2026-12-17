import { z } from "zod";

/** Variables every service reads. Services spread this into their own schema. */
export const commonEnvShape = {
	NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
	LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
	// Required, not defaulted: a silent fallback region would point a service at the wrong
	// buckets and queues. ECS sets it automatically; locally it comes from `.env`.
	AWS_REGION: z.string().min(1),
	// Not `z.url()`: libpq also accepts keyword strings such as `host=... dbname=...`.
	DATABASE_URL: z.string().min(1),
};

/**
 * Parses `env` with `schema` and returns the typed result, or throws one error
 * listing every invalid variable.
 *
 * Messages name the variable and the reason, never the value, so secrets are
 * not leaked into logs.
 */
export function loadConfig<T>(schema: z.ZodType<T>, env: Record<string, string | undefined>): T {
	const result = schema.safeParse(env);
	if (result.success) {
		return result.data;
	}

	const details = result.error.issues.map((issue) => {
		const variable = issue.path.length > 0 ? issue.path.map(String).join(".") : "(root)";
		return `  ${variable}: ${issue.message}`;
	});
	throw new Error(`Invalid environment configuration:\n${details.join("\n")}`);
}
