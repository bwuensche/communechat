import { useEffect } from "react";
import { Navigate } from "react-router-dom";
import { useShallow } from "zustand/react/shallow";
import { AuthLayout, RegisterForm } from "../components/auth";
import { useAuthStore } from "../stores/auth";

export function RegisterPage() {
  const { registrationEnabled, checkRegistrationStatus } = useAuthStore(
    useShallow((s) => ({
      registrationEnabled: s.registrationEnabled,
      checkRegistrationStatus: s.checkRegistrationStatus,
    })),
  );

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
