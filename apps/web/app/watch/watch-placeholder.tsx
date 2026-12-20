"use client";

import { hlsMasterKey, isVideoId } from "@bbdmux/shared";
import { useSearchParams } from "next/navigation";
import { config } from "@/src/config";

type VideoParam =
	| { kind: "missing" }
	| { kind: "invalid"; value: string }
	| { kind: "valid"; videoId: string };

function parseVideoParam(value: string | null): VideoParam {
	if (value === null || value === "") {
		return { kind: "missing" };
	}
	return isVideoId(value) ? { kind: "valid", videoId: value } : { kind: "invalid", value };
}

/** Shows which video was requested. The hls.js player replaces this in Module 8. */
export function WatchPlaceholder() {
	const param = parseVideoParam(useSearchParams().get("v"));

	switch (param.kind) {
		case "missing":
			return (
				<p>
					No video selected. Add <code>?v=&lt;video id&gt;</code> to the URL.
				</p>
			);
		case "invalid":
			return <p>“{param.value}” is not a valid video ID.</p>;
		case "valid":
			return (
				<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 break-all">
					<dt className="font-medium">Video</dt>
					<dd>{param.videoId}</dd>
					<dt className="font-medium">Playlist</dt>
					<dd>{`${config.cdnBaseUrl}/${hlsMasterKey(param.videoId)}`}</dd>
				</dl>
			);
	}
}
