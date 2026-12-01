"use client";

import type { Incident, Outcome, Step } from "@/lib/feed";
import { AddressView, ChainBadge, StepIcon, TxLink, ago, fmtDateTime, fmtTime } from "./ui";

const KIND_LABEL: Record<Incident["kind"], string> = {
  dust: "Fake-token dust attack",
  zero: "Zero-value transfer attack",
  payment: "Incoming payment",
  contact: "New contact",
};

const OUTCOME: Record<Outcome, { text: string; cls: string }> = {
  blocked: { text: "Protected: lookalike blocked", cls: "border-good/40 bg-good/15 text-good" },
  clean: { text: "Checked: clean", cls: "border-[#7b8cff]/40 bg-[#7b8cff]/10 text-[#aab6ff]" },
  learned: { text: "Contact learned", cls: "border-teal/40 bg-teal/10 text-teal" },
  already: { text: "Already blocked", cls: "border-line bg-white/5 text-muted" },
  trusted: { text: "From a trusted contact", cls: "border-line bg-white/5 text-muted" },
  pending: { text: "In progress…", cls: "border-warn/40 bg-warn/10 text-warn" },
  failed: { text: "Failed", cls: "border-bad/40 bg-bad/10 text-bad" },
};

const STEP_BORDER: Record<Step["state"], string> = {
  done: "border-good/30",
  failed: "border-bad/50 bg-bad/5",
  waiting: "border-warn/40 bg-warn/5",
  skipped: "border-line opacity-80",
};

export function StepBox({ step, n }: { step: Step; n: number }) {
  return (
    <div className={`flex-1 rounded-xl border bg-black/10 p-3 ${STEP_BORDER[step.state]}`}>
      <div className="flex items-start gap-2.5">
        <StepIcon state={step.state} />
        <div className="min-w-0">
          <div className="text-sm font-medium leading-tight">
            {n}. {step.title}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
            <ChainBadge chain={step.chain} />
            {step.ts ? <span>{fmtTime(step.ts)}</span> : null}
            {step.delta !== undefined && n > 1 ? (
              <span className="font-semibold text-ink">{step.delta < 1 ? "same second" : `+${step.delta} s`}</span>
            ) : null}
          </div>
        </div>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted">{step.detail}</p>
      {step.txHash && (
        <div className="mt-1.5 flex items-center gap-2 text-xs">
          <TxLink chain={step.chain} hash={step.txHash} />
          {step.reactive && <span className="rounded bg-teal/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-teal">reactive tx</span>}
          {!step.reactive && n > 1 && <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted">callback tx</span>}
        </div>
      )}
    </div>
  );
}

export function StepFlow({ steps }: { steps: Step[] }) {
  return (
    <div className="flex flex-col gap-2 md:flex-row md:items-stretch">
      {steps.map((s, i) => (
        <div key={i} className="contents">
          {i > 0 && (
            <div className="flex items-center justify-center text-muted md:px-0.5" aria-hidden>
              <svg viewBox="0 0 20 20" className="h-4 w-4 rotate-90 md:rotate-0">
                <path d="M4 10h11m-4-4 4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </div>
          )}
          <StepBox step={s} n={i + 1} />
        </div>
      ))}
    </div>
  );
}

export function IncidentCard({ incident, now, mine }: { incident: Incident; now: number; mine?: boolean }) {
  const o = OUTCOME[incident.outcome];
  const isContact = incident.kind === "contact";
  return (
    <article className={`rounded-2xl border bg-card/70 p-4 ${mine ? "border-teal ring-2 ring-teal/40" : "border-line"}`}>
      <header className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${o.cls}`}>{o.text}</span>
        <span className="text-sm font-medium">{KIND_LABEL[incident.kind]}</span>
        {mine && <span className="rounded-full bg-teal px-2 py-0.5 text-[11px] font-bold text-[#04201c]">YOUR TEST</span>}
        <span className="ml-auto text-xs text-muted" title={fmtDateTime(incident.ts)}>
          {incident.ts ? `${fmtDateTime(incident.ts)} · ${ago(incident.ts, now)}` : "just now"}
        </span>
      </header>
      <div className="mb-3 grid gap-1 text-xs sm:grid-cols-[auto_1fr] sm:gap-x-3">
        <span className="text-muted">{isContact ? "Contact" : incident.kind === "payment" ? "Sender" : "Suspect"}</span>
        <AddressView address={incident.subject} compare={!!incident.imitated} />
        {incident.imitated && !isContact && (
          <>
            <span className="text-muted">Looks like</span>
            <span>
              <AddressView address={incident.imitated} compare /> <span className="text-muted">(a contact)</span>
            </span>
          </>
        )}
      </div>
      <StepFlow steps={incident.steps} />
    </article>
  );
}
