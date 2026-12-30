import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Copies text. Hidden where the browser has no clipboard access (plain http on another machine): the text can still be selected. */
export function CopyButton({ value, className }: { value: string; className?: string }) {
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  if (!navigator.clipboard) return null;
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      className={cn("text-muted-foreground", className)}
      aria-label={copied ? t("docs.copied") : t("docs.copy", { text: value.split("\n")[0]! })}
      onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true), () => undefined)}
    >
      {copied ? <Check /> : <Copy />}
    </Button>
  );
}
