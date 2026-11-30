"use client";

import { useCallback } from "react";
import { FeedPanel, PostNotice } from "@/components/posts/feed-panel";
import { useFeed } from "@/components/posts/use-feed";
import { usePostActions } from "@/components/posts/use-post-actions";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { listUserPosts } from "@/lib/posts";

type ProfilePostsProps = {
  username: string;
  displayName: string;
};

/** Replies included: the backend has one list of an account's posts. */
export function ProfilePosts({ username, displayName }: ProfilePostsProps) {
  const loadPosts = useCallback(
    (cursor?: string | null) => listUserPosts(username, { cursor }),
    [username],
  );
  const posts = useFeed(loadPosts, true);
  const { handlers, notice } = usePostActions([posts]);

  return (
    <>
      <PostNotice notice={notice} />
      <Card as="section" aria-label="Posts" className="py-1">
        <FeedPanel
          feed={posts}
          handlers={handlers}
          empty={
            <EmptyState
              title="No posts yet"
              description={`When ${displayName} posts, it will show up here.`}
            />
          }
        />
      </Card>
    </>
  );
}
