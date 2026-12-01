import { RECORDED_LOOPS } from "@/lib/config";
import { Card, ChainBadge, SectionTitle, TxLink } from "./ui";

export function RecordedProof() {
  return (
    <Card>
      <SectionTitle
        title="Recorded proof"
        subtitle="Full loops we ran on the live testnets. Every row links to the transaction in a block explorer (times in UTC)."
      />
      <div className="grid gap-4 lg:grid-cols-3">
        {RECORDED_LOOPS.map((loop) => (
          <div key={loop.title} className="flex flex-col rounded-xl border border-line bg-black/10 p-4">
            <div className="text-xs text-muted">{loop.date}</div>
            <h3 className="mt-0.5 text-sm font-semibold">{loop.title}</h3>
            <p className="mt-2 text-xs leading-relaxed text-muted">{loop.summary}</p>
            <ol className="mt-3 space-y-2">
              {loop.steps.map((s, i) => (
                <li key={s.hash} className="flex gap-2 text-xs">
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-good text-[10px] font-bold text-[#06281d]">{i + 1}</span>
                  <div className="min-w-0">
                    <div className="font-medium">{s.label}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <ChainBadge chain={s.chain} />
                      <TxLink chain={s.chain} hash={s.hash} />
                      {s.reactive && <span className="text-[10px] font-medium uppercase text-teal">reactive tx</span>}
                      {s.time && <span className="text-muted">{s.time}</span>}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </Card>
  );
}
