import type { LeadItem } from '../types/workspace';
import { getDeliveryStatusAndRemarks } from './spreadsheetExtractor';

export interface PrintableReportParams {
  leads: LeadItem[];
  totalCount: number;
  sentCount: number;
  failedCount: number;
  counselorName: string;
  institutionName: string;
  filterTitle: string;
  campaignStatus: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPrintableReportHtml(params: PrintableReportParams): string {
  const {
    leads,
    totalCount,
    sentCount,
    failedCount,
    counselorName,
    institutionName,
    filterTitle,
    campaignStatus,
  } = params;

  const now = new Date();
  const reportDate = now.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const reportTime = now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  const rowsHtml = leads
    .map((lead, idx) => {
      const info = getDeliveryStatusAndRemarks(lead);
      const statusClass =
        lead.status === 'sent'
          ? 'status-sent'
          : lead.status === 'failed'
            ? 'status-failed'
            : 'status-pending';

      return `
        <tr>
          <td class="num">${idx + 1}</td>
          <td class="name">${escapeHtml(lead.name)}</td>
          <td class="mono">${escapeHtml(lead.phone)}</td>
          <td>${escapeHtml(lead.course || '—')}</td>
          <td class="${statusClass}">${escapeHtml(info.statusLabel)}</td>
          <td>${escapeHtml(info.remarks)}</td>
        </tr>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>United WhatsApp Sender — Campaign Delivery Report</title>
    <style>
      @page {
        size: auto;
        margin: 14mm;
      }
      * {
        box-sizing: border-box;
      }
      body {
        margin: 0;
        padding: 24px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        color: #0f172a;
        background: #ffffff;
        line-height: 1.45;
      }
      .container {
        max-width: 980px;
        margin: 0 auto;
      }
      .toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 12px 16px;
        margin-bottom: 20px;
        background: #f8fafc;
        border: 1px solid #cbd5e1;
        border-radius: 8px;
      }
      .toolbar-note {
        font-size: 13px;
        color: #475569;
      }
      .print-btn {
        appearance: none;
        border: 0;
        background: #0f172a;
        color: #ffffff;
        font-size: 13px;
        font-weight: 600;
        padding: 8px 16px;
        border-radius: 6px;
        cursor: pointer;
      }
      .print-btn:hover {
        background: #1e293b;
      }
      .header {
        border-bottom: 2px solid #0f172a;
        padding-bottom: 12px;
        margin-bottom: 18px;
      }
      .brand {
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: #047857;
        margin-bottom: 4px;
      }
      .title-row {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        justify-content: space-between;
        gap: 8px;
      }
      h1 {
        margin: 0;
        font-size: 20px;
        font-weight: 700;
        color: #0f172a;
      }
      .date-text {
        font-size: 12px;
        color: #475569;
        font-variant-numeric: tabular-nums;
      }
      .meta-row {
        margin-top: 8px;
        display: flex;
        flex-wrap: wrap;
        gap: 18px;
        font-size: 12px;
        color: #334155;
      }
      .kpis {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 12px;
        margin-bottom: 20px;
      }
      .kpi-card {
        border: 1px solid #cbd5e1;
        border-radius: 8px;
        padding: 12px 14px;
        background: #f8fafc;
      }
      .kpi-card.sent {
        border-color: #a7f3d0;
        background: #ecfdf5;
      }
      .kpi-card.failed {
        border-color: #fecaca;
        background: #fef2f2;
      }
      .kpi-label {
        font-size: 11px;
        font-weight: 600;
        color: #475569;
      }
      .kpi-card.sent .kpi-label {
        color: #065f46;
      }
      .kpi-card.failed .kpi-label {
        color: #991b1b;
      }
      .kpi-value {
        margin-top: 4px;
        font-size: 22px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        color: #0f172a;
      }
      .kpi-sub {
        margin-top: 2px;
        font-size: 11px;
        color: #64748b;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }
      thead {
        display: table-header-group;
      }
      th,
      td {
        border: 1px solid #cbd5e1;
        padding: 8px 10px;
        text-align: left;
        vertical-align: top;
      }
      th {
        background: #f1f5f9;
        font-weight: 700;
        color: #1e293b;
        white-space: nowrap;
      }
      tr {
        break-inside: avoid;
        page-break-inside: avoid;
      }
      td.num {
        width: 52px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-variant-numeric: tabular-nums;
        color: #475569;
      }
      td.name {
        font-weight: 600;
      }
      td.mono {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      td.status-sent {
        font-weight: 600;
        color: #047857;
        white-space: nowrap;
      }
      td.status-failed {
        font-weight: 600;
        color: #b91c1c;
        white-space: nowrap;
      }
      td.status-pending {
        font-weight: 500;
        color: #475569;
        white-space: nowrap;
      }
      @media print {
        body {
          padding: 0;
        }
        .no-print {
          display: none !important;
        }
        .kpi-card {
          background: #ffffff !important;
          border-color: #94a3b8 !important;
        }
      }
    </style>
  </head>
  <body>
    <div class="container">
      <div class="toolbar no-print">
        <span class="toolbar-note">Ready to print or save as PDF from your browser.</span>
        <button type="button" class="print-btn" onclick="window.print()">Print / Save as PDF</button>
      </div>

      <header class="header">
        <div class="brand">United WhatsApp Sender</div>
        <div class="title-row">
          <h1>${escapeHtml(institutionName)} — Campaign Delivery Report</h1>
          <span class="date-text">${escapeHtml(reportDate)} · ${escapeHtml(reportTime)}</span>
        </div>
        <div class="meta-row">
          <span>Counselor: <strong>${escapeHtml(counselorName)}</strong></span>
          <span>Report View: <strong>${escapeHtml(filterTitle)}</strong></span>
          <span>Campaign Status: <strong>${escapeHtml(campaignStatus)}</strong></span>
        </div>
      </header>

      <section class="kpis" aria-label="Delivery Summary">
        <div class="kpi-card">
          <div class="kpi-label">Total Leads</div>
          <div class="kpi-value">${totalCount}</div>
          <div class="kpi-sub">Students in this campaign</div>
        </div>
        <div class="kpi-card sent">
          <div class="kpi-label">Sent Successfully</div>
          <div class="kpi-value">${sentCount}</div>
          <div class="kpi-sub">Delivered on WhatsApp</div>
        </div>
        <div class="kpi-card failed">
          <div class="kpi-label">Failed / Not on WhatsApp</div>
          <div class="kpi-value">${failedCount}</div>
          <div class="kpi-sub">Needs phone call follow-up</div>
        </div>
      </section>

      <table>
        <thead>
          <tr>
            <th>Sl. No</th>
            <th>Student Name</th>
            <th>Phone Number</th>
            <th>Course</th>
            <th>Delivery Status</th>
            <th>Reason / Remarks</th>
          </tr>
        </thead>
        <tbody>
          ${
            rowsHtml ||
            '<tr><td colspan="6" style="text-align:center;color:#64748b;padding:18px;">No student records in this view.</td></tr>'
          }
        </tbody>
      </table>
    </div>
  </body>
</html>`;
}

export function downloadPrintableHtmlReport(
  params: PrintableReportParams,
  fileName = 'united-campaign-delivery-report.html',
): void {
  const html = buildPrintableReportHtml(params);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
