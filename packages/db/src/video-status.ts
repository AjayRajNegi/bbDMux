import type { VideoStatus } from "@bbdmux/shared";
import type { VideoStatus as PrismaVideoStatus } from "./generated/prisma/enums";

/** `true` only when `A` and `B` have exactly the same members. */
type SameMembers<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

// Fails `typecheck` when the database enum (Prisma) and the shared union used by the API,
// worker and web app stop matching, in either direction.
true satisfies SameMembers<PrismaVideoStatus, VideoStatus>;
