"use client";

import { MAX_UPLOAD_BYTES, MIB } from "@bbdmux/shared";
import { Button } from "@bbdmux/ui/components/ui/button";

export default function Page() {
	return (
		<div>
			<Button onClick={() => console.log("Click")}>Hello</Button>
			<p>Upload limit: {MAX_UPLOAD_BYTES / MIB} MiB</p>
		</div>
	);
}
