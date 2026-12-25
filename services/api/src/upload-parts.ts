import { type ApiErrorDetail, planParts } from "@bbdmux/shared";
import type { UploadedPart } from "./storage/raw-uploads";

export type PartsCheck =
	| { kind: "complete"; parts: UploadedPart[] }
	| { kind: "incomplete"; problems: ApiErrorDetail[] };

/**
 * Compares what S3 holds with the layout `POST /v1/videos` presigned for `sizeBytes`.
 * S3 is the source of truth, not the client (TDD §6). Every planned part must be there at
 * exactly its planned size, and nothing else. The parts come back in part-number order,
 * as `CompleteMultipartUpload` requires.
 */
export function checkUploadedParts(
	sizeBytes: number,
	uploaded: readonly UploadedPart[],
): PartsCheck {
	const planned = planParts(sizeBytes);
	const byNumber = new Map(uploaded.map((part) => [part.partNumber, part]));
	const problems: ApiErrorDetail[] = [];
	const parts: UploadedPart[] = [];

	for (const plan of planned) {
		const part = byNumber.get(plan.partNumber);
		const path = `parts.${plan.partNumber}`;
		if (part === undefined) {
			problems.push({ path, message: `Part ${plan.partNumber} has not been uploaded` });
		} else if (part.sizeBytes !== plan.sizeBytes) {
			problems.push({
				path,
				message: `Part ${plan.partNumber} is ${part.sizeBytes} bytes, expected ${plan.sizeBytes}`,
			});
		} else {
			parts.push(part);
		}
	}
	for (const part of uploaded) {
		if (part.partNumber > planned.length) {
			problems.push({
				path: `parts.${part.partNumber}`,
				message: `Part ${part.partNumber} was not expected`,
			});
		}
	}

	return problems.length === 0 ? { kind: "complete", parts } : { kind: "incomplete", problems };
}
