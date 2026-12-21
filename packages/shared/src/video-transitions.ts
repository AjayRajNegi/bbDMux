import type { VideoStatus } from "./video-status";

/**
 * The video state machine (TDD §7): for each target status, the statuses it may be entered
 * from. Typed as a full `Record`, so adding a status to `VideoStatus` fails `typecheck`
 * until it has a row here. This is the only list of allowed transitions; the database
 * updates in `@bbdmux/db` read their `WHERE status IN (...)` from it.
 */
const ALLOWED_FROM: Readonly<Record<VideoStatus, readonly VideoStatus[]>> = {
	// Rows are created as PENDING_UPLOAD; nothing ever moves back to it.
	PENDING_UPLOAD: [],
	// PROCESSING → PROCESSING lets a message redelivered after a worker crash start over.
	PROCESSING: ["PENDING_UPLOAD", "PROCESSING"],
	// READY and FAILED are terminal: neither appears in any list.
	READY: ["PROCESSING"],
	FAILED: ["PROCESSING"],
};

/** The statuses a video may be in for a move to `to` to succeed. */
export function allowedFrom(to: VideoStatus): readonly VideoStatus[] {
	return ALLOWED_FROM[to];
}

export function canTransition(from: VideoStatus, to: VideoStatus): boolean {
	return ALLOWED_FROM[to].includes(from);
}
