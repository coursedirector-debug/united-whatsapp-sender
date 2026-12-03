import * as XLSX from 'xlsx';
import type { LeadItem } from '../types/workspace';

export interface ExtractedLeadRow {
  id: string;
  name: string;
  phone: string;
  course: string;
  details: string;
}

export interface ExtractionReport {
  fileName: string;
  totalRowsScanned: number;
  extractedCount: number;
  duplicatesRemoved: number;
  skippedInvalid: number;
  leads: ExtractedLeadRow[];
}

export function cleanAndNormalizePhone(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const str = String(raw).trim();
  if (!str) return null;

  const hadPlus = str.startsWith('+');
  let digits = str.replace(/\D/g, '');
  if (!digits) return null;

  if (digits.startsWith('00') && digits.length > 10) {
    digits = digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (digits.length === 10) {
    digits = `91${digits}`;
  } else if (!hadPlus && digits.length === 12 && digits.startsWith('91')) {
    // keep 91 prefix
  }

  if (digits.length < 10 || digits.length > 15) {
    return null;
  }

  return `+${digits}`;
}

const NAME_SYNONYMS = [
  'student name',
  'full name',
  'candidate name',
  'applicant name',
  'lead name',
  'name',
  'student',
  'candidate',
  'person',
];

const PHONE_SYNONYMS = [
  'whatsapp number',
  'whatsapp',
  'mobile number',
  'mobile no',
  'phone number',
  'phone no',
  'contact number',
  'contact no',
  'mobile',
  'phone',
  'cell',
  'tel',
  'contact',
  'number',
  'mob',
];

const COURSE_SYNONYMS = [
  'interested course',
  'course name',
  'course',
  'program',
  'trade',
  'stream',
  'discipline',
  'certification',
  'batch',
  'subject',
];

const DETAILS_SYNONYMS = [
  'details',
  'notes',
  'note',
  'remarks',
  'remark',
  'comment',
  'comments',
  'qualification',
  'city',
  'location',
  'source',
  'inquiry',
  'message',
];

function matchHeaderScore(header: string, synonyms: string[]): number {
  const normalized = header.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!normalized) return 0;
  for (let i = 0; i < synonyms.length; i++) {
    const syn = synonyms[i];
    if (normalized === syn) return 100 - i;
    if (normalized.includes(syn)) return 60 - i;
  }
  return 0;
}

function detectColumnIndices(row: string[]): {
  nameIdx: number;
  phoneIdx: number;
  courseIdx: number;
  detailsIdx: number;
  confidence: number;
} {
  let nameIdx = -1;
  let nameBest = 0;
  let phoneIdx = -1;
  let phoneBest = 0;
  let courseIdx = -1;
  let courseBest = 0;
  let detailsIdx = -1;
  let detailsBest = 0;

  row.forEach((cell, idx) => {
    const sName = matchHeaderScore(cell, NAME_SYNONYMS);
    if (sName > nameBest) {
      nameBest = sName;
      nameIdx = idx;
    }
    const sPhone = matchHeaderScore(cell, PHONE_SYNONYMS);
    if (sPhone > phoneBest) {
      phoneBest = sPhone;
      phoneIdx = idx;
    }
    const sCourse = matchHeaderScore(cell, COURSE_SYNONYMS);
    if (sCourse > courseBest) {
      courseBest = sCourse;
      courseIdx = idx;
    }
    const sDetails = matchHeaderScore(cell, DETAILS_SYNONYMS);
    if (sDetails > detailsBest) {
      detailsBest = sDetails;
      detailsIdx = idx;
    }
  });

  return {
    nameIdx,
    phoneIdx,
    courseIdx,
    detailsIdx,
    confidence: nameBest + phoneBest,
  };
}

