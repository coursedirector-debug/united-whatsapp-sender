import { GoogleGenAI, Type } from '@google/genai';
import type { LeadItem } from '../src/types/workspace.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function generatePersonalizedBatch(
  leads: LeadItem[],
  systemPrompt: string,
  senderName?: string,
  institutionName?: string,
): Promise<Array<{ id: string; message: string }>> {
  const ai = getGeminiClient();

  const counselor = (senderName || '').trim() || 'Admission Counselor';
  const institution = (institutionName || '').trim() || 'United NDT';

  const leadPayload = leads.map((lead, idx) => ({
    id: lead.id,
    variationIndex: idx + 1,
    studentName: lead.name,
    interestedCourse: lead.course || 'Career Counseling & Technical Courses',
    studentDetails: lead.details || 'General admission inquiry',
  }));

  const instruction = [
    `You are ${counselor}, an Admission Counselor at ${institution}.`,
    systemPrompt.trim()
      ? `Core counselor message/guidance to personalize for each student: "${systemPrompt.trim()}"`
      : `Write warm, persuasive career and course advice on behalf of ${institution} tailored to each student and invite them to visit our campus.`,
    '',
    'Strict formatting & anti-spam rules:',
    '1. Write a unique 2 to 3 sentence WhatsApp counseling paragraph in a warm, personal, first-person counselor tone.',
    `2. Do NOT start with "Hi [Name]", "Hello [Name]", or "This is ${counselor} from ${institution}" and do NOT repeat "Course:" or "Details:" labels (the sender already puts the exact greeting line "Hi [Student Name], This is ${counselor} from ${institution}." and course details right above your paragraph).`,
    '3. Vary phrasing, tone, and career insights across students so no two messages are identical.',
    '4. Do NOT include URLs, phone numbers, or unsubscribe footers (those are attached automatically below your message).',
    '5. Return valid JSON matching the schema: an array of objects with `id` and `message`.',
  ].join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Generate unique personalized WhatsApp course counseling messages for these ${leads.length} students:\n${JSON.stringify(
      leadPayload,
      null,
      2,
    )}`,
    config: {
      systemInstruction: instruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: {
              type: Type.STRING,
              description: 'Exact student lead ID from input.',
            },
            message: {
              type: Type.STRING,
              description:
                'Unique 2-3 sentence personalized WhatsApp counseling message without links or footers.',
            },
          },
        },
      },
    },
  });

  const rawText = (response.text ?? '[]').trim();
  const parsed = JSON.parse(rawText) as Array<{ id?: string; message?: string }>;
  if (!Array.isArray(parsed)) {
    throw new Error('Unexpected AI response format.');
  }

  return parsed
    .filter((item) => typeof item?.id === 'string' && typeof item?.message === 'string')
    .map((item) => ({
      id: item.id as string,
      message: (item.message as string).trim(),
    }));
}
