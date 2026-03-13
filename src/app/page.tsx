"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

interface QueueTicket {
  id: string;
  sequenceNumber: number;
  status: "waiting" | "called" | "served" | "skipped";
}

interface QueueOverviewResponse {
  currentTicket: QueueTicket | null;
  waitingCount: number;
  myTicket: QueueTicket | null;
}

const DEFAULT_QUEUE_ID = "ict-helpdesk";
const STUDENT_ID_STORAGE_KEY = "student-queue-id";

function getOrCreateStudentId(): string {
  const existing = window.localStorage.getItem(STUDENT_ID_STORAGE_KEY);
  if (existing) {
    return existing;
  }

  const generatedId = `student-${crypto.randomUUID().slice(0, 8)}`;
  window.localStorage.setItem(STUDENT_ID_STORAGE_KEY, generatedId);
  return generatedId;
}

export default function Home() {
  const [myTicket, setMyTicket] = useState<QueueTicket | null>(null);
  const [currentTicket, setCurrentTicket] = useState<QueueTicket | null>(null);
  const [waitingCount, setWaitingCount] = useState(0);
  const [statusMessage, setStatusMessage] = useState("Pull a ticket to join the queue.");
  const [isPulling, setIsPulling] = useState(false);

  const refreshQueueOverview = useCallback(async () => {
    const studentId = getOrCreateStudentId();
    const response = await fetch(
      `/api/queues/${DEFAULT_QUEUE_ID}?studentId=${encodeURIComponent(studentId)}`,
    );
    const payload = (await response.json()) as QueueOverviewResponse & { error?: string };

    if (!response.ok) {
      setStatusMessage(payload.error ?? "Queue unavailable right now.");
      setCurrentTicket(null);
      setMyTicket(null);
      setWaitingCount(0);
      return;
    }

    setCurrentTicket(payload.currentTicket ?? null);
    setMyTicket(payload.myTicket ?? null);
    setWaitingCount(payload.waitingCount ?? 0);
  }, []);

  useEffect(() => {
    const eventSource = new EventSource(`/api/queues/${DEFAULT_QUEUE_ID}/stream`);
    const refresh = () => {
      void refreshQueueOverview();
    };

    eventSource.addEventListener("open", refresh);
    eventSource.addEventListener("TicketIssued", refresh);
    eventSource.addEventListener("TicketCalled", refresh);
    eventSource.addEventListener("TicketFinished", refresh);
    eventSource.addEventListener("QueuePaused", () => {
      setStatusMessage("Teacher is on a break right now.");
      refresh();
    });
    eventSource.addEventListener("QueueResumed", () => {
      setStatusMessage("Queue resumed. Pull a ticket if needed.");
      refresh();
    });
    eventSource.addEventListener("QueueClosed", () => {
      setStatusMessage("Queue is closed.");
      refresh();
    });

    return () => {
      eventSource.close();
    };
  }, [refreshQueueOverview]);

  async function pullTicket() {
    const studentId = getOrCreateStudentId();
    setIsPulling(true);
    const response = await fetch(`/api/queues/${DEFAULT_QUEUE_ID}/join`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({ studentId }),
    });
    const payload = (await response.json()) as { ticket?: QueueTicket; error?: string };

    if (!response.ok || !payload.ticket) {
      setStatusMessage(payload.error ?? "Could not pull a ticket.");
      setIsPulling(false);
      return;
    }

    setMyTicket(payload.ticket);
    setStatusMessage(`Ticket ${payload.ticket.sequenceNumber} is now yours.`);
    void refreshQueueOverview();

    window.setTimeout(() => {
      setIsPulling(false);
    }, 350);
  }

  const currentNumber = useMemo(() => currentTicket?.sequenceNumber ?? "--", [currentTicket]);
  const myNumber = useMemo(() => myTicket?.sequenceNumber ?? "--", [myTicket]);
  const isMyTurn = useMemo(() => {
    if (!myTicket || !currentTicket) {
      return false;
    }

    return myTicket.id === currentTicket.id;
  }, [currentTicket, myTicket]);

  return (
    <main className="queue-home">
      <header className="queue-header">
        <p className="queue-brand">HBO ICT Feedback Queue</p>
        <Link href="/teacher" className="admin-link">
          Teacher admin login
        </Link>
      </header>

      <section className="number-device" aria-label="Ticket pull device">
        <div className="display-grid">
          <article className="display-panel current">
            <p className="display-label">Now serving</p>
            <p className="display-number">{currentNumber}</p>
          </article>
          <article className={`display-panel mine ${isMyTurn ? "my-turn" : ""}`}>
            <p className="display-label">Your number</p>
            <p className="display-number">{myNumber}</p>
          </article>
        </div>

        <div className="ticket-slot" />

        <button className={`pull-tab ${isPulling ? "is-pulling" : ""}`} onClick={pullTicket}>
          Pull tab
        </button>

        <article className="tear-ticket" aria-live="polite">
          <p className="ticket-top">QUEUE TICKET</p>
          <p className="ticket-number">#{myNumber}</p>
          <p className="ticket-meta">Keep this ticket visible until your number is called.</p>
        </article>

        <p className="queue-footnote">{waitingCount} waiting in line</p>
        {isMyTurn && <p className="turn-alert">It is your turn. Please go to the teacher now.</p>}
        <p className="queue-status">{statusMessage}</p>
      </section>
    </main>
  );
}
