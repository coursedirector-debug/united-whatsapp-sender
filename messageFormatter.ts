import type { LeadItem, PromptsAndMediaConfig } from '../types/workspace.ts';

export interface SenderProfile {
  senderName?: string;
  institutionName?: string;
}

export function formatHelplineNumber(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  if (/^\+91\b/.test(trimmed)) {
    const rest = trimmed.slice(3).replace(/\D/g, '');
    return rest ? `+91 ${rest}` : '+91';
  }

  if (trimmed.startsWith('+')) {
    const digits = trimmed.slice(1).replace(/\D/g, '');
    return digits ? `+${digits}` : trimmed;
  }

  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return trimmed;

  if (digits.length === 11 && digits.startsWith('0')) {
    return `+91 ${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2)}`;
  }
  if (digits.length === 10) {
    return `+91 ${digits}`;
  }

  return `+91 ${digits}`;
}

export const DEFAULT_COUNSELOR_MESSAGE =
  'Thank you for your interest in United NDT. Our industry-certified training offers hands-on practical sessions and dedicated placement support to accelerate your career. Visit our campus or reach out to book your counseling slot.';

export function composeWhatsAppCaption(
  lead: Pick<LeadItem, 'name' | 'course' | 'details' | 'aiMessage'>,
  media: PromptsAndMediaConfig,
  includeOptOut: boolean,
  senderProfile?: SenderProfile,
): string {
  const cleanName = (lead.name || 'Student').trim();
  const cleanSender = senderProfile?.senderName?.trim() || 'Admission Counselor';
  const cleanInstitution = senderProfile?.institutionName?.trim() || 'United NDT';
  const blocks: string[] = [];

  // 1. Exact personalized opening greeting
  blocks.push(`Hi ${cleanName}, This is ${cleanSender} from ${cleanInstitution}.`);

  // 2. Course Name & Course Details immediately following the greeting
  const courseBlock: string[] = [];
  if (lead.course && lead.course.trim()) {
    courseBlock.push(`Course: ${lead.course.trim()}`);
  }
  if (lead.details && lead.details.trim()) {
    courseBlock.push(`Details: ${lead.details.trim()}`);
  }
  if (courseBlock.length > 0) {
    blocks.push(courseBlock.join('\n'));
  }

  // 3. Actual AI-generated Course Advice or Dashboard Custom Message
  let bodyText = lead.aiMessage?.trim() || media.systemPrompt?.trim() || '';

  if (
    !lead.aiMessage?.trim() &&
    bodyText.startsWith('Act as an Admission Counselor at United Institute.')
  ) {
    bodyText = DEFAULT_COUNSELOR_MESSAGE;
  }

  if (bodyText) {
    const escapedName = cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const redundantIntro = new RegExp(
      `^(?:hello|hi|hey|dear)\\s+${escapedName}[,!.:\\s-]*(?:this\\s+is\\s+[^.\\n]+from\\s+[^.\\n]+[.!\\s]*)?`,
      'i',
    );
    const cleanedBody = bodyText.replace(redundantIntro, '').trim();
    if (cleanedBody || bodyText) {
      blocks.push(cleanedBody || bodyText);
    }
  }

  // 4. Location & Helpline Footer (PDF URL intentionally omitted — sent as native document attachment)
  const footerLines: string[] = [];
  if (media.mapsUrl && media.mapsUrl.trim()) {
    footerLines.push(`Institution Location: ${media.mapsUrl.trim()}`);
  }
  if (media.contactNumber && media.contactNumber.trim()) {
    footerLines.push(`Admission Helpline: ${formatHelplineNumber(media.contactNumber)}`);
  }

  if (footerLines.length > 0) {
    blocks.push(footerLines.join('\n'));
  }

  // 5. Opt-out footer
  if (includeOptOut) {
    blocks.push('Reply STOP to unsubscribe from future updates.');
  }

  return blocks.join('\n\n');
}
