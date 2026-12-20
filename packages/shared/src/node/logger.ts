import { type LevelWithSilent, type Logger, pino } from "pino";

/**
 * JSON logger shared by every service, so log fields are the same everywhere.
 * Credentials in request headers are redacted before anything is written.
 */
export function createLogger(service: string, level: LevelWithSilent): Logger {
	return pino({
		name: service,
		level,
		redact: ["req.headers.authorization", "req.headers.cookie"],
	});
}

export type { Logger };
