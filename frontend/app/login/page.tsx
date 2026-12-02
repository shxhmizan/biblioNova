import { AuthPage } from "@/components/auth/auth-page";
import { safeNext } from "@/lib/auth-navigation";

export default async function Login({ searchParams }: {
  searchParams: Promise<{ next?: string }>;
}) {
  return <AuthPage mode="login" next={safeNext((await searchParams).next)} />;
}
