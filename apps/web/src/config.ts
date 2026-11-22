function requireUrl(name: string, value: string | undefined): string {
	if (!value) {
		throw new Error(`Missing required environment variable: ${name}`);
	}

	try {
		new URL(value);
	} catch {
		throw new Error(`Invalid URL in environment variable ${name}: ${value}`);
	}

	return value.replace(/\/+$/, "");
}

/**
 * Public runtime configuration.
 *
 * Next.js inlines `NEXT_PUBLIC_*` values at build time, so these must be
 * present when the static bundle is built.
 */
export const config = Object.freeze({
	apiBaseUrl: requireUrl("NEXT_PUBLIC_API_BASE_URL", process.env.NEXT_PUBLIC_API_BASE_URL),
	cdnBaseUrl: requireUrl("NEXT_PUBLIC_CDN_BASE_URL", process.env.NEXT_PUBLIC_CDN_BASE_URL),
});
