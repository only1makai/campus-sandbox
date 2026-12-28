"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * Sign-in link that remembers the page it was tapped on. The login page
 * validates the path, so anywhere off the allowlist still lands on "/".
 */
export default function SignInLink({ className }: { className?: string }) {
  const pathname = usePathname();
  return (
    <Link href={`/login?next=${encodeURIComponent(pathname)}`} className={className}>
      Sign in
    </Link>
  );
}
