import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Morrow Admin",
  description: "Private account and KYC review workspace.",
};

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return <div className="admin-site">{children}</div>;
}
