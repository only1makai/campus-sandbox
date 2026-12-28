/** Count of unread messages, or of whatever `label` says. Renders nothing at zero. */
export default function UnreadBadge({
  count,
  label = "unread",
  className = "",
}: {
  count: number;
  label?: string;
  className?: string;
}) {
  if (count < 1) return null;
  return (
    <span
      className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-ink bg-tomato px-1 text-[11px] font-bold leading-none text-white ${className}`}
    >
      {count > 99 ? "99+" : count}
      <span className="sr-only"> {label}</span>
    </span>
  );
}
