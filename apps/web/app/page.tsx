"use client";

import { MAX_UPLOAD_BYTES, MIB } from "@bbdmux/shared";
import { Button } from "@bbdmux/ui/components/ui/button";
import { config } from "@/src/config";

export default function Page() {
	return (
		<div>
			<Button onClick={() => console.log("Click")}>Hello</Button>
			<p>Upload limit: {MAX_UPLOAD_BYTES / MIB} MiB</p>
			<p>API: {config.apiBaseUrl}</p>
			<p>CDN: {config.cdnBaseUrl}</p>
		</div>
	);
}
