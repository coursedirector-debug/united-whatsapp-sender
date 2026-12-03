import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  FileCode2,
  Printer,
} from 'lucide-react';
import type { CampaignRuntimeState, LeadItem } from '../types/workspace';
import {
  buildPrintableReportHtml,
  downloadPrintableHtmlReport,
  type PrintableReportParams,
} from '../utils/printableReport';
import {
  downloadFailedNumbersCsv,
  getDeliveryStatusAndRemarks,
} from '../utils/spreadsheetExtractor';

type ReportFilter = 'all' | 'sent' | 'failed';

interface CampaignDeliveryReportProps {
  leads: LeadItem[];
  campaign: CampaignRuntimeState;
  senderName: string;
  institutionName: string;
}

export function CampaignDeliveryReport({
  leads,
  campaign,
  senderName,
  institutionName,
}: CampaignDeliveryReportProps) {
  const [filter, setFilter] = useState<ReportFilter>('all');
  const [popupBlocked, setPopupBlocked] = useState(false);

  const sentLeads = useMemo(
    () => leads.filter((l) => l.status === 'sent'),
    [leads],
  );
  const failedLeads = useMemo(
    () => leads.filter((l) => l.status === 'failed'),
    [leads],
  );

  const filteredLeads = useMemo(() => {
    if (filter === 'sent') return sentLeads;
    if (filter === 'failed') return failedLeads;
    return leads;
  }, [filter, leads, sentLeads, failedLeads]);

  const counselorDisplay = senderName.trim() || 'Admission Counselor';
  const institutionDisplay = institutionName.trim() || 'United NDT';
  const reportDateText = new Date().toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const reportTimeText = new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  const filterTitle =
    filter === 'sent'
      ? 'Sent Successfully'
      : filter === 'failed'
        ? 'Failed / Not on WhatsApp'
        : 'All Leads';

  const getReportParams = (): PrintableReportParams => ({
    leads: filteredLeads,
    totalCount: leads.length,
    sentCount: sentLeads.length,
    failedCount: failedLeads.length,
    counselorName: counselorDisplay,
    institutionName: institutionDisplay,
    filterTitle,
    campaignStatus:
      campaign.status === 'idle'
        ? 'Ready'
        : campaign.status.charAt(0).toUpperCase() + campaign.status.slice(1),
  });

  const handlePrintReport = () => {
    const params = getReportParams();
    const html = buildPrintableReportHtml(params);
    const popup = window.open('', '_blank');

    if (!popup || popup.closed || typeof popup.closed === 'undefined') {
      setPopupBlocked(true);
      return;
    }

    setPopupBlocked(false);
    popup.document.open();
    popup.document.write(html);
    popup.document.close();

    setTimeout(() => {
      try {
        popup.focus();
        popup.print();
      } catch {
        // Ignore if user closed the tab early
      }
    }, 250);
  };

  const handleDownloadPrintableHtml = () => {
    downloadPrintableHtmlReport(getReportParams());
    setPopupBlocked(false);
  };

  return (
    <section
      aria-label="Campaign Delivery Report"
      className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 print:border-0 print:rounded-none print:p-0 print:space-y-4"
    >
      {/* Print-only formal header */}
      <div className="hidden print:block border-b border-slate-300 pb-3 space-y-1">
        <div className="flex items-baseline justify-between gap-4">
          <h1 className="text-xl font-bold text-slate-900">
            {institutionDisplay} — Campaign Delivery Report
          </h1>
          <span className="text-xs text-slate-600 tabular-nums">
            {reportDateText} · {reportTimeText}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-slate-700">
          <span>
            Counselor: <strong>{counselorDisplay}</strong>
          </span>
          <span>
            Report View: <strong>{filterTitle}</strong>
          </span>
          <span>
            Status:{' '}
            <strong className="capitalize">
              {campaign.status === 'idle' ? 'Ready' : campaign.status}
            </strong>
          </span>
        </div>
      </div>

      {/* Interactive screen header */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Campaign Delivery Report
          </h2>
          <p className="text-sm text-slate-600">
            Live breakdown of delivered messages and failed or non-WhatsApp numbers for follow-up calls.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => downloadFailedNumbersCsv(leads)}
            disabled={failedLeads.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-red-800 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Download Failed Numbers (CSV)</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadPrintableHtml}
            disabled={leads.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <FileCode2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Download Printable Report (.html)</span>
          </button>

          <button
            type="button"
            onClick={handlePrintReport}
            disabled={leads.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Print Report</span>
          </button>
        </div>
      </div>

      {popupBlocked && (
        <div
          role="alert"
          className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-3 print:hidden"
        >
          <div className="text-xs text-amber-950">
            <strong>Popup blocked by your browser:</strong> Allow popups for this site to print directly, or download the HTML report file and open it in Chrome to print.
          </div>
          <button
            type="button"
            onClick={handleDownloadPrintableHtml}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-amber-950 bg-white hover:bg-amber-100 border border-amber-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <FileCode2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Download Printable Report (.html)</span>
          </button>
        </div>
      )}

      {/* 3 Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-4">
        <div className="border border-slate-200 rounded-xl px-4 py-3.5 bg-slate-50/70 print:bg-white print:border-slate-300">
          <div className="text-xs font-medium text-slate-600">Total Leads</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
            {leads.length}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            Students in this campaign list
          </div>
        </div>

        <div className="border border-emerald-200 rounded-xl px-4 py-3.5 bg-emerald-50/50 print:bg-white print:border-slate-300">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
            <span>Sent Successfully</span>
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-900 tabular-nums">
            {sentLeads.length}
          </div>
          <div className="mt-0.5 text-xs text-emerald-800/80">
            Delivered on WhatsApp
          </div>
        </div>

        <div className="border border-red-200 rounded-xl px-4 py-3.5 bg-red-50/50 print:bg-white print:border-slate-300">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-red-800">
            <AlertCircle className="w-3.5 h-3.5 text-red-700" aria-hidden="true" />
            <span>Failed / Not on WhatsApp</span>
          </div>
          <div className="mt-1 text-2xl font-bold text-red-900 tabular-nums">
            {failedLeads.length}
          </div>
          <div className="mt-0.5 text-xs text-red-800/80">
            Needs phone call follow-up
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      {leads.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div
            role="tablist"
            aria-label="Filter delivery report"
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg"
          >
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'all'}
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                filter === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All ({leads.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'sent'}
              onClick={() => setFilter('sent')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                filter === 'sent'
                  ? 'bg-white text-emerald-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sent Successfully ({sentLeads.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'failed'}
              onClick={() => setFilter('failed')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                filter === 'failed'
                  ? 'bg-white text-red-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Failed / No WhatsApp ({failedLeads.length})
            </button>
          </div>

          <span className="text-xs text-slate-500 tabular-nums">
            Showing {filteredLeads.length} of {leads.length} students
          </span>
        </div>
      )}

      {/* Report Table */}
      {leads.length === 0 ? (
        <div className="border border-dashed border-slate-300 rounded-xl px-5 py-8 text-center text-sm text-slate-500">
          Add students in Step 1 and send a campaign to view and print your delivery report here.
        </div>
      ) : filteredLeads.length === 0 ? (
        <div className="border border-slate-200 rounded-xl px-5 py-8 text-center text-sm text-slate-500">
          {filter === 'failed'
            ? 'No failed or non-WhatsApp numbers found.'
            : 'No delivered messages recorded yet.'}
        </div>
      ) : (
        <div className="border border-slate-200 rounded-xl overflow-x-auto print:border-slate-300 print:rounded-none print:overflow-visible">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 print:bg-slate-100 print:border-slate-300">
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap w-14">Sl. No</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Student Name</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Phone Number</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Course</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Delivery Status</th>
                <th className="py-2.5 px-3 font-semibold">Reason / Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 print:divide-slate-200">
              {filteredLeads.map((lead, idx) => {
                const info = getDeliveryStatusAndRemarks(lead);
                const isSent = lead.status === 'sent';
                const isFailed = lead.status === 'failed';

                return (
                  <tr
                    key={lead.id}
                    className="hover:bg-slate-50/70 print:hover:bg-transparent"
                  >
                    <td className="py-2.5 px-3 font-mono text-slate-500 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-slate-900">
                      {lead.name}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {lead.phone}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">
                      {lead.course || '—'}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {isSent ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{info.statusLabel}</span>
                        </span>
                      ) : isFailed ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-red-700">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{info.statusLabel}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
                          <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{info.statusLabel}</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 leading-relaxed">
                      {info.remarks}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
