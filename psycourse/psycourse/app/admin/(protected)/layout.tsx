import type { ReactNode } from "react";
import { forbidden, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";

export const instant = false;

export default async function ProtectedAdminLayout({ children }: Readonly<{ children: ReactNode }>) {
  const user = await getCurrentUser();
  if (!user) redirect("/admin");
  if (user.role !== "ADMIN") forbidden();

  return children;
}
