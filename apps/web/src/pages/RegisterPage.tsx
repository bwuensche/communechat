import { AuthLayout, RegisterForm } from "../components/auth";

export function RegisterPage() {
  return (
    <AuthLayout
      title="Create an account"
      subtitle="Join Commune and connect with your community"
    >
      <RegisterForm />
    </AuthLayout>
  );
}
