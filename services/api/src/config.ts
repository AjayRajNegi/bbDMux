import { loadConfig } from "@bbdmux/shared/node";
import { z } from "zod";

const envSchema = z.object({
	NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
	LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
	AWS_REGION: z.string().min(1).default("us-east-1"),
	AWS_ENDPOINT_URL: z.preprocess(
		(value) => (value === "" ? undefined : value),
		z.string().url().optional(),
	),
	DATABASE_URL: z.string().min(1),

	PORT: z.coerce.number().int().min(1).max(65535).default(3000),
	RAW_BUCKET: z.string().min(1),
	CORS_ALLOWED_ORIGINS: z
		.string()
		.min(1)
		.transform((value) =>
			value
				.split(",")
				.map((origin) => origin.trim())
				.filter(Boolean),
		)
		.refine((origins) => origins.length > 0, "At least one origin is required"),
	CDN_BASE_URL: z.string().url(),
	COGNITO_USER_POOL_ID: z.preprocess(
		(value) => (value === "" ? undefined : value),
		z.string().min(1).optional(),
	),
	COGNITO_CLIENT_ID: z.preprocess(
		(value) => (value === "" ? undefined : value),
		z.string().min(1).optional(),
	),
});

export type ApiConfig = z.infer<typeof envSchema>;

export const config: Readonly<ApiConfig> = Object.freeze(loadConfig(envSchema, process.env));
