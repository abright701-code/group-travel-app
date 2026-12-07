"use client";
import { ComingSoon } from "@/components/coming.tsx";

export default function IdeasPage() {
  return <ComingSoon tab="ideas" title="Ideas" blurb="The wishlist, voting and Explore drafts come next."
    bullets={["Add ideas with no date, including restaurants for meals out", "Vote and comment, sorted by votes", "Suggest something for a specific day", "Build a draft itinerary in Explore and send it to the group"]} />;
}
