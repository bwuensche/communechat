import { AuthLayout, LoginForm } from "../components/auth";

export function LoginPage() {
  return (
    <AuthLayout title="Welcome back" subtitle="Log in to your account">
      <LoginForm />
    </AuthLayout>
  );
}
