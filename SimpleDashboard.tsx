import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Download,
  FileText,
  Image as ImageIcon,
  MapPin,
  Pause,
  Phone,
  Play,
  Plus,
  Send,
  Sparkles,
  Square,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import type {
  CampaignRuntimeState,
  LeadItem,
  PromptsAndMediaConfig,
} from '../types/workspace';
import { composeWhatsAppCaption, formatHelplineNumber } from '../utils/messageFormatter';
import {
  cleanAndNormalizePhone,
  downloadSampleCsv,
  downloadStandardizedCsv,
  extractLeadsFromFile,
  type ExtractionReport,
} from '../utils/spreadsheetExtractor';
import { CampaignDeliveryReport } from './CampaignDeliveryReport';

interface SimpleDashboardProps {
  syncKey: string;
  leads: LeadItem[];
  promptsAndMedia: PromptsAndMediaConfig;
  includeOptOut: boolean;
  campaign: CampaignRuntimeState;
  isWhatsappReady: boolean;
  senderName: string;
  institutionName: string;
  onChangeSenderName: (name: string) => void;
  onChangeInstitutionName: (name: string) => void;
  onOpenSetup: () => void;
  onAppendLeads: (leads: Array<{ name: string; phone: string; course: string; details: string }>) => void;
  onDeleteLead: (id: string) => void;
  onClearLeads: () => void;
  onUpdateLeadFields: (
    id: string,
    fields: { aiMessage?: string; course?: string; details?: string },
  ) => void;
  onSavePromptsAndMedia: (config: PromptsAndMediaConfig) => void;
  onUploadMediaFile: (kind: 'pdf' | 'poster', file: File) => Promise<{ ok: boolean; error?: string }>;
  onGenerateAiMessages: () => Promise<{ ok: boolean; message: string }>;
  onStartCampaign: () => Promise<{ ok: boolean; error?: string }>;
  onPauseCampaign: () => Promise<void>;
  onResumeCampaign: () => Promise<void>;
  onStopCampaign: () => Promise<void>;
}

