import SoldPicker from "@/components/SoldPicker";

/** Owner-only, on a thrift card or listing page. */
export default function MarkSoldButton({ postId }: { postId: string }) {
  return (
    <div className="mt-2">
      <SoldPicker postId={postId} allowOther />
    </div>
  );
}
