"use client";

import { BillingPanel } from "@/components/billing/billing-panel";
import { useState } from "react";
import { Camera, UserRound } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { Topbar } from "@/components/layout/topbar";
import { PageHeading } from "@/components/page-heading";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getSupabase } from "@/lib/supabase";
import { communityRequest } from "@/lib/community";

export default function SettingsPage() {
  const { user, ready, openSignIn, profilePhoto, refreshProfilePhoto } = useAuth();
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const currentName = typeof user?.user_metadata?.full_name === "string" ? user.user_metadata.full_name : "";

  async function updatePhoto(file?: File) {
    if (busy) return;
    setError(""); setMessage("");
    if (file && (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024)) {
      setError("Choose a JPEG, PNG or WebP photo smaller than 2 MB."); return;
    }
    setBusy(true);
    try {
      await communityRequest("/account/photo", file
        ? { method: "PUT", body: file, headers: { "Content-Type": file.type } }
        : { method: "DELETE" });
      refreshProfilePhoto();
      setMessage(file ? "Your profile photo has been updated." : "Your profile photo has been removed.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not update the photo."); }
    finally { setBusy(false); }
  }

  return <div className="min-h-svh">
    <Topbar breadcrumb={[{ label: "Settings" }]} />
    <main className="mx-auto max-w-2xl space-y-6 px-4 py-10 md:px-6">
      <PageHeading title={<>Your <em>profile</em></>} description="Manage the name and photo used in your BiblioNova account." />
      <BillingPanel />
      {!ready ? <p role="status">Loading your account…</p> : !user ? <div className="surface-raised rounded-2xl p-6"><p className="mb-4 text-sm text-muted-foreground">Sign in to manage your profile.</p><Button onClick={() => openSignIn()}>Sign in</Button></div> : <>
        <section aria-labelledby="photo-heading" className="surface-raised rounded-2xl p-6">
          <h2 id="photo-heading" className="text-base font-semibold">Profile photo</h2>
          <div className="mt-5 flex flex-wrap items-center gap-5">
            <Avatar className="size-20">
              {profilePhoto && <AvatarImage src={profilePhoto} alt="Your profile photo" />}
              <AvatarFallback><UserRound aria-hidden="true" className="size-8" /></AvatarFallback>
            </Avatar>
            <div className="space-y-3">
              <label className="flex items-center gap-2 text-sm font-medium" htmlFor="profile-photo"><Camera aria-hidden="true" className="size-4" />Upload a photo</label>
              <Input id="profile-photo" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} className="max-w-xs" onChange={e => { const file = e.target.files?.[0]; if (file) void updatePhoto(file); e.target.value = ""; }} />
              <p className="text-xs text-muted-foreground">JPEG, PNG or WebP · Up to 2 MB and 16 megapixels</p>
              {profilePhoto && <Button variant="ghost" disabled={busy} onClick={() => void updatePhoto()}>Remove photo</Button>}
            </div>
          </div>
        </section>
        <form className="surface-raised space-y-5 rounded-2xl p-6" onSubmit={async e => {
          e.preventDefault(); if (busy) return;
          const value = (name ?? currentName).trim();
          if (!value || value.length > 100) { setError("Enter a display name between 1 and 100 characters."); return; }
          setBusy(true); setError(""); setMessage("");
          try {
            const supabase = getSupabase(); if (!supabase) throw new Error("Sign-in is not configured.");
            const { error } = await supabase.auth.updateUser({ data: { full_name: value } });
            if (error) throw error;
            setName(value); setMessage("Your display name has been updated.");
          } catch (e) { setError(e instanceof Error ? e.message : "Could not update your name."); }
          finally { setBusy(false); }
        }}>
          <h2 className="text-base font-semibold">Personal details</h2>
          <div className="space-y-2"><label htmlFor="display-name" className="text-sm font-medium">Display name</label><Input id="display-name" autoComplete="name" required maxLength={100} value={name ?? currentName} onChange={e => setName(e.target.value)} disabled={busy} /></div>
          <div className="space-y-2"><label htmlFor="account-email" className="text-sm font-medium">Email address</label><Input id="account-email" value={user.email ?? ""} disabled /><p className="text-xs text-muted-foreground">The email address associated with your sign-in.</p></div>
          <Button disabled={busy} type="submit">{busy ? "Saving…" : "Save changes"}</Button>
        </form>
        {busy && <p role="status" className="text-sm text-muted-foreground">Updating your profile…</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {message && <p role="status" className="text-sm text-primary">{message}</p>}
      </>}
    </main>
  </div>;
}
