import { redirect } from "next/navigation";
import NewPasswordForm from "@/components/NewPasswordForm";
import { getCurrentUser } from "@/lib/identity";

export default async function ResetPasswordPage() {
  // The emailed link signs them in first (auth/reset).
  const user = await getCurrentUser();
  if (!user) redirect("/login?error=reset");

  return (
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <NewPasswordForm email={user.email} />
    </main>
  );
}
