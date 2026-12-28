import Header from "@/components/Header";
import Sidebar from "@/components/Sidebar";
import MobileNav from "@/components/MobileNav";
import UnreadProvider from "@/components/UnreadProvider";
import { getCurrentUser } from "@/lib/identity";

/**
 * App chrome (Header + Sidebar) for every signed-in surface. Lives in the
 * (app) route group so the (marketing) landing can render chrome-free at the
 * same "/" URL (middleware rewrites logged-out "/" → "/landing").
 */
export default async function AppLayout({
  children,
  modal,
}: Readonly<{ children: React.ReactNode; modal: React.ReactNode }>) {
  const user = await getCurrentUser();
  const youHref = user?.profile ? `/u/${user.profile.handle}` : "/login";

  return (
    <UnreadProvider enabled={user !== null}>
      <Header user={user} />
      <div className="flex min-h-0 flex-1">
        <Sidebar user={user} />
        <div className="flex min-w-0 flex-1 flex-col pb-16 md:pb-0">{children}</div>
      </div>
      <MobileNav youHref={youHref} />
      {/* intercepted listing-detail overlay (empty via @modal/default.tsx otherwise) */}
      {modal}
    </UnreadProvider>
  );
}
