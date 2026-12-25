import { describe, expect, it } from "vitest";
import { oneAtATime } from "./one-at-a-time";

/** A promise the test resolves by hand, to control when a task finishes. */
function gate() {
	let open = () => {};
	const opened = new Promise<void>((resolve) => {
		open = resolve;
	});
	return { opened, open };
}

describe("oneAtATime", () => {
	it("runs tasks with the same key in turn, even after a failure", async () => {
		const run = oneAtATime();
		const events: string[] = [];
		const first = gate();

		const a = run("video-1", async () => {
			events.push("a start");
			await first.opened;
			events.push("a end");
			throw new Error("a failed");
		});
		const b = run("video-1", async () => {
			events.push("b start");
			return "b";
		});
		await Promise.resolve();
		expect(events).toEqual(["a start"]);

		first.open();
		await expect(a).rejects.toThrow("a failed");
		await expect(b).resolves.toBe("b");
		expect(events).toEqual(["a start", "a end", "b start"]);
	});

	it("runs different keys in parallel", async () => {
		const run = oneAtATime();
		const first = gate();

		const a = run("video-1", () => first.opened.then(() => "a"));
		const b = run("video-2", () => Promise.resolve("b"));

		await expect(b).resolves.toBe("b");
		first.open();
		await expect(a).resolves.toBe("a");
	});
});
