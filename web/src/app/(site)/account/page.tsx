"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/feedback";
import { TextField } from "@/components/ui/form";
import { Card, PageHeader } from "@/components/ui/layout";
import { useApi, useSession } from "@/lib/api/client";
import { useAction } from "@/lib/use-action";
import { PageTitle } from "@/components/ui/page-title";

export default function AccountPage() {
  const t = useTranslations("account");
  const tc = useTranslations("common");
  const ta = useTranslations("auth");
  const api = useApi();
  const router = useRouter();
  const { user, reload } = useSession();

  const [profile, setProfile] = useState({ fullName: user?.fullName ?? "", phone: user?.phone ?? "" });
  const [profileSaved, setProfileSaved] = useState(false);
  const saveProfile = useAction(async () => {
    await api.me.updateProfile({ fullName: profile.fullName, phone: profile.phone.trim() || null });
    await reload();
  });

  const [verificationSent, setVerificationSent] = useState(false);
  const resend = useAction(() => api.auth.resendVerificationEmail());

  const [passwords, setPasswords] = useState({ currentPassword: "", newPassword: "" });
  const [passwordChanged, setPasswordChanged] = useState(false);
  const changePassword = useAction(() => api.auth.changePassword(passwords));

  const [emailChange, setEmailChange] = useState({ newEmail: "", password: "" });
  const [emailSent, setEmailSent] = useState(false);
  const requestEmail = useAction(() => api.auth.requestEmailChange(emailChange));

  const everywhere = useAction(() => api.auth.logoutEverywhere());
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const deleteAccount = useAction(() => api.me.deleteAccount(deletePassword));

  if (!user) return null;
  return (
    <div className="space-y-6">
      <PageTitle title={t("title")} />
      <PageHeader title={t("title")} description={user.email} />
      {!user.emailVerified && (
        <Alert tone="warning" title={t("unverifiedTitle")}>
          <p>{t("unverified")}</p>
          {verificationSent ? (
            <p className="mt-2 font-medium">{t("verificationSent")}</p>
          ) : (
            <Button className="mt-3" size="sm" variant="secondary" loading={resend.pending} onClick={async () => setVerificationSent((await resend.run()).ok)}>
              {t("resend")}
            </Button>
          )}
          {resend.error && <p className="mt-2">{resend.error}</p>}
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={t("profile")}>
          <form
            className="space-y-4"
            onSubmit={async (event) => {
              event.preventDefault();
              setProfileSaved((await saveProfile.run()).ok);
            }}
          >
            {saveProfile.error && <Alert tone="error">{saveProfile.error}</Alert>}
            {profileSaved && <Alert tone="success">{tc("saved")}</Alert>}
            <TextField label={ta("fullName")} required value={profile.fullName} onChange={(e) => setProfile({ ...profile, fullName: e.target.value })} error={saveProfile.fields.fullName} />
            <TextField label={ta("phone")} type="tel" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} error={saveProfile.fields.phone} />
            <Button type="submit" loading={saveProfile.pending}>{tc("save")}</Button>
          </form>
        </Card>

        <Card title={t("password")}>
          <form
            className="space-y-4"
            onSubmit={async (event) => {
              event.preventDefault();
              if ((await changePassword.run()).ok) {
                setPasswordChanged(true);
                setPasswords({ currentPassword: "", newPassword: "" });
              }
            }}
          >
            {changePassword.error && <Alert tone="error">{changePassword.error}</Alert>}
            {passwordChanged && <Alert tone="success">{t("passwordChanged")}</Alert>}
            <TextField label={t("currentPassword")} type="password" autoComplete="current-password" required value={passwords.currentPassword} onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })} />
            <TextField label={ta("newPassword")} type="password" autoComplete="new-password" minLength={10} required hint={ta("passwordHint")} value={passwords.newPassword} onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })} error={changePassword.fields.newPassword} />
            <Button type="submit" loading={changePassword.pending}>{t("changePassword")}</Button>
          </form>
        </Card>

        <Card title={t("email")}>
          {emailSent ? (
            <Alert tone="success">{t("emailSent", { email: emailChange.newEmail })}</Alert>
          ) : (
            <form
              className="space-y-4"
              onSubmit={async (event) => {
                event.preventDefault();
                setEmailSent((await requestEmail.run()).ok);
              }}
            >
              {requestEmail.error && <Alert tone="error">{requestEmail.error}</Alert>}
              <TextField label={t("newEmail")} type="email" required value={emailChange.newEmail} onChange={(e) => setEmailChange({ ...emailChange, newEmail: e.target.value })} error={requestEmail.fields.newEmail} />
              <TextField label={t("currentPassword")} type="password" autoComplete="current-password" required value={emailChange.password} onChange={(e) => setEmailChange({ ...emailChange, password: e.target.value })} />
              <Button type="submit" loading={requestEmail.pending}>{t("changeEmail")}</Button>
            </form>
          )}
        </Card>

        <Card title={t("security")}>
          <div className="space-y-4 text-sm">
            <p className="text-slate-600">{t("everywhereHint")}</p>
            {everywhere.error && <Alert tone="error">{everywhere.error}</Alert>}
            <Button
              variant="secondary"
              loading={everywhere.pending}
              onClick={async () => {
                if ((await everywhere.run()).ok) router.push("/login");
              }}
            >
              {t("everywhere")}
            </Button>
            <div className="border-t border-slate-100 pt-4">
              <p className="text-slate-600">{t("deleteHint")}</p>
              <Button className="mt-3" variant="danger" onClick={() => setDeleteOpen(true)}>
                {t("delete")}
              </Button>
            </div>
          </div>
        </Card>
      </div>

      <Dialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title={t("deleteTitle")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteOpen(false)}>{tc("cancel")}</Button>
            <Button
              variant="danger"
              loading={deleteAccount.pending}
              disabled={!deletePassword}
              onClick={async () => {
                if ((await deleteAccount.run()).ok) router.push("/");
              }}
            >
              {t("deleteConfirm")}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">{t("deleteWarning")}</p>
          {deleteAccount.error && <Alert tone="error">{deleteAccount.error}</Alert>}
          <TextField label={t("currentPassword")} type="password" autoComplete="current-password" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} />
        </div>
      </Dialog>
    </div>
  );
}
