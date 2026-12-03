import { redirect } from "next/navigation";
import AdminLayoutWrapper from "@/components/admin/AdminLayoutWrapper";
import { getAuthenticatedUser } from "@/lib/auth-server";
import { isAdmin } from "@/lib/roles";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");
  if (!isAdmin(user)) redirect("/");

  return <AdminLayoutWrapper adminEmail={user.email ?? "Admin"}>{children}</AdminLayoutWrapper>;
}
