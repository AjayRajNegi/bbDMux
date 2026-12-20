import { commonEnvShape, loadConfig } from "@bbdmux/shared/node";
import { z } from "zod";

// `.env` files write unset optional values as `NAME=`; treat that as absent.
const optionalString = z.preprocess(
	(value) => (value === "" ? undefined : value),
	z.string().min(1).optional(),
);

const envSchema = z.object({
	...commonEnvShape,
	PORT: z.coerce.number().int().min(1).max(65535).default(3000),
	RAW_BUCKET: z.string().min(1),
	CORS_ALLOWED_ORIGINS: z
		.string()
		.transform((value) =>
			value
				.split(",")
				.map((origin) => origin.trim())
				.filter((origin) => origin !== ""),
		)
		.pipe(z.array(z.url()).min(1, "At least one origin is required")),
	CDN_BASE_URL: z.url(),
	// Optional until Module 3 decides how auth works locally.
	COGNITO_USER_POOL_ID: optionalString,
	COGNITO_CLIENT_ID: optionalString,
});

export type ApiConfig = z.infer<typeof envSchema>;

export const config: Readonly<ApiConfig> = Object.freeze(loadConfig(envSchema, process.env));
