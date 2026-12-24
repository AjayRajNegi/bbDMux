// The Web Crypto global exists in Node 19+ and every browser, but this package compiles
// with neither the DOM nor the Node types, so declare the one method it uses.
declare const crypto: { getRandomValues<T extends Uint8Array>(array: T): T };

/**
 * A new video ID: a UUIDv7 (RFC 9562). The first 48 bits are the Unix time in milliseconds,
 * so IDs sort by creation time and new rows land at the end of the primary key index;
 * the remaining 74 bits (after the version and variant) are random. `now` is a parameter
 * only so tests can fix the clock.
 */
export function newVideoId(now: number = Date.now()): string {
	const bytes = crypto.getRandomValues(new Uint8Array(16));

	let timestamp = now;
	for (let index = 5; index >= 0; index--) {
		bytes[index] = timestamp % 256;
		timestamp = Math.floor(timestamp / 256);
	}
	// `?? 0` only satisfies noUncheckedIndexedAccess: indexes 6 and 8 always exist.
	bytes[6] = 0x70 | ((bytes[6] ?? 0) & 0x0f); // version 7
	bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f); // variant 10

	const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
