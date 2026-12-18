import { Suspense } from "react";
import { WatchPlaceholder } from "./watch-placeholder";

/**
 * `/watch?v=<id>`. The ID comes from the query string because a static export cannot
 * build a `/watch/[id]` page for IDs that do not exist yet.
 */
export default function WatchPage() {
	return (
		<main className="mx-auto flex max-w-2xl flex-col gap-4 p-8">
			<h1 className="text-2xl font-semibold">Watch</h1>
			{/* `useSearchParams` only works in the browser, so the build needs this boundary. */}
			<Suspense fallback={<p>Loading…</p>}>
				<WatchPlaceholder />
			</Suspense>
		</main>
	);
}
