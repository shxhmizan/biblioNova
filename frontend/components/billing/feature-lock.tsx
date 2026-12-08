import Link from "next/link";
import { LockKeyhole } from "lucide-react";

export function FeatureLock({ title }: { title: string }) {
  return <div className="surface-raised rounded-xl border border-primary/20 p-5">
    <p className="flex items-center gap-2 text-sm font-medium"><LockKeyhole aria-hidden="true" className="size-4 text-primary" />{title}</p>
    <p className="mt-2 text-sm text-muted-foreground">Included with Researcher and Lab. Get a plan or redeem a voucher to unlock it.</p>
    <Link href="/settings?plan=researcher#billing" className="mt-4 inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Get Researcher</Link>
  </div>;
}
