"use client";

import { BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export function WorkspaceMenu() {
  return <div className="flex shrink-0 justify-end px-5 py-3 md:px-8">
    <Dialog>
      <DialogTrigger render={<Button variant="ghost" size="sm" className="gap-2 rounded-full text-muted-foreground"><BookOpen className="size-4" />Quick start</Button>} />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Quick start</DialogTitle>
          <DialogDescription>From your literature corpus to a research report in three steps.</DialogDescription>
        </DialogHeader>
        <ol className="list-decimal space-y-4 pl-5 text-sm leading-6 text-muted-foreground">
          <li><strong className="font-medium text-foreground">Build your dataset.</strong> Upload a BibTeX file or search OpenAlex and arXiv for papers.</li>
          <li><strong className="font-medium text-foreground">Set your research goal.</strong> Write your own question or ask AI for suggestions based on your papers.</li>
          <li><strong className="font-medium text-foreground">Run analysis.</strong> Explore trends, themes, potential gaps, and future research, then review and export your report.</li>
        </ol>
      </DialogContent>
    </Dialog>
  </div>;
}
