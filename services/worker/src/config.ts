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

	SQS_QUEUE_URL: z.string().url(),
	RAW_BUCKET: z.string().min(1),
	DELIVERY_BUCKET: z.string().min(1),
	DELIVERY_ENDPOINT: z.string().url(),
	DELIVERY_REGION: z.string().min(1).default("auto"),
	DELIVERY_ACCESS_KEY_ID: z.string().min(1),
	DELIVERY_SECRET_ACCESS_KEY: z.string().min(1),
	WORK_DIR: z.string().min(1).default("/tmp/bbdmux"),
	MAX_DURATION_SECONDS: z.coerce.number().int().positive().default(300),
});

export type WorkerConfig = z.infer<typeof envSchema>;

/** Validated worker configuration, read once at startup. */
export const config: Readonly<WorkerConfig> = Object.freeze(loadConfig(envSchema, process.env));
