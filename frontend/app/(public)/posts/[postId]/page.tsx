import type { Metadata } from "next";
import { PostThread } from "@/components/posts/post-thread";

export const metadata: Metadata = { title: "Post" };

type PostPageProps = {
  params: Promise<{ postId: string }>;
};

export default async function PostPage({ params }: PostPageProps) {
  const { postId } = await params;

  return <PostThread key={postId} postId={postId} />;
}