export function SimpleDashboard({
  leads,
  promptsAndMedia,
  includeOptOut,
  campaign,
  isWhatsappReady,
  senderName,
  institutionName,
  onChangeSenderName,
  onChangeInstitutionName,
  onOpenSetup,
  onAppendLeads,
  onDeleteLead,
  onClearLeads,
  onUpdateLeadFields,
  onSavePromptsAndMedia,
  onUploadMediaFile,
  onGenerateAiMessages,
  onStartCampaign,
  onPauseCampaign,
  onResumeCampaign,
  onStopCampaign,
}: SimpleDashboardProps) {
  // Step 1 state
  const excelInputRef = useRef<HTMLInputElement>(null);
  const [extracting, setExtracting] = useState(false);
  const [extractReport, setExtractReport] = useState<ExtractionReport | null>(null);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [courseInput, setCourseInput] = useState('');
  const [detailsInput, setDetailsInput] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const [editingLeadId, setEditingLeadId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // Step 2 state
  const [mediaForm, setMediaForm] = useState<PromptsAndMediaConfig>(promptsAndMedia);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [aiStatus, setAiStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [uploadingKind, setUploadingKind] = useState<'pdf' | 'poster' | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const pdfFileRef = useRef<HTMLInputElement>(null);
  const posterFileRef = useRef<HTMLInputElement>(null);

  // Step 3 state
  const [sendError, setSendError] = useState<string | null>(null);
  const [startingSend, setStartingSend] = useState(false);

  useEffect(() => {
    setMediaForm(promptsAndMedia);
  }, [promptsAndMedia]);

  useEffect(() => {
    if (leads.length === 0) {
      setConfirmClearAll(false);
    }
  }, [leads.length]);

  const handleConfirmClearAll = () => {
    onClearLeads();
    setConfirmClearAll(false);
    setExtractReport(null);
    setEditingLeadId(null);
  };

  const handleExcelUpload = async (file: File) => {
    setExtracting(true);
    setExtractError(null);
    try {
      const report = await extractLeadsFromFile(file);
      setExtractReport(report);
      if (report.leads.length === 0) {
        setExtractError(
          `Could not find valid phone numbers in "${file.name}". Please check your file.`,
        );
      } else {
        onAppendLeads(
          report.leads.map((l) => ({
            name: l.name,
            phone: l.phone,
            course: l.course,
            details: l.details,
          })),
        );
      }
    } catch (err: unknown) {
      setExtractError(err instanceof Error ? err.message : 'Could not read that file.');
    } finally {
      setExtracting(false);
    }
  };

  const handleManualAdd = (e: React.FormEvent) => {
    e.preventDefault();
    setManualError(null);
    const cleanPhone = cleanAndNormalizePhone(phoneInput);
    if (!cleanPhone) {
      setManualError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (!nameInput.trim()) {
      setManualError('Please enter the student name.');
      return;
    }
    if (leads.some((l) => l.phone === cleanPhone)) {
      setManualError('This mobile number is already in your list.');
      return;
    }

    onAppendLeads([
      {
        name: nameInput.trim(),
        phone: cleanPhone,
        course: courseInput.trim(),
        details: detailsInput.trim(),
      },
    ]);
    setNameInput('');
    setPhoneInput('');
    setCourseInput('');
    setDetailsInput('');
  };

  const commitMediaChange = (next: PromptsAndMediaConfig) => {
    const formatted: PromptsAndMediaConfig = {
      ...next,
      contactNumber: next.contactNumber ? formatHelplineNumber(next.contactNumber) : '',
    };
    setMediaForm(formatted);
    onSavePromptsAndMedia(formatted);
  };

  const handleUploadAttachment = async (kind: 'pdf' | 'poster', file: File) => {
    setUploadingKind(kind);
    setUploadError(null);
    try {
      const res = await onUploadMediaFile(kind, file);
      if (!res.ok && res.error) {
        setUploadError(res.error);
      }
    } finally {
      setUploadingKind(null);
    }
  };

  const handleAutoWriteAi = async () => {
    commitMediaChange(mediaForm);
    setGeneratingAi(true);
    setAiStatus(null);
    try {
      const res = await onGenerateAiMessages();
      setAiStatus(res);
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleSendAll = async () => {
    if (!isWhatsappReady) {
      onOpenSetup();
      return;
    }
    commitMediaChange(mediaForm);
    setStartingSend(true);
    setSendError(null);
    try {
      const res = await onStartCampaign();
      if (!res.ok && res.error) {
        setSendError(res.error);
      }
    } finally {
      setStartingSend(false);
    }
  };

  const isRunning =
    campaign.status === 'running' ||
    campaign.status === 'paused' ||
    campaign.status === 'cooldown';

  const totalForProgress = campaign.total > 0 ? campaign.total : leads.length;
  const sentCount =
    campaign.total > 0 ? campaign.sent : leads.filter((l) => l.status === 'sent').length;
  const progressPct =
    totalForProgress > 0 ? Math.min(100, Math.round((sentCount / totalForProgress) * 100)) : 0;
  const unsentCount = leads.filter((l) => l.status !== 'sent').length;

  const previewLead =
    leads.find((l) => l.id === editingLeadId) ||
    leads[0] || {
      name: 'Aarav Sharma',
      course: courseInput || 'NDT Level II',
      details: detailsInput || 'Morning & Weekend Batches Available',
      aiMessage: '',
    };

  const previewCaption = composeWhatsAppCaption(
    previewLead,
    mediaForm,
    includeOptOut,
    { senderName, institutionName },
  );

  return (
    <main className="max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6 print:max-w-none print:px-0 print:py-0 print:space-y-0">
      {!isWhatsappReady && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="text-sm text-amber-950">
            <strong>One quick step first:</strong> Link your WhatsApp account or enter your WhatsApp API Key to start sending.
          </div>
          <button
            type="button"
            onClick={onOpenSetup}
            className="px-4 py-1.5 text-xs font-semibold text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 transition-colors whitespace-nowrap"
          >
            Open Setup / Sync Key
          </button>
        </div>
      )}

      {/* STEP 1: ADD STUDENTS */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Step 1: Add Students
            </h2>
            <p className="text-sm text-slate-600">
              Upload any Excel or CSV file, or type a student below. Mobile numbers are cleaned automatically.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadSampleCsv()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download Sample CSV</span>
            </button>
            {leads.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => downloadStandardizedCsv(leads)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Download Clean CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  disabled={isRunning}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-lg transition-colors disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Clear All</span>
                </button>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          <div className="lg:col-span-5 flex flex-col justify-center">
            <input
              ref={excelInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,.tsv,.txt,.json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleExcelUpload(file);
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => excelInputRef.current?.click()}
              disabled={extracting}
              className="w-full h-full min-h-[112px] px-5 py-4 bg-emerald-50 hover:bg-emerald-100/80 border-2 border-dashed border-emerald-300 rounded-xl flex flex-col items-center justify-center gap-1.5 text-center transition-colors"
            >
              <Upload className="w-6 h-6 text-emerald-700" aria-hidden="true" />
              <span className="text-sm font-bold text-emerald-900">
                {extracting ? 'Reading your file...' : 'Upload Excel / CSV File'}
              </span>
              <span className="text-xs text-emerald-800/80">
                Works with any .xlsx, .xls, or .csv sheet
              </span>
            </button>
          </div>

          <form
            onSubmit={handleManualAdd}
            className="lg:col-span-7 bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3"
          >
            <div className="text-xs font-semibold text-slate-700">
              Or Add One Student Manually
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                aria-label="Student Name"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Student Name"
                className="px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <input
                type="text"
                aria-label="Phone Number"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="Phone Number"
                className="px-3 py-2 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <input
                type="text"
                aria-label="Course"
                value={courseInput}
                onChange={(e) => setCourseInput(e.target.value)}
                placeholder="Course (e.g. NDT)"
                className="px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <input
                type="text"
                aria-label="Course Details (optional)"
                value={detailsInput}
                onChange={(e) => setDetailsInput(e.target.value)}
                placeholder="Course Details / Note (optional, e.g. 6-week practical batch)"
                className="flex-1 min-w-[180px] px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add</span>
              </button>
            </div>
            {manualError && <span className="text-xs text-red-700">{manualError}</span>}
          </form>
        </div>

        {extractReport && (
          <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>
              Loaded <strong>{extractReport.extractedCount}</strong> students from{' '}
              <strong>{extractReport.fileName}</strong>
              {extractReport.duplicatesRemoved > 0 &&
                ` (${extractReport.duplicatesRemoved} duplicates removed)`}
              .
            </span>
          </div>
        )}

        {extractError && (
          <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
            <span>{extractError}</span>
          </div>
        )}

        {leads.length > 0 && (
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs font-semibold text-slate-700">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="tabular-nums">Student List ({leads.length})</span>
                <span className="font-normal text-slate-500">
                  Click any student to edit course details or custom message
                </span>
              </div>

              {confirmClearAll ? (
                <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1">
                  <span className="text-xs font-semibold text-red-900">
                    Clear all {leads.length} students?
                  </span>
                  <button
                    type="button"
                    onClick={handleConfirmClearAll}
                    className="px-2.5 py-1 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md transition-colors whitespace-nowrap"
                  >
                    Yes, Clear All
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md transition-colors whitespace-nowrap"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  disabled={isRunning}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-white hover:bg-red-50 border border-red-200 rounded-lg transition-colors disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Clear All</span>
                </button>
              )}
            </div>

            <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
              {leads.map((lead, idx) => {
                const isEditing = editingLeadId === lead.id;
                const statusText =
                  lead.status === 'sent'
                    ? 'Sent'
                    : lead.status === 'failed'
                      ? 'Failed'
                      : lead.status === 'sending'
                        ? 'Sending...'
                        : lead.aiMessage.trim()
                          ? 'AI Message Ready'
                          : 'Ready';

                const statusColor =
                  lead.status === 'sent'
                    ? 'text-emerald-700 font-semibold'
                    : lead.status === 'failed'
                      ? 'text-red-700 font-semibold'
                      : lead.aiMessage.trim()
                        ? 'text-emerald-700'
                        : 'text-slate-600';

                return (
                  <div key={lead.id} className="px-4 py-2.5 hover:bg-slate-50/70 transition-colors">
                    <div
                      onClick={() => setEditingLeadId(isEditing ? null : lead.id)}
                      className="flex items-center justify-between gap-3 cursor-pointer text-sm"
                    >
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 min-w-0">
                        <span className="text-xs font-mono text-slate-400 tabular-nums w-6">
                          {idx + 1}.
                        </span>
                        <span className="font-semibold text-slate-900">{lead.name}</span>
                        <span className="font-mono text-xs text-slate-600 tabular-nums">
                          {lead.phone}
                        </span>
                        {lead.course && (
                          <span className="text-xs text-slate-600">· {lead.course}</span>
                        )}
                        {lead.details && (
                          <span className="text-xs text-slate-400 truncate max-w-xs">
                            ({lead.details})
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className={`text-xs ${statusColor}`}>{statusText}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteLead(lead.id);
                          }}
                          aria-label={`Remove ${lead.name}`}
                          className="p-1 text-slate-400 hover:text-red-600 rounded"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {isEditing && (
                      <div className="mt-2.5 pl-8 pr-2 pb-1 space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={lead.course}
                            onChange={(e) =>
                              onUpdateLeadFields(lead.id, { course: e.target.value })
                            }
                            placeholder="Course Name"
                            className="px-3 py-1.5 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                          />
                          <input
                            type="text"
                            value={lead.details}
                            onChange={(e) =>
                              onUpdateLeadFields(lead.id, { details: e.target.value })
                            }
                            placeholder="Course Details"
                            className="px-3 py-1.5 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                          />
                        </div>
                        <textarea
                          rows={2}
                          value={lead.aiMessage}
                          onChange={(e) =>
                            onUpdateLeadFields(lead.id, { aiMessage: e.target.value })
                          }
                          placeholder="Custom advice for this student (leave empty to use the Step 2 Message box)..."
                          className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                        {lead.error && (
                          <p className="text-xs text-red-600 mt-1">{lead.error}</p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* STEP 2: MESSAGE & ATTACHMENTS */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Step 2: Message & Attachments
            </h2>
            <p className="text-sm text-slate-600">
              Saved automatically across all connected computers so your staff never has to re-enter links.
            </p>
          </div>

          <button
            type="button"
            onClick={handleAutoWriteAi}
            disabled={generatingAi || leads.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-emerald-900 bg-emerald-100 hover:bg-emerald-200 border border-emerald-300 rounded-xl transition-colors disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4 text-emerald-700" aria-hidden="true" />
            <span>
              {generatingAi
                ? 'Writing Advice for Each Student...'
                : 'Auto-Write Course Advice with AI'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
          <div>
            <label
              htmlFor="sender-name-input"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5"
            >
              <User className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>Your Name (Counselor / Sender Name)</span>
            </label>
            <input
              id="sender-name-input"
              type="text"
              value={senderName}
              onChange={(e) => onChangeSenderName(e.target.value)}
              placeholder="e.g. Greeshma (saved on this PC)"
              className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div>
            <label
              htmlFor="institution-name-input"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5"
            >
              <Building2 className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>Institution Name</span>
            </label>
            <input
              id="institution-name-input"
              type="text"
              value={institutionName}
              onChange={(e) => onChangeInstitutionName(e.target.value)}
              placeholder="United NDT"
              className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="simple-message-box"
            className="block text-xs font-semibold text-slate-700 mb-1.5"
          >
            Message / Course Advice
          </label>
          <textarea
            id="simple-message-box"
            rows={3}
            value={mediaForm.systemPrompt}
            onChange={(e) => setMediaForm({ ...mediaForm, systemPrompt: e.target.value })}
            onBlur={() => commitMediaChange(mediaForm)}
            placeholder="Write the main message or course advice here. Every student starts with: Hi [Name], This is [Your Name] from [Institution]."
            className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600 leading-relaxed"
          />
        </div>

        {aiStatus && (
          <div
            className={`px-4 py-2.5 text-xs rounded-lg border flex items-center gap-2 ${
              aiStatus.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {aiStatus.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
            )}
            <span>{aiStatus.message}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          <div>
            <label
              htmlFor="attach-pdf-url"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5"
            >
              <FileText className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>Attach Course PDF (File or Link)</span>
            </label>
            <div className="flex gap-2">
              <input
                id="attach-pdf-url"
                type="text"
                value={mediaForm.brochurePdfUrl}
                onChange={(e) => setMediaForm({ ...mediaForm, brochurePdfUrl: e.target.value })}
                onBlur={() => commitMediaChange(mediaForm)}
                placeholder="Paste PDF link or upload →"
                className="flex-1 min-w-0 px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <input
                ref={pdfFileRef}
                type="file"
                accept=".pdf"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleUploadAttachment('pdf', f);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => pdfFileRef.current?.click()}
                disabled={uploadingKind === 'pdf'}
                className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg whitespace-nowrap"
              >
                {uploadingKind === 'pdf' ? 'Uploading...' : 'Upload PDF'}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="attach-poster-url"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5"
            >
              <ImageIcon className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>Attach Poster Image (File or Link)</span>
            </label>
            <div className="flex gap-2">
              <input
                id="attach-poster-url"
                type="text"
                value={mediaForm.posterImageUrl}
                onChange={(e) => setMediaForm({ ...mediaForm, posterImageUrl: e.target.value })}
                onBlur={() => commitMediaChange(mediaForm)}
                placeholder="Paste image link or upload →"
                className="flex-1 min-w-0 px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <input
                ref={posterFileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleUploadAttachment('poster', f);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => posterFileRef.current?.click()}
                disabled={uploadingKind === 'poster'}
                className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg whitespace-nowrap"
              >
                {uploadingKind === 'poster' ? 'Uploading...' : 'Upload Image'}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="attach-maps-url"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5"
            >
              <MapPin className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>Institution Location (Google Maps Link)</span>
            </label>
            <input
              id="attach-maps-url"
              type="url"
              value={mediaForm.mapsUrl}
              onChange={(e) => setMediaForm({ ...mediaForm, mapsUrl: e.target.value })}
              onBlur={() => commitMediaChange(mediaForm)}
              placeholder="https://maps.google.com/?q=United+Institute"
              className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div>
            <label
              htmlFor="attach-contact-number"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5"
            >
              <Phone className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>Admission Helpline (+91 auto-added)</span>
            </label>
            <input
              id="attach-contact-number"
              type="text"
              value={mediaForm.contactNumber}
              onChange={(e) => setMediaForm({ ...mediaForm, contactNumber: e.target.value })}
              onBlur={() => commitMediaChange(mediaForm)}
              placeholder="9876543210"
              className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
        </div>

        {uploadError && <div className="text-xs text-red-700">{uploadError}</div>}

        {/* Clean 2-Step WhatsApp Delivery Preview */}
        <div className="bg-[#EFEAE2] border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="text-xs font-semibold text-slate-700">
            WhatsApp Delivery Preview ({leads.length > 0 ? previewLead.name : 'Sample Student'})
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-3.5 text-xs text-slate-900 space-y-2.5 max-w-2xl">
            {mediaForm.posterImageUrl && (
              <div className="rounded-md overflow-hidden border border-slate-200 bg-slate-100">
                <img
                  src={mediaForm.posterImageUrl}
                  alt="Poster attachment preview"
                  referrerPolicy="no-referrer"
                  className="w-full max-h-44 object-cover"
                />
              </div>
            )}
            <div className="whitespace-pre-wrap leading-relaxed">{previewCaption}</div>
          </div>

          {mediaForm.brochurePdfUrl && (
            <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5 max-w-sm flex items-center gap-3">
              <div className="w-8 h-8 rounded-md bg-red-50 border border-red-200 flex items-center justify-center text-red-700 shrink-0">
                <FileText className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 truncate">
                  Course_Brochure.pdf
                </div>
                <div className="text-[11px] text-slate-500">
                  Sent immediately after image as PDF Document attachment
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* STEP 3: SEND SAFELY */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Step 3: Send Safely
            </h2>
            <p className="text-sm text-slate-600">
              Automatically paces messages with a safe 8-second gap and unique AI wording to protect your WhatsApp account.
            </p>
          </div>

          <div className="text-sm font-semibold text-slate-800 tabular-nums">
            Sent: {sentCount} / {totalForProgress}
          </div>
        </div>

        <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
          <div
            className="h-full bg-emerald-600 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {sendError && (
          <div className="px-4 py-3 text-xs text-red-900 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
            <span>{sendError}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="text-sm text-slate-600">
            {isRunning
              ? campaign.currentLeadName
                ? `Sending safely to ${campaign.currentLeadName}...`
                : 'Sending safely with automatic anti-block pause...'
              : campaign.status === 'completed'
                ? `Done! ${campaign.sent} delivered${campaign.failed > 0 ? `, ${campaign.failed} could not be sent` : ''}.`
                : unsentCount > 0
                  ? `${unsentCount} students ready to receive WhatsApp messages.`
                  : 'Add students in Step 1 to begin.'}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {!isRunning ? (
              <button
                type="button"
                onClick={handleSendAll}
                disabled={startingSend || unsentCount === 0}
                className="inline-flex items-center gap-2.5 px-7 py-3.5 text-base font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-sm transition-colors disabled:opacity-50"
              >
                <Send className="w-5 h-5" aria-hidden="true" />
                <span>
                  {startingSend ? 'Starting...' : `Send WhatsApp to All (${unsentCount})`}
                </span>
              </button>
            ) : (
              <>
                {campaign.status === 'paused' ? (
                  <button
                    type="button"
                    onClick={() => void onResumeCampaign()}
                    className="inline-flex items-center gap-2 px-5 py-3 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl"
                  >
                    <Play className="w-4 h-4" />
                    <span>Resume Sending</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void onPauseCampaign()}
                    className="inline-flex items-center gap-2 px-5 py-3 text-sm font-bold text-amber-950 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-xl"
                  >
                    <Pause className="w-4 h-4" />
                    <span>Pause</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void onStopCampaign()}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-bold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-xl"
                >
                  <Square className="w-4 h-4" />
                  <span>Stop</span>
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* CAMPAIGN DELIVERY REPORT & PRINTOUT */}
      <CampaignDeliveryReport
        leads={leads}
        campaign={campaign}
        senderName={senderName}
        institutionName={institutionName}
      />
    </main>
  );
}
