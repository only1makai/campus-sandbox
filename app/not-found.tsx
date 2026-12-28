import { connection } from "next/server";
import NotFoundCard from "@/components/NotFoundCard";

export default async function NotFound() {
  // Built ahead of time, this page couldn't carry the per-request script nonce
  // that middleware.ts asks for.
  await connection();
  return <NotFoundCard />;
}
