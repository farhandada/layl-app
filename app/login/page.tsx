import LoginForm from "@/components/login-form";
import Mark from "@/components/mark";

export const metadata = { title: "Sign in · Layl" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;

  // Only allow same-site redirects, so a crafted ?next= can't bounce elsewhere.
  const target = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent/10">
            <Mark className="h-8 w-8 text-accent" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Layl</h1>
          <p className="mt-1 text-sm text-muted">Enter your password to continue</p>
        </div>
        <LoginForm next={target} initialError={error ? "Incorrect password" : null} />
      </div>
    </main>
  );
}
