import { useEffect } from "react";
import { Navigate } from "react-router-dom";
import { AuthLayout, RegisterForm } from "../components/auth";
import { useAuthStore } from "../stores/auth";

export function RegisterPage() {
  const { registrationEnabled, checkRegistrationStatus } = useAuthStore();

  useEffect(() => {
    checkRegistrationStatus();
  }, [checkRegistrationStatus]);

  if (!registrationEnabled) {
    return <Navigate to="/login" replace />;
  }

  return (
    <AuthLayout
      title="Create an account"
      subtitle="Join Commune and connect with your community"
    >
      <RegisterForm />
    </AuthLayout>
  );
}
