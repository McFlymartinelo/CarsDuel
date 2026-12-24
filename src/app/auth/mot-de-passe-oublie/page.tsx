import { AuthScene } from "@/components/auth/AuthScene";
import { ResetPasswordPanel } from "@/components/auth/ResetPasswordPanel";
import { requestPasswordReset, resetPassword } from "../actions";

export const metadata = { title: "Mot de passe oublié — CarsDuel" };
export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
  return (
    <AuthScene>
      <ResetPasswordPanel requestReset={requestPasswordReset} resetPassword={resetPassword} />
    </AuthScene>
  );
}
