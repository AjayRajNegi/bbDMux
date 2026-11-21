"use client";

import { Button } from "@repo/ui/components/ui/button";

export default function page() {
	return (
		<div>
			<Button onClick={() => console.log("Click")}>Hello</Button>
		</div>
	);
}
