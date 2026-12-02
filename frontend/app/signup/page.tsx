import { AuthPage } from "@/components/auth/auth-page";
import { safeNext } from "@/lib/auth-navigation";

export default async function Signup({ searchParams }: {
  searchParams: Promise<{ next?: string }>;
}) {
  return <AuthPage mode="signup" next={safeNext((await searchParams).next)} />;
}
