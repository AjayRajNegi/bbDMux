import { type DestinationStream, type LevelWithSilent, type Logger, pino } from "pino";

/**
 * JSON logger shared by every service, so log fields are the same everywhere.
 * Credentials in request headers are redacted before anything is written.
 *
 * `destination` defaults to stdout; tests pass one to capture what would be written.
 */
export function createLogger(
	service: string,
	level: LevelWithSilent,
	destination?: DestinationStream,
): Logger {
	return pino(
		{
			name: service,
			level,
			redact: ["req.headers.authorization", "req.headers.cookie"],
		},
		destination,
	);
}

export type { Logger };
