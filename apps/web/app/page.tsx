import { MAX_UPLOAD_BYTES, MIB } from "@bbdmux/shared";
import Link from "next/link";

/** Feed placeholder. The real feed arrives in Module 8. */
export default function HomePage() {
	return (
		<main className="mx-auto flex max-w-2xl flex-col gap-4 p-8">
			<h1 className="text-2xl font-semibold">bbDMux</h1>
			<p className="text-muted-foreground">The feed of ready videos will appear here.</p>
			<p>Uploads are limited to {MAX_UPLOAD_BYTES / MIB} MiB.</p>
			<Link
				className="underline underline-offset-4"
				href="/watch?v=0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"
			>
				Open an example watch page
			</Link>
		</main>
	);
}
