import { DEFAULT_MAX_DURATION_SECONDS } from "@bbdmux/shared";
import { commonEnvShape, loadConfig } from "@bbdmux/shared/node";
import { z } from "zod";

const envSchema = z.object({
	...commonEnvShape,
	SQS_QUEUE_URL: z.url(),
	RAW_BUCKET: z.string().min(1),
	// The delivery store (R2) is separate from the raw store: its own endpoint, region and
	// API token, because R2 does not use IAM.
	DELIVERY_BUCKET: z.string().min(1),
	DELIVERY_ENDPOINT: z.url(),
	DELIVERY_REGION: z.string().min(1).default("auto"),
	DELIVERY_ACCESS_KEY_ID: z.string().min(1),
	DELIVERY_SECRET_ACCESS_KEY: z.string().min(1),
	WORK_DIR: z.string().min(1).default("/tmp/bbdmux"),
	MAX_DURATION_SECONDS: z.coerce.number().int().positive().default(DEFAULT_MAX_DURATION_SECONDS),
});

export type WorkerConfig = z.infer<typeof envSchema>;

export const config: Readonly<WorkerConfig> = Object.freeze(loadConfig(envSchema, process.env));
