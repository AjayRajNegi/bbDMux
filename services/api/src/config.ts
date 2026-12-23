import { commonEnvShape, loadConfig } from "@bbdmux/shared/node";
import { z } from "zod";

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
	// `<region>_<id>`: the verifier derives the issuer and JWKS URL from it, so a typo here
	// would otherwise only surface as every token being rejected.
	COGNITO_USER_POOL_ID: z
		.string()
		.regex(/^[a-z]{2}(-[a-z]+)+-\d_[a-zA-Z0-9]+$/, "Must look like us-east-1_AbC123xyz"),
	COGNITO_CLIENT_ID: z.string().min(1),
});

export type ApiConfig = z.infer<typeof envSchema>;

export const config: Readonly<ApiConfig> = Object.freeze(loadConfig(envSchema, process.env));
