import BetaBoard from "@/components/BetaBoard";
import { fetchApps, fetchJoinedPostIds, fetchUpvotedPostIds } from "@/lib/queries";
import { getCurrentUser } from "@/lib/identity";

// Live board — always render from the database, never a build-time snapshot.
export const dynamic = "force-dynamic";

export default async function BetaPage() {
  const [apps, user] = await Promise.all([fetchApps(), getCurrentUser()]);
  const [joinedIds, upvotedIds] = user
    ? await Promise.all([fetchJoinedPostIds(user.id), fetchUpvotedPostIds(user.id)])
    : [[], []];
  return (
    <BetaBoard
      apps={apps}
      isAuthed={user !== null}
      currentUserId={user?.id}
      joinedIds={joinedIds}
      upvotedIds={upvotedIds}
    />
  );
}
