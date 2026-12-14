"use client";

import { FormEvent, useMemo, useState } from "react";

export type LeadRow = {
  id: string;
  name: string;
  email: string;
  role: string;
  isVerified: boolean;
  isSuspended: boolean;
  createdAt: string | null;
  planName: string | null;
  subscriptionStatus: string | null;
};

type SegmentFilter =
  | "all_active"
  | "verified"
  | "subscribers"
  | "free_users"
  | "all_including_suspended";

async function parseJsonSafely(response: Response) {
  const rawText = await response.text();
  try {
    return JSON.parse(rawText);
  } catch {
    return {
      error:
        rawText.trim() ||
        `Request failed with status ${response.status}.`,
    };
  }
}

export default function LeadsClient({
  leads,
  adminEmail,
}: {
  leads: LeadRow[];
  adminEmail: string;
}) {
  const [segment, setSegment] = useState<SegmentFilter>("all_active");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    leads.filter((item) => !item.isSuspended).map((item) => item.id)
  );

  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState(
    "Hi {{name}},\n\nWe just rolled out improvements to InsideCrawl. Log in to your dashboard to try them out.\n\nBest,\nThe InsideCrawl Team"
  );

  const [sending, setSending] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const filteredLeads = useMemo(() => {
    const query = search.trim().toLowerCase();

    return leads.filter((lead) => {
      if (segment === "all_active" && lead.isSuspended) return false;
      if (segment === "verified" && (!lead.isVerified || lead.isSuspended)) {
        return false;
      }
      if (
        segment === "subscribers" &&
        (lead.isSuspended || lead.subscriptionStatus !== "active")
      ) {
        return false;
      }
      if (
        segment === "free_users" &&
        (lead.isSuspended || lead.subscriptionStatus === "active")
      ) {
        return false;
      }

      if (!query) return true;
      return (
        lead.email.toLowerCase().includes(query) ||
        lead.name.toLowerCase().includes(query) ||
        (lead.planName ?? "").toLowerCase().includes(query)
      );
    });
  }, [leads, segment, search]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const selectedRecipients = useMemo(
    () => leads.filter((lead) => selectedSet.has(lead.id)),
    [leads, selectedSet]
  );

  const allFilteredSelected =
    filteredLeads.length > 0 &&
    filteredLeads.every((lead) => selectedSet.has(lead.id));

  function toggleRow(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function toggleSelectAllFiltered() {
    if (allFilteredSelected) {
      const filteredIds = new Set(filteredLeads.map((item) => item.id));
      setSelectedIds((prev) => prev.filter((id) => !filteredIds.has(id)));
      return;
    }

    setSelectedIds((prev) => {
      const merged = new Set(prev);
      for (const item of filteredLeads) {
        merged.add(item.id);
      }
      return Array.from(merged);
    });
  }

  function selectFilteredOnly() {
    setSelectedIds(filteredLeads.map((item) => item.id));
  }

  function handleExportCsv() {
    const rowsToExport =
      selectedRecipients.length > 0 ? selectedRecipients : filteredLeads;
    const header = ["Name", "Email", "Verified", "Suspended", "Plan", "Status"];
    const lines = [
      header.join(","),
      ...rowsToExport.map((row) =>
        [
          row.name,
          row.email,
          row.isVerified ? "yes" : "no",
          row.isSuspended ? "yes" : "no",
          row.planName ?? "none",
          row.subscriptionStatus ?? "none",
        ]
          .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
          .join(",")
      ),
    ];

    const blob = new Blob([lines.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `leads-${segment}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function handleCopyEmails() {
    const list = (
      selectedRecipients.length > 0 ? selectedRecipients : filteredLeads
    ).map((r) => r.email);

    if (!list.length) return;

    try {
      await navigator.clipboard.writeText(list.join(", "));
      setSuccess(`Copied ${list.length} email address(es) to clipboard.`);
      setTimeout(() => setSuccess(""), 3000);
    } catch {
      setError("Unable to copy email addresses.");
    }
  }

  async function handleSendTest() {
    setError("");
    setSuccess("");

    if (!subject.trim() || !message.trim()) {
      setError("Subject and message are required before sending a test.");
      return;
    }

    setSendingTest(true);
    try {
      const response = await fetch("/api/admin/leads/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "test",
          subject: subject.trim(),
          message: message.trim(),
        }),
      });

      const data = await parseJsonSafely(response);
      if (!response.ok) {
        throw new Error(data.error || "Failed to send test email.");
      }

      setSuccess(`Test email sent to ${adminEmail}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSendingTest(false);
    }
  }

  async function handleBroadcast(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (selectedRecipients.length === 0) {
      setError("Select at least one recipient first.");
      return;
    }

    if (!subject.trim() || !message.trim()) {
      setError("Subject and message are required.");
      return;
    }

    const confirmed = window.confirm(
      `Send "${subject.trim()}" to ${selectedRecipients.length} recipient(s)?`
    );
    if (!confirmed) return;

    setSending(true);
    try {
      const response = await fetch("/api/admin/leads/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "broadcast",
          segment,
          recipientIds: selectedRecipients.map((r) => r.id),
          subject: subject.trim(),
          message: message.trim(),
        }),
      });

      const data = await parseJsonSafely(response);
      if (!response.ok) {
        throw new Error(data.error || "Failed to send emails.");
      }

      setSuccess(
        `Sent ${data.sentCount ?? selectedRecipients.length} email(s) successfully.`
      );
      setSubject("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {error && (
        <div className="stripe-alert stripe-alert-danger" role="alert">
          <div>
            <div className="font-semibold">Error</div>
            <div className="mt-0.5">{error}</div>
          </div>
        </div>
      )}

      {success && (
        <div className="stripe-alert stripe-alert-success" role="status">
          <div>{success}</div>
        </div>
      )}

      {/* Leads Table */}
      <section className="stripe-panel">
        <header
          className="flex flex-wrap items-center justify-between gap-4 border-b px-6 py-5"
          style={{ borderColor: "var(--border)" }}
        >
          <div>
            <h2 className="section-title">User Email Leads</h2>
            <p className="section-description">
              Showing {filteredLeads.length} of {leads.length} total users ·{" "}
              <strong>{selectedRecipients.length}</strong> selected
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={selectFilteredOnly}
              className="btn-stripe btn-stripe-secondary"
            >
              Select filtered ({filteredLeads.length})
            </button>
            <button
              type="button"
              onClick={handleCopyEmails}
              className="btn-stripe btn-stripe-secondary"
            >
              Copy emails
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="btn-stripe btn-stripe-secondary"
            >
              Export CSV
            </button>
          </div>
        </header>

        <div
          className="grid gap-4 border-b px-6 py-4 sm:grid-cols-2"
          style={{ borderColor: "var(--border)" }}
        >
          <div>
            <label className="stripe-label">Filter segment</label>
            <select
              value={segment}
              onChange={(e) => setSegment(e.target.value as SegmentFilter)}
              className="stripe-input"
            >
              <option value="all_active">Active users (not suspended)</option>
              <option value="verified">Verified active users</option>
              <option value="subscribers">Active paying subscribers</option>
              <option value="free_users">Free / non-subscribed active users</option>
              <option value="all_including_suspended">
                All users (including suspended)
              </option>
            </select>
          </div>

          <div>
            <label className="stripe-label">Search name, email, or plan</label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="e.g. user@example.com or Starter"
              className="stripe-input"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr
                className="border-b text-xs uppercase tracking-wider"
                style={{
                  borderColor: "var(--border)",
                  color: "var(--text-muted)",
                }}
              >
                <th className="px-6 py-3">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                    aria-label="Select all filtered leads"
                    className="h-4 w-4 cursor-pointer"
                  />
                </th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Plan</th>
                <th className="px-4 py-3">Verified</th>
                <th className="px-6 py-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {filteredLeads.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-6 py-8 text-center text-sm"
                    style={{ color: "var(--text-muted)" }}
                  >
                    No matching user leads found.
                  </td>
                </tr>
              ) : (
                filteredLeads.map((lead) => (
                  <tr
                    key={lead.id}
                    className="border-b last:border-b-0"
                    style={{ borderColor: "var(--border)" }}
                  >
                    <td className="px-6 py-3">
                      <input
                        type="checkbox"
                        checked={selectedSet.has(lead.id)}
                        onChange={() => toggleRow(lead.id)}
                        aria-label={`Select ${lead.email}`}
                        className="h-4 w-4 cursor-pointer"
                      />
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-medium">
                      {lead.email}
                    </td>
                    <td className="px-4 py-3">{lead.name}</td>
                    <td className="px-4 py-3">
                      {lead.planName ? (
                        <span>
                          {lead.planName}{" "}
                          <span
                            className="text-xs"
                            style={{ color: "var(--text-muted)" }}
                          >
                            ({lead.subscriptionStatus ?? "none"})
                          </span>
                        </span>
                      ) : (
                        <span style={{ color: "var(--text-muted)" }}>
                          Free / None
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {lead.isVerified ? "Verified" : "Unverified"}
                    </td>
                    <td className="px-6 py-3 text-xs">
                      {lead.isSuspended ? (
                        <span style={{ color: "var(--danger)" }}>
                          Suspended
                        </span>
                      ) : (
                        <span>Active</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Compose & Send Form */}
      <form onSubmit={handleBroadcast} className="stripe-panel">
        <header
          className="border-b px-6 py-5"
          style={{ borderColor: "var(--border)" }}
        >
          <h2 className="section-title">Compose Email</h2>
          <p className="section-description">
            Use <code>{"{{name}}"}</code> in the message body to personalize each
            email. Sending to <strong>{selectedRecipients.length}</strong>{" "}
            selected recipient(s).
          </p>
        </header>

        <div className="flex flex-col gap-4 px-6 py-6">
          <div>
            <label className="stripe-label">
              Subject <span style={{ color: "var(--danger)" }}>*</span>
            </label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              maxLength={180}
              placeholder="e.g. New technical SEO crawl checks now live"
              className="stripe-input"
              required
            />
          </div>

          <div>
            <label className="stripe-label">
              Message <span style={{ color: "var(--danger)" }}>*</span>
            </label>
            <textarea
              rows={7}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={10_000}
              className="stripe-input"
              required
            />
          </div>
        </div>

        <div
          className="flex flex-wrap items-center gap-3 border-t px-6 py-5"
          style={{ borderColor: "var(--border)" }}
        >
          <button
            type="submit"
            disabled={sending || sendingTest || selectedRecipients.length === 0}
            className="btn-stripe btn-stripe-primary"
          >
            {sending
              ? "Sending..."
              : `Send to ${selectedRecipients.length} recipient(s)`}
          </button>

          <button
            type="button"
            onClick={handleSendTest}
            disabled={sending || sendingTest}
            className="btn-stripe btn-stripe-secondary"
          >
            {sendingTest ? "Sending test..." : `Send test to ${adminEmail}`}
          </button>
        </div>
      </form>
    </div>
  );
}