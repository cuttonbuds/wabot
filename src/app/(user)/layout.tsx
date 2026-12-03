import { redirect } from "next/navigation";
import AppLayoutWrapper from "@/components/AppLayoutWrapper";
import InactiveAccount from "@/components/InactiveAccount";
import {
  checkUserAccess,
  getAuthenticatedUser,
  getUserProfile,
} from "@/lib/auth-server";

export default async function UserLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");

  const profile = await getUserProfile(user.id);
  const access = checkUserAccess(user, profile);

  if (access === "admin") redirect("/admin");
  if (access === "inactive") return <InactiveAccount />;

  const emailLocalPart = user.email ? user.email.split("@")[0] : "Bisnis";
  return (
    <AppLayoutWrapper businessName={profile?.businessName || emailLocalPart}>
      {children}
    </AppLayoutWrapper>
  );
}