function extractFromUnstructuredLine(line: string): {
  name: string;
  phone: string | null;
  course: string;
  details: string;
} {
  const phoneRegex = /(\+?\d[\d\s\-().]{8,16}\d)/g;
  const matches = line.match(phoneRegex);
  let normalizedPhone: string | null = null;
  let matchedRaw = '';

  if (matches) {
    for (const candidate of matches) {
      const cleaned = cleanAndNormalizePhone(candidate);
      if (cleaned) {
        normalizedPhone = cleaned;
        matchedRaw = candidate;
        break;
      }
    }
  }

  if (!normalizedPhone) {
    return { name: '', phone: null, course: '', details: '' };
  }

  const remainder = line
    .replace(matchedRaw, '|')
    .split(/[,;\t|]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const name = remainder[0] || 'Student';
  const course = remainder[1] || '';
  const details = remainder.slice(2).join(' · ');

  return { name, phone: normalizedPhone, course, details };
}

function parseJsonLeads(text: string, fileName: string): ExtractionReport {
  const parsed = JSON.parse(text) as unknown;
  const arr = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).leads)
      ? ((parsed as Record<string, unknown>).leads as unknown[])
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).data)
        ? ((parsed as Record<string, unknown>).data as unknown[])
        : [];

  const seenPhones = new Set<string>();
  const leads: ExtractedLeadRow[] = [];
  let duplicatesRemoved = 0;
  let skippedInvalid = 0;

  for (const item of arr) {
    if (!item || typeof item !== 'object') {
      skippedInvalid += 1;
      continue;
    }
    const obj = item as Record<string, unknown>;
    const entries = Object.entries(obj);
    let rawName = '';
    let rawPhone = '';
    let rawCourse = '';
    let rawDetails = '';

    for (const [k, v] of entries) {
      const val = v === null || v === undefined ? '' : String(v).trim();
      if (!val) continue;
      if (!rawPhone && matchHeaderScore(k, PHONE_SYNONYMS) > 0) rawPhone = val;
      else if (!rawName && matchHeaderScore(k, NAME_SYNONYMS) > 0) rawName = val;
      else if (!rawCourse && matchHeaderScore(k, COURSE_SYNONYMS) > 0) rawCourse = val;
      else if (!rawDetails && matchHeaderScore(k, DETAILS_SYNONYMS) > 0) rawDetails = val;
    }

    if (!rawPhone) {
      for (const [, v] of entries) {
        const candidate = cleanAndNormalizePhone(v);
        if (candidate) {
          rawPhone = candidate;
          break;
        }
      }
    }

    const phone = cleanAndNormalizePhone(rawPhone);
    if (!phone) {
      skippedInvalid += 1;
      continue;
    }
    if (seenPhones.has(phone)) {
      duplicatesRemoved += 1;
      continue;
    }
    seenPhones.add(phone);

    leads.push({
      id: crypto.randomUUID(),
      name: rawName || 'Student',
      phone,
      course: rawCourse,
      details: rawDetails,
    });
  }

  return {
    fileName,
    totalRowsScanned: arr.length,
    extractedCount: leads.length,
    duplicatesRemoved,
    skippedInvalid,
    leads,
  };
}

export async function extractLeadsFromFile(file: File): Promise<ExtractionReport> {
  const lowerName = file.name.toLowerCase();

  if (lowerName.endsWith('.json')) {
    const text = await file.text();
    return parseJsonLeads(text, file.name);
  }

  if (lowerName.endsWith('.txt')) {
    const text = await file.text();
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    // Check if it looks delimited (tabs/commas) vs free-form text
    const seenPhones = new Set<string>();
    const leads: ExtractedLeadRow[] = [];
    let duplicatesRemoved = 0;
    let skippedInvalid = 0;

    for (const line of lines) {
      const extracted = extractFromUnstructuredLine(line);
      if (!extracted.phone) {
        skippedInvalid += 1;
        continue;
      }
      if (seenPhones.has(extracted.phone)) {
        duplicatesRemoved += 1;
        continue;
      }
      seenPhones.add(extracted.phone);
      leads.push({
        id: crypto.randomUUID(),
        name: extracted.name,
        phone: extracted.phone,
        course: extracted.course,
        details: extracted.details,
      });
    }

    return {
      fileName: file.name,
      totalRowsScanned: lines.length,
      extractedCount: leads.length,
      duplicatesRemoved,
      skippedInvalid,
      leads,
    };
  }

  // Spreadsheets: .xlsx, .xls, .csv, .tsv via SheetJS
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', raw: false });

  let bestMatrix: string[][] = [];
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      blankrows: false,
    });
    const matrix = rows.map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '').trim()) : []));
    if (matrix.length > bestMatrix.length) {
      bestMatrix = matrix;
    }
  }

  // Locate header row in first 10 rows
  let headerRowIdx = -1;
  let colMap = { nameIdx: -1, phoneIdx: -1, courseIdx: -1, detailsIdx: -1, confidence: 0 };

  for (let r = 0; r < Math.min(10, bestMatrix.length); r++) {
    const detected = detectColumnIndices(bestMatrix[r]);
    if (detected.confidence > colMap.confidence && detected.phoneIdx !== -1) {
      colMap = detected;
      headerRowIdx = r;
    }
  }

  const startRow = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;
  const seenPhones = new Set<string>();
  const leads: ExtractedLeadRow[] = [];
  let duplicatesRemoved = 0;
  let skippedInvalid = 0;

  for (let r = startRow; r < bestMatrix.length; r++) {
    const row = bestMatrix[r];
    if (!row || row.every((c) => !c)) continue;

    let phone: string | null = null;
    let phoneColUsed = colMap.phoneIdx;

    if (colMap.phoneIdx >= 0 && row[colMap.phoneIdx]) {
      phone = cleanAndNormalizePhone(row[colMap.phoneIdx]);
    }

    // Fallback scan across all cells in the row if designated phone col failed
    if (!phone) {
      for (let c = 0; c < row.length; c++) {
        const candidate = cleanAndNormalizePhone(row[c]);
        if (candidate) {
          phone = candidate;
          phoneColUsed = c;
          break;
        }
      }
    }

    if (!phone) {
      skippedInvalid += 1;
      continue;
    }

    if (seenPhones.has(phone)) {
      duplicatesRemoved += 1;
      continue;
    }
    seenPhones.add(phone);

    let name =
      colMap.nameIdx >= 0 && row[colMap.nameIdx]
        ? row[colMap.nameIdx]
        : '';

    if (!name) {
      // Pick first non-numeric text column that isn't the phone column
      for (let c = 0; c < row.length; c++) {
        if (c === phoneColUsed) continue;
        const val = row[c];
        if (val && !/^\+?\d[\d\s\-().]*$/.test(val) && val.length >= 2) {
          name = val;
          break;
        }
      }
    }

    const course = colMap.courseIdx >= 0 ? row[colMap.courseIdx] || '' : '';
    const detailsParts: string[] = [];
    if (colMap.detailsIdx >= 0 && row[colMap.detailsIdx]) {
      detailsParts.push(row[colMap.detailsIdx]);
    } else {
      row.forEach((cell, c) => {
        if (
          cell &&
          c !== phoneColUsed &&
          c !== colMap.nameIdx &&
          c !== colMap.courseIdx &&
          cell !== name
        ) {
          detailsParts.push(cell);
        }
      });
    }

    leads.push({
      id: crypto.randomUUID(),
      name: name || 'Student',
      phone,
      course,
      details: detailsParts.slice(0, 3).join(' · '),
    });
  }

  return {
    fileName: file.name,
    totalRowsScanned: Math.max(0, bestMatrix.length - startRow),
    extractedCount: leads.length,
    duplicatesRemoved,
    skippedInvalid,
    leads,
  };
}

