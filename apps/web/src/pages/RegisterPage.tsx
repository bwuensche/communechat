import { AuthLayout } from '../components/AuthLayout';
import { RegisterForm } from '../components/RegisterForm';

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
