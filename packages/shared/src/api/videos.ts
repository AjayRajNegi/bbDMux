import { z } from "zod";
import { isVideoId } from "../keys";

/** Path params of `/v1/videos/:id` routes. */
export const videoIdParamsSchema = z.object({
	id: z.string().refine(isVideoId, "Must be a video ID (UUID)"),
});

export type VideoIdParams = z.infer<typeof videoIdParamsSchema>;
