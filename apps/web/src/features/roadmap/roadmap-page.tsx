import { CheckCircle2, Circle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useT, type TKey } from "@/lib/i18n";

interface Phase {
  n: number;
  title: TKey;
  summary: TKey;
  done: boolean;
  items: TKey[];
}

// Keep in sync with docs/ROADMAP.md (the detailed version).
const PHASES: Phase[] = [
  {
    n: 1,
    title: "roadmap.p1.title",
    summary: "roadmap.p1.summary",
    done: true,
    items: [
      "roadmap.p1.i1",
      "roadmap.p1.i2",
      "roadmap.p1.i3",
      "roadmap.p1.i4",
      "roadmap.p1.i5",
      "roadmap.p1.i6",
      "roadmap.p1.i7",
      "roadmap.p1.i8",
    ],
  },
  {
    n: 2,
    title: "roadmap.p2.title",
    summary: "roadmap.p2.summary",
    done: true,
    items: [
      "roadmap.p2.i1",
      "roadmap.p2.i2",
      "roadmap.p2.i3",
      "roadmap.p2.i4",
      "roadmap.p2.i5",
      "roadmap.p2.i6",
      "roadmap.p2.i7",
      "roadmap.p2.i8",
      "roadmap.p2.i9",
    ],
  },
  {
    n: 3,
    title: "roadmap.p3.title",
    summary: "roadmap.p3.summary",
    done: true,
    items: [
      "roadmap.p3.i1",
      "roadmap.p3.i2",
      "roadmap.p3.i3",
      "roadmap.p3.i4",
      "roadmap.p3.i5",
      "roadmap.p3.i6",
      "roadmap.p3.i7",
      "roadmap.p3.i8",
    ],
  },
  {
    n: 4,
    title: "roadmap.p4.title",
    summary: "roadmap.p4.summary",
    done: true,
    items: [
      "roadmap.p4.i1",
      "roadmap.p4.i2",
      "roadmap.p4.i3",
      "roadmap.p4.i4",
    ],
  },
  {
    n: 5,
    title: "lanx.roadmap.title",
    summary: "lanx.roadmap.summary",
    done: true,
    items: ["lanx.roadmap.i1", "lanx.roadmap.i2", "lanx.roadmap.i3", "lanx.roadmap.i4", "lanx.roadmap.i5", "lanx.roadmap.i6", "lanx.roadmap.i7"],
  },
  {
    n: 6,
    title: "roadmap.p6.title",
    summary: "roadmap.p6.summary",
    done: true,
    items: ["roadmap.p6.i1", "roadmap.p6.i2", "roadmap.p6.i3", "roadmap.p6.i4", "roadmap.p6.i5", "roadmap.p6.i6", "roadmap.p6.i7", "roadmap.p6.i8", "roadmap.p6.i9"],
  },
];

export function RoadmapPage() {
  const { t } = useT();
  return (
    <div className="mx-auto grid max-w-4xl gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("nav.roadmap")}</h1>
        <p className="text-sm text-muted-foreground">{t("roadmap.subtitle")}</p>
      </div>
      {PHASES.map((p) => (
        <Card key={p.n} className={cn(!p.done && "border-dashed")}>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Badge variant={p.done ? "default" : "outline"}>{t("roadmap.phase", { n: p.n })}</Badge>
              <CardTitle>{t(p.title)}</CardTitle>
              {p.done && <span className="text-xs text-emerald-500">{t("roadmap.available")}</span>}
            </div>
            <CardDescription>{t(p.summary)}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2">
              {p.items.map((i) => (
                <li key={i} className="flex gap-2 text-sm">
                  {p.done ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                  <span className={cn(!p.done && "text-muted-foreground")}>{t(i)}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