export function downloadStandardizedCsv(
  leads: Array<{ name: string; phone: string; course: string; details: string }>,
  fileName = 'united-cleaned-leads.csv',
): void {
  const rows = leads.map((l) => ({
    'Student Name': l.name,
    'Phone Number': l.phone,
    Course: l.course,
    Details: l.details,
  }));
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const csv = XLSX.utils.sheet_to_csv(worksheet);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadSampleCsv(fileName = 'united-sample-students.csv'): void {
  const sampleRows = [
    {
      'Student Name': 'Aarav Sharma',
      'Phone Number': '9876543210',
      Course: 'NDT Level II',
      Details: 'Morning Practical Batch',
    },
    {
      'Student Name': 'Priya Menon',
      'Phone Number': '+91 9123456789',
      Course: 'QA/QC Welding',
      Details: 'Weekend Batch',
    },
    {
      'Student Name': 'Rahul Nair',
      'Phone Number': '9988776655',
      Course: 'Oil & Gas Safety',
      Details: '6-Week Certification',
    },
  ];
  const worksheet = XLSX.utils.json_to_sheet(sampleRows);
  const csv = XLSX.utils.sheet_to_csv(worksheet);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function getDeliveryStatusAndRemarks(
  lead: Pick<LeadItem, 'status' | 'error' | 'sentAt'>,
): {
  statusLabel: string;
  remarks: string;
  isNonWhatsApp: boolean;
} {
  if (lead.status === 'sent') {
    const timeNote = lead.sentAt
      ? ` at ${new Date(lead.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
      : '';
    return {
      statusLabel: 'Sent Successfully',
      remarks: `Delivered via WhatsApp${timeNote}`,
      isNonWhatsApp: false,
    };
  }

  if (lead.status === 'failed') {
    const rawError = (lead.error || '').trim();
    const lower = rawError.toLowerCase();
    const isNonWhatsApp =
      lower.includes('not registered on whatsapp') ||
      lower.includes('not a whatsapp') ||
      lower.includes('no whatsapp') ||
      lower.includes('131026') ||
      lower.includes('invalid wa id') ||
      lower.includes('recipient is not a valid whatsapp');

    return {
      statusLabel: isNonWhatsApp ? 'Not on WhatsApp' : 'Failed',
      remarks: isNonWhatsApp
        ? 'Number not registered on WhatsApp'
        : rawError || 'Delivery failed — check number or connection',
      isNonWhatsApp,
    };
  }

  if (lead.status === 'sending') {
    return {
      statusLabel: 'Sending',
      remarks: 'Sending in progress...',
      isNonWhatsApp: false,
    };
  }

  if (lead.status === 'generating') {
    return {
      statusLabel: 'Preparing',
      remarks: 'Writing AI course advice...',
      isNonWhatsApp: false,
    };
  }

  return {
    statusLabel: 'Pending',
    remarks: 'Waiting to send',
    isNonWhatsApp: false,
  };
}

export function downloadFailedNumbersCsv(
  leads: LeadItem[],
  fileName = 'united-failed-non-whatsapp-numbers.csv',
): void {
  const failedLeads = leads.filter((l) => l.status === 'failed');
  const rows = failedLeads.map((l, idx) => {
    const info = getDeliveryStatusAndRemarks(l);
    return {
      'Sl. No': idx + 1,
      'Student Name': l.name,
      'Phone Number': l.phone,
      Course: l.course || '-',
      'Delivery Status': info.statusLabel,
      'Reason / Remarks': info.remarks,
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const csv = XLSX.utils.sheet_to_csv(worksheet);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

